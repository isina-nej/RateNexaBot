// handlers/message.js — runs on each `message` update. The file name is the
// Telegram update type; the platform calls the default export with the matching
// payload (here, a Message). The full update is available as `ctx.update`.

import { api, fetch as sdkFetch } from 'sdk';
import { db, eq } from 'sdk/db';
import { users, conversionHistory } from '../schema.js';
import { parseConversionQuery } from '../lib/query-parser.js';
import { createAssetRegistry } from '../lib/asset-registry.js';
import { createConversionEngine } from '../lib/conversion-engine.js';
import { createDatabaseRateCache } from '../lib/rate-cache.js';
import { loadAssetCatalog, syncFiatCatalog, discoverCryptoCatalog } from '../lib/asset-catalog.js';
import { listFavorites } from '../lib/favorites.js';
import { listHistory, trimHistory } from '../lib/history.js';
import { loadSession, saveSession, clearSession } from '../lib/sessions.js';
import { Decimal } from '../lib/decimal.js';
import { createDatabaseRateLimiter } from '../lib/rate-limiter.js';
import { getJson } from '../lib/api-client.js';
import { fetchFiatUsdPrices, fetchFiatCurrencies } from '../lib/providers/frankfurter.js';
import { fetchCryptoUsdPrices, searchCryptoAssets } from '../lib/providers/coingecko.js';
import { fetchIranFreeMarketUsdPrice } from '../lib/providers/iran-market.js';
import { createAssetChartAndStats } from '../lib/chart.js';

