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

const registry = createAssetRegistry();
const limiter = createDatabaseRateLimiter({ limits: { frankfurter: { limit: 60, windowMs: 60_000 }, coingecko: { limit: 30, windowMs: 60_000 } } });
const runtimeJson = (url, options = {}) => getJson(url, { ...options, requester: sdkFetch });
const engine = createConversionEngine({ registry, cache: createDatabaseRateCache(), fiatFetcher: (codes) => fetchFiatUsdPrices(codes, runtimeJson), cryptoFetcher: (ids, options) => fetchCryptoUsdPrices(ids, { ...options, fetcher: runtimeJson }), beforeFetch: ({ provider }) => limiter.consume(provider) });
const syncDynamicFiat = () => syncFiatCatalog({ fetcher: () => fetchFiatCurrencies(runtimeJson) });
const discoverDynamicCrypto = (query) => discoverCryptoCatalog(query, { searcher: (value, options) => searchCryptoAssets(value, { ...options, fetcher: runtimeJson }) });
let catalogLoadedAt = 0;
const keyboard = { inline_keyboard: [[{ text: '💱 تبدیل ارز', callback_data: 'convert' }, { text: '🪙 قیمت رمزارزها', callback_data: 'crypto' }], [{ text: '🌍 نرخ ارزهای جهانی', callback_data: 'fiat' }], [{ text: '⭐ علاقه‌مندی‌ها', callback_data: 'favorites' }, { text: '🕘 تاریخچه', callback_data: 'history' }], [{ text: '⚙️ تنظیمات', callback_data: 'settings' }, { text: '❓ راهنما', callback_data: 'help' }]] };
const unavailableTargetKeyboard = { inline_keyboard: [[{ text: '🇺🇸 تغییر مقصد به USD', callback_data: 'setdefault:USD' }, { text: '🇪🇺 تغییر مقصد به EUR', callback_data: 'setdefault:EUR' }], [{ text: '⚙️ تنظیمات', callback_data: 'settings' }]] };
const welcome = `💱 به RateNexa خوش اومدی!\n\nاینجا می‌تونی ارزش ارزهای جهانی و رمزارزها رو به هم تبدیل کنی.\n\nمثلاً بنویس:\n100 USD to EUR\n0.5 BTC to ETH\n250 USDT to GBP\n\nیا از دکمه‌های زیر استفاده کن 👇`;
const helpText = 'فرمت تبدیل: مقدار مبدأ to مقصد\nمثال: 100 دلار به یورو\n\nنرخ‌ها از Frankfurter و CoinGecko دریافت می‌شوند و زمان آخرین به‌روزرسانی کنار نتیجه نمایش داده می‌شود.';
function displayAmount(value) { const [whole, fraction] = String(value).split('.'); return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '٬')}${fraction ? `٫${fraction}` : ''}`; }
function summarizeAmount(value) {
  const scales = [['تریلیون', '1000000000000'], ['میلیارد', '1000000000'], ['میلیون', '1000000']];
  const decimal = Decimal.from(value);
  for (const [label, scale] of scales) if (decimal.compare(scale) >= 0) return `${decimal.div(scale, 1).round(1).toString()} ${label}`;
  return null;
}
function formatResult(value) { const summary = summarizeAmount(value.result); return `💱 RateNexa\n\n${displayAmount(value.amount)} ${value.source.symbol} ≈ ${displayAmount(value.result)} ${value.target.symbol}${summary ? ` (${summary})` : ''}\n\n💵 نرخ دلاری مبدأ: $${displayAmount(value.sourceRate)}\n🏦 ${value.source.symbol}: ${value.source.assetType === 'FIAT' ? 'Frankfurter' : 'CoinGecko'}\n🪙 ${value.target.symbol}: ${value.target.assetType === 'FIAT' ? 'Frankfurter' : 'CoinGecko'}\n🕒 نرخ provider: ${value.providerUpdatedAt.join(' / ') || 'لحظه‌ای'}${value.isStale ? '\n⚠️ نرخ ذخیره‌شده قدیمی است' : ''}`; }
function resultKeyboard(value) { return { inline_keyboard: [[{ text: '🔄 تبدیل معکوس', callback_data: `reverse:${value.source.id}:${value.target.id}` }, { text: '⭐ ذخیره جفت‌ارز', callback_data: `favorite:${value.source.id}:${value.target.id}` }], [{ text: '💱 تبدیل جدید', callback_data: 'convert' }]] }; }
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
    if (matches.length !== 1 || !matches[0].isActive) return api.sendMessage({ chat_id: chatId, text: matches.length > 1 ? 'چند دارایی پیدا شد؛ CoinGecko ID یا نام کامل را بفرست.' : 'دارایی پیدا نشد؛ نماد یا نام کامل را بفرست.', reply_markup: keyboard });
    if (session.stage === 'source') {
      await saveSession(message.from.id, { stage: 'target', sourceAssetKey: matches[0].id, sessionVersion: (session.sessionVersion || 1) + 1 });
      return api.sendMessage({ chat_id: chatId, text: `مقصد را انتخاب کن (مثلاً EUR یا BTC):`, reply_markup: keyboard });
    }
    await saveSession(message.from.id, { stage: 'amount', sourceAssetKey: session.sourceAssetKey, targetAssetKey: matches[0].id, sessionVersion: (session.sessionVersion || 1) + 1 });
    return api.sendMessage({ chat_id: chatId, text: 'مقدار را وارد کن:', reply_markup: keyboard });
  }
  if (session.stage === 'amount') {
    const amount = Decimal.parse(text);
    const result = await engine.convert({ amount, source: session.sourceAssetKey, target: session.targetAssetKey });
    await clearSession(message.from.id); await recordConversion(message, result);
    return api.sendMessage({ chat_id: chatId, text: formatResult(result), reply_markup: resultKeyboard(result) });
  }
  return null;
}

export default async function (message) {
  const chatId = message?.chat?.id;
  if (!chatId) return;
  const text = String(message.text || '').trim();
  if (text === '/start') return api.sendMessage({ chat_id: chatId, text: welcome, reply_markup: keyboard });
  if (text === '/help' || text === '❓ راهنما') return api.sendMessage({ chat_id: chatId, text: helpText, reply_markup: keyboard });
  if (text === '/convert' || text === '💱 تبدیل ارز') { try { await saveSession(message.from?.id, { stage: 'source', sessionVersion: 1 }); } catch {} return api.sendMessage({ chat_id: chatId, text: 'ارز مبدأ را بفرست (مثلاً USD یا BTC):', reply_markup: keyboard }); }
  if (text === '/history' || text === '🕘 تاریخچه') {
    try {
      const rows = await listHistory(message.from?.id || 0);
      return api.sendMessage({ chat_id: chatId, text: rows.length ? rows.map((row) => `${row.inputAmountDecimal} ${row.sourceAssetKey} ≈ ${row.resultAmountDecimal} ${row.targetAssetKey}`).join('\n') : 'تاریخچه‌ای ثبت نشده است.', reply_markup: keyboard });
    } catch { return api.sendMessage({ chat_id: chatId, text: 'تاریخچه فعلاً در دسترس نیست.', reply_markup: keyboard }); }
  }
  if (text === '/favorites' || text === '⭐ علاقه‌مندی‌ها') {
    try {
      const rows = await listFavorites(message.from?.id || 0);
      return api.sendMessage({ chat_id: chatId, text: rows.length ? rows.map((row) => `⭐ ${row.sourceAssetKey} / ${row.targetAssetKey}`).join('\n') : 'هنوز جفت‌ارزی ذخیره نکرده‌ای.', reply_markup: keyboard });
    } catch { return api.sendMessage({ chat_id: chatId, text: 'علاقه‌مندی‌ها فعلاً در دسترس نیست.', reply_markup: keyboard }); }
  }
  if (!text || text.startsWith('/')) return api.sendMessage({ chat_id: chatId, text: 'برای شروع /start را بفرست یا یک تبدیل مثل 100 USD to EUR وارد کن.', reply_markup: keyboard });
  try {
    const query = parseConversionQuery(text, { registry, defaultTarget: await preferredTarget(message.from?.id) });
    await discoverUnknownAssets([query.source, query.target]);
    const ambiguous = [query.source, query.target].find((value) => registry.matches(value).length > 1);
    if (ambiguous) return api.sendMessage({ chat_id: chatId, text: `برای «${ambiguous}» چند دارایی پیدا شد. لطفاً نام کامل یا CoinGecko ID را وارد کن.\n\n${registry.matches(ambiguous).slice(0, 8).map((item, index) => `${index + 1}. ${item.name} (${item.symbol})${item.network ? ` — ${item.network}` : ''}`).join('\n')}`, reply_markup: keyboard });
    const result = await engine.convert(query); await recordConversion(message, result); if (message.from?.id) { try { await clearSession(message.from.id); } catch {} } return api.sendMessage({ chat_id: chatId, text: formatResult(result), reply_markup: resultKeyboard(result) });
  }
  catch (error) {
    try {
      const session = message.from?.id ? await loadSession(message.from.id) : null;
      if (session) { const guided = await guidedStep(message, text, session); if (guided) return guided; }
    } catch { /* fall through to a safe user-facing error */ }
    return api.sendMessage({ chat_id: chatId, text: error?.message || 'امکان دریافت نرخ وجود ندارد. دوباره تلاش کن.', reply_markup: /تومان/.test(error?.message || '') ? unavailableTargetKeyboard : keyboard });
  }
}
