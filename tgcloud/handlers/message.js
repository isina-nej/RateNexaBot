// handlers/message.js — runs on each `message` update. The file name is the
// Telegram update type; the platform calls the default export with the matching
// payload (here, a Message). The full update is available as `ctx.update`.

import { api } from 'sdk';
import { db, eq, desc } from 'sdk/db';
import { users, conversionHistory } from '../schema.js';
import { parseConversionQuery } from '../lib/query-parser.js';
import { createAssetRegistry } from '../lib/asset-registry.js';
import { createConversionEngine } from '../lib/conversion-engine.js';
import { createDatabaseRateCache } from '../lib/rate-cache.js';

const registry = createAssetRegistry();
const engine = createConversionEngine({ registry, cache: createDatabaseRateCache() });
const keyboard = { inline_keyboard: [[{ text: '💱 تبدیل ارز', callback_data: 'convert' }, { text: '🪙 قیمت رمزارزها', callback_data: 'crypto' }], [{ text: '🌍 نرخ ارزهای جهانی', callback_data: 'fiat' }], [{ text: '⭐ علاقه‌مندی‌ها', callback_data: 'favorites' }, { text: '🕘 تاریخچه', callback_data: 'history' }], [{ text: '⚙️ تنظیمات', callback_data: 'settings' }, { text: '❓ راهنما', callback_data: 'help' }]] };
const welcome = `💱 به RateNexa خوش اومدی!\n\nاینجا می‌تونی ارزش ارزهای جهانی و رمزارزها رو به هم تبدیل کنی.\n\nمثلاً بنویس:\n100 USD to EUR\n0.5 BTC to ETH\n250 USDT to GBP\n\nیا از دکمه‌های زیر استفاده کن 👇`;
const helpText = 'فرمت تبدیل: مقدار مبدأ to مقصد\nمثال: 100 دلار به یورو\n\nنرخ‌ها از Frankfurter و CoinGecko دریافت می‌شوند و زمان آخرین به‌روزرسانی کنار نتیجه نمایش داده می‌شود.';
function formatResult(value) { return `💱 RateNexa\n\n${value.amount} ${value.source.symbol} ≈ ${value.result} ${value.target.symbol}\n\n💵 نرخ دلاری مبدأ: $${value.sourceRate}\n🏦 ${value.source.symbol}: ${value.source.assetType === 'FIAT' ? 'Frankfurter' : 'CoinGecko'}\n🪙 ${value.target.symbol}: ${value.target.assetType === 'FIAT' ? 'Frankfurter' : 'CoinGecko'}\n🕒 نرخ provider: ${value.providerUpdatedAt.join(' / ') || 'لحظه‌ای'}${value.isStale ? '\n⚠️ نرخ ذخیره‌شده قدیمی است' : ''}`; }
async function recordConversion(message, result) {
  const telegramId = message.from?.id;
  if (!telegramId) return;
  const now = Math.floor(Date.now() / 1000);
  try {
    await db.insert(users).values({ telegramId, username: message.from.username || null, firstName: message.from.first_name || null, languageCode: message.from.language_code || null, createdAt: now, updatedAt: now, lastSeenAt: now }).onConflictDoUpdate({ target: users.telegramId, set: { updatedAt: now, lastSeenAt: now, username: message.from.username || null, firstName: message.from.first_name || null } }).run();
    await db.insert(conversionHistory).values({ telegramId, sourceAssetKey: result.source.id, targetAssetKey: result.target.id, inputAmountDecimal: result.amount, resultAmountDecimal: result.result, sourceUsdPrice: result.sourceRate, targetUsdPrice: result.targetRate, convertedAt: now, isStale: result.isStale ? 1 : 0 }).run();
  } catch { /* telemetry/history must not break a successful conversion */ }
}

export default async function (message) {
  const chatId = message?.chat?.id;
  if (!chatId) return;
  const text = String(message.text || '').trim();
  if (text === '/start') return api.sendMessage({ chat_id: chatId, text: welcome, reply_markup: keyboard });
  if (text === '/help' || text === '❓ راهنما') return api.sendMessage({ chat_id: chatId, text: helpText, reply_markup: keyboard });
  if (text === '/convert' || text === '💱 تبدیل ارز') return api.sendMessage({ chat_id: chatId, text: 'درخواستت را مثل «100 USD to EUR» بفرست.', reply_markup: keyboard });
  if (text === '/history' || text === '🕘 تاریخچه') {
    try {
      const rows = await db.select().from(conversionHistory).where(eq(conversionHistory.telegramId, message.from?.id || 0)).orderBy(desc(conversionHistory.convertedAt)).limit(10).all();
      return api.sendMessage({ chat_id: chatId, text: rows.length ? rows.map((row) => `${row.inputAmountDecimal} ${row.sourceAssetKey} ≈ ${row.resultAmountDecimal} ${row.targetAssetKey}`).join('\n') : 'تاریخچه‌ای ثبت نشده است.', reply_markup: keyboard });
    } catch { return api.sendMessage({ chat_id: chatId, text: 'تاریخچه فعلاً در دسترس نیست.', reply_markup: keyboard }); }
  }
  if (!text || text.startsWith('/')) return api.sendMessage({ chat_id: chatId, text: 'برای شروع /start را بفرست یا یک تبدیل مثل 100 USD to EUR وارد کن.', reply_markup: keyboard });
  try { const result = await engine.convert(parseConversionQuery(text)); await recordConversion(message, result); return api.sendMessage({ chat_id: chatId, text: formatResult(result), reply_markup: keyboard }); }
  catch (error) { return api.sendMessage({ chat_id: chatId, text: error?.message || 'امکان دریافت نرخ وجود ندارد. دوباره تلاش کن.', reply_markup: keyboard }); }
}