const registry = createAssetRegistry();
const limiter = createDatabaseRateLimiter({ limits: { frankfurter: { limit: 60, windowMs: 60_000 }, coingecko: { limit: 30, windowMs: 60_000 } } });
const runtimeJson = (url, options = {}) => getJson(url, { ...options, requester: sdkFetch });
const engine = createConversionEngine({ registry, cache: createDatabaseRateCache(), fiatFetcher: (codes) => fetchFiatUsdPrices(codes, runtimeJson), cryptoFetcher: (ids, options) => fetchCryptoUsdPrices(ids, { ...options, fetcher: runtimeJson }), irtFetcher: () => fetchIranFreeMarketUsdPrice({ fetcher: runtimeJson }), beforeFetch: ({ provider }) => limiter.consume(provider) });
const syncDynamicFiat = () => syncFiatCatalog({ fetcher: () => fetchFiatCurrencies(runtimeJson) });
const discoverDynamicCrypto = (query) => discoverCryptoCatalog(query, { searcher: (value, options) => searchCryptoAssets(value, { ...options, fetcher: runtimeJson }) });
let catalogLoadedAt = 0;
const keyboard = { inline_keyboard: [[{ text: '💱 تبدیل ارز', callback_data: 'convert' }, { text: '🪙 قیمت رمزارزها', callback_data: 'crypto' }], [{ text: '🌍 نرخ ارزهای جهانی', callback_data: 'fiat' }], [{ text: '⭐ علاقه‌مندی‌ها', callback_data: 'favorites' }, { text: '🕘 تاریخچه', callback_data: 'history' }], [{ text: '⚙️ تنظیمات', callback_data: 'settings' }, { text: '❓ راهنما', callback_data: 'help' }]] };
const unavailableTargetKeyboard = { inline_keyboard: [[{ text: '🇺🇸 تغییر مقصد به USD', callback_data: 'setdefault:USD' }, { text: '🇪🇺 تغییر مقصد به EUR', callback_data: 'setdefault:EUR' }], [{ text: '⚙️ تنظیمات', callback_data: 'settings' }]] };
function sendReply(message, payload) { return api.sendMessage({ ...payload, ...(message?.message_id ? { reply_to_message_id: message.message_id, allow_sending_without_reply: true } : {}) }); }
function isGroupMessage(message) { return message?.chat?.type === 'group' || message?.chat?.type === 'supergroup'; }
async function reactToValidMessage(message) {
  if (!isGroupMessage(message) || !message.message_id || typeof api.setMessageReaction !== 'function') return;
  try { await api.setMessageReaction({ chat_id: message.chat.id, message_id: message.message_id, reaction: [{ type: 'emoji', emoji: '✅' }] }); } catch { /* the group may disallow this reaction */ }
}
const welcome = `💱 به RateNexa خوش اومدی!\n\nاینجا می‌تونی ارزش ارزهای جهانی و رمزارزها رو به هم تبدیل کنی.\n\nمثلاً بنویس:\n100 USD to EUR\n0.5 BTC to ETH\n250 USDT to GBP\n\nیا از دکمه‌های زیر استفاده کن 👇`;
const helpText = 'فرمت تبدیل: مقدار مبدأ to مقصد\nمثال: 100 دلار به یورو\n\nنرخ‌ها از Frankfurter و CoinGecko دریافت می‌شوند و زمان آخرین به‌روزرسانی کنار نتیجه نمایش داده می‌شود.';
function displayAmount(value) { const [whole, fraction] = String(value).split('.'); return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '٬')}${fraction ? `٫${fraction}` : ''}`; }
function summarizeAmount(value) {
  const scales = [['تریلیون', '1000000000000'], ['میلیارد', '1000000000'], ['میلیون', '1000000']];
  const decimal = Decimal.from(value);
  for (const [label, scale] of scales) if (decimal.compare(scale) >= 0) return `${decimal.div(scale, 1).round(1).toString()} ${label}`;
  return null;
}
function formatPercent(value) { if (value === null || value === undefined) return 'داده کافی نیست'; const decimal = Decimal.from(value); const icon = decimal.compare(0) > 0 ? '🟢' : decimal.compare(0) < 0 ? '🔴' : '⚪'; return `${icon} ${decimal.compare(0) > 0 ? '+' : ''}${displayAmount(decimal.toString())}%`; }
function formatResult(value, trends = {}) { const summary = summarizeAmount(value.result); const unit = (asset) => asset.id === 'IRT' ? 'تومان' : asset.id === 'IRR' ? 'ریال' : asset.symbol; const provider = (asset) => asset.id === 'IRT' || asset.id === 'IRR' ? 'Iran Market' : asset.assetType === 'FIAT' ? 'Frankfurter' : 'CoinGecko'; const trendLine = (asset, trend) => `• ${unit(asset)}  ·  ۲۴ساعت ${formatPercent(trend?.change24h)}  ·  ۷روز ${formatPercent(trend?.change7d)}`; const trendLines = value.source.id === value.target.id ? trendLine(value.source, trends.source) : `${trendLine(value.source, trends.source)}\n${trendLine(value.target, trends.target)}`; return `💱 <b>RateNexa</b>\n\n📌 <b>نتیجه تبدیل</b>\n${displayAmount(value.amount)} ${unit(value.source)}  ➜  ${displayAmount(value.result)} ${unit(value.target)}${summary ? `  (${summary})` : ''}\n\n📊 <b>تغییرات بازار</b>\n${trendLines}\n\n💰 <b>قیمت واحد</b>\nهر ۱ ${unit(value.source)} = $${displayAmount(value.sourceRate)}\nهر ۱ ${unit(value.source)} = ${displayAmount(value.sourceTomanRate)} تومان\n\n🏦 ${unit(value.source)}: ${provider(value.source)}\n🪙 ${unit(value.target)}: ${provider(value.target)}\n🕒 به‌روزرسانی: ${value.providerUpdatedAt.join(' / ') || 'لحظه‌ای'}${value.isStale ? '\n⚠️ نرخ ذخیره‌شده قدیمی است' : ''}`; }
function resultKeyboard(value) { return { inline_keyboard: [[{ text: '🔄 تبدیل معکوس', callback_data: `reverse:${value.source.id}:${value.target.id}` }, { text: '⭐ ذخیره جفت‌ارز', callback_data: `favorite:${value.source.id}:${value.target.id}` }], [{ text: '💱 تبدیل جدید', callback_data: 'convert' }]] }; }
async function sendConversionReply(message, result) {
  const sourcePromise = createAssetChartAndStats(result.source, { fetcher: runtimeJson });
  const targetPromise = result.target.id === result.source.id ? sourcePromise : createAssetChartAndStats(result.target, { fetcher: runtimeJson });
  const [sourceData, targetData] = await Promise.all([sourcePromise.catch(() => null), targetPromise.catch(() => null)]);
  const trends = { source: sourceData?.trend, target: targetData?.trend };
  const caption = formatResult(result, trends);
  if (sourceData?.photo) {
    try { return await api.sendPhoto({ chat_id: message.chat.id, photo: sourceData.photo, caption, parse_mode: 'HTML', reply_markup: resultKeyboard(result), ...(message.message_id ? { reply_to_message_id: message.message_id, allow_sending_without_reply: true } : {}) }); }
    catch { /* a chart fetch/send failure must fall back to the text result */ }
  }
  return sendReply(message, { chat_id: message.chat.id, text: caption, parse_mode: 'HTML', reply_markup: resultKeyboard(result) });
}
async function recordConversion(message, result) {
  const telegramId = message.from?.id;
  if (!telegramId) return;
  const now = Math.floor(Date.now() / 1000);
  try {
    await db.insert(users).values({ telegramId, username: message.from.username || null, firstName: message.from.first_name || null, languageCode: message.from.language_code || null, createdAt: now, updatedAt: now, lastSeenAt: now }).onConflictDoUpdate({ target: users.telegramId, set: { updatedAt: now, lastSeenAt: now, username: message.from.username || null, firstName: message.from.first_name || null } }).run();
    await db.insert(conversionHistory).values({ telegramId, sourceAssetKey: result.source.id, targetAssetKey: result.target.id, inputAmountDecimal: result.amount, resultAmountDecimal: result.result, sourceUsdPrice: result.sourceRate, targetUsdPrice: result.targetRate, convertedAt: now, isStale: result.isStale ? 1 : 0 }).run();
    await trimHistory(telegramId, 50);
  } catch { /* telemetry/history must not break a successful conversion */ }
}
async function hydrateRegistry() {
  if (Date.now() - catalogLoadedAt < 60_000) return;
  try { registry.addMany(await loadAssetCatalog()); } catch { /* catalog table may need its first migration */ }
  catalogLoadedAt = Date.now();
}
async function discoverUnknownAssets(values) {
  await hydrateRegistry();
  const unknown = values.filter((value) => !registry.resolve(value) && registry.matches(value).length === 0);
  if (!unknown.length) return;
  try { registry.addMany(await syncDynamicFiat()); } catch { /* provider failure is handled by the conversion path */ }
  for (const value of unknown) {
    if (registry.resolve(value)) continue;
    try { registry.addMany(await discoverDynamicCrypto(value)); } catch { /* no synthetic asset is created */ }
  }
}
async function preferredTarget(telegramId) {
  if (!telegramId) return 'IRT';
  try { const row = await db.select().from(users).where(eq(users.telegramId, telegramId)).get(); return row?.preferredCurrency || 'IRT'; } catch { return 'IRT'; }
}
async function guidedStep(message, text, session) {
  const chatId = message.chat.id;
  if (session.stage === 'source' || session.stage === 'target') {
    await discoverUnknownAssets([text]);
    const matches = registry.matches(text);
    if (matches.length !== 1 || !matches[0].isActive) return isGroupMessage(message) ? null : sendReply(message, { chat_id: chatId, text: matches.length > 1 ? 'چند دارایی پیدا شد؛ CoinGecko ID یا نام کامل را بفرست.' : 'دارایی پیدا نشد؛ نماد یا نام کامل را بفرست.', reply_markup: keyboard });
    if (session.stage === 'source') {
      await saveSession(message.from.id, { stage: 'target', sourceAssetKey: matches[0].id, sessionVersion: (session.sessionVersion || 1) + 1 });
      return sendReply(message, { chat_id: chatId, text: `مقصد را انتخاب کن (مثلاً EUR یا BTC):`, reply_markup: keyboard });
    }
    await saveSession(message.from.id, { stage: 'amount', sourceAssetKey: session.sourceAssetKey, targetAssetKey: matches[0].id, sessionVersion: (session.sessionVersion || 1) + 1 });
    return sendReply(message, { chat_id: chatId, text: 'مقدار را وارد کن:', reply_markup: keyboard });
  }
  if (session.stage === 'amount') {
    let amount;
    try { amount = Decimal.parse(text); }
    catch { await clearSession(message.from.id); return isGroupMessage(message) ? null : sendReply(message, { chat_id: chatId, text: 'مقدار معتبر نیست. یک تبدیل کامل مثل «100 USD to EUR» بفرست.', reply_markup: keyboard }); }
    const result = await engine.convert({ amount, source: session.sourceAssetKey, target: session.targetAssetKey });
    await clearSession(message.from.id); await recordConversion(message, result); await reactToValidMessage(message);
    return sendConversionReply(message, result);
  }
  return null;
}

export default async function (message) {
  const chatId = message?.chat?.id;
  if (!chatId) return;
  if (typeof message.text !== 'string' || !message.text.trim()) return;
  const text = message.text.trim().replace(/^\/([a-z\d_]+)@[a-z\d_]+$/iu, '/$1');
  if (text === '/start') { if (message.from?.id) { try { await clearSession(message.from.id); } catch {} } return sendReply(message, { chat_id: chatId, text: welcome, reply_markup: keyboard }); }
  if (text === '/help' || text === '❓ راهنما') return sendReply(message, { chat_id: chatId, text: helpText, reply_markup: keyboard });
  if (text === '/convert' || text === '💱 تبدیل ارز') { try { await saveSession(message.from?.id, { stage: 'source', sessionVersion: 1 }); } catch {} return sendReply(message, { chat_id: chatId, text: 'ارز مبدأ را بفرست (مثلاً USD یا BTC):', reply_markup: keyboard }); }
  if (text === '/history' || text === '🕘 تاریخچه') {
    try {
      const rows = await listHistory(message.from?.id || 0);
      return sendReply(message, { chat_id: chatId, text: rows.length ? rows.map((row) => `${row.inputAmountDecimal} ${row.sourceAssetKey} ≈ ${row.resultAmountDecimal} ${row.targetAssetKey}`).join('\n') : 'تاریخچه‌ای ثبت نشده است.', reply_markup: keyboard });
    } catch { return sendReply(message, { chat_id: chatId, text: 'تاریخچه فعلاً در دسترس نیست.', reply_markup: keyboard }); }
  }
  if (text === '/favorites' || text === '⭐ علاقه‌مندی‌ها') {
    try {
      const rows = await listFavorites(message.from?.id || 0);
      return sendReply(message, { chat_id: chatId, text: rows.length ? rows.map((row) => `⭐ ${row.sourceAssetKey} / ${row.targetAssetKey}`).join('\n') : 'هنوز جفت‌ارزی ذخیره نکرده‌ای.', reply_markup: keyboard });
    } catch { return sendReply(message, { chat_id: chatId, text: 'علاقه‌مندی‌ها فعلاً در دسترس نیست.', reply_markup: keyboard }); }
  }
  if (!text || text.startsWith('/')) return sendReply(message, { chat_id: chatId, text: 'برای شروع /start را بفرست یا یک تبدیل مثل 100 USD to EUR وارد کن.', reply_markup: keyboard });
  let query = null;
  try {
    query = parseConversionQuery(text, { registry, defaultTarget: await preferredTarget(message.from?.id) });
    await discoverUnknownAssets([query.source, query.target]);
    const ambiguous = [query.source, query.target].find((value) => registry.matches(value).length > 1);
    if (ambiguous) return isGroupMessage(message) ? null : sendReply(message, { chat_id: chatId, text: `برای «${ambiguous}» چند دارایی پیدا شد. لطفاً نام کامل یا CoinGecko ID را وارد کن.\n\n${registry.matches(ambiguous).slice(0, 8).map((item, index) => `${index + 1}. ${item.name} (${item.symbol})${item.network ? ` — ${item.network}` : ''}`).join('\n')}`, reply_markup: keyboard });
    const result = await engine.convert(query); await recordConversion(message, result); if (message.from?.id) { try { await clearSession(message.from.id); } catch {} } await reactToValidMessage(message); return sendConversionReply(message, result);
  }
  catch (error) {
    try {
      const session = message.from?.id ? await loadSession(message.from.id) : null;
      if (session) { const guided = await guidedStep(message, text, session); if (guided) return guided; }
    } catch { /* fall through to a safe user-facing error */ }
    if (isGroupMessage(message)) return query ? sendReply(message, { chat_id: chatId, text: 'نرخ این تبدیل فعلاً در دسترس نیست؛ دوباره تلاش کن.', reply_markup: keyboard }) : undefined;
    return sendReply(message, { chat_id: chatId, text: error?.message || 'امکان دریافت نرخ وجود ندارد. دوباره تلاش کن.', reply_markup: /تومان/.test(error?.message || '') ? unavailableTargetKeyboard : keyboard });
  }
}
