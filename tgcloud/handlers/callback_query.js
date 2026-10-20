import { api, fetch as sdkFetch } from 'sdk';
import { db } from 'sdk/db';
import { users } from '../schema.js';
import { createAssetRegistry } from '../lib/asset-registry.js';
import { addFavorite, listFavorites, removeFavorite } from '../lib/favorites.js';
import { clearHistory, listHistory } from '../lib/history.js';
import { loadAssetCatalog, syncFiatCatalog } from '../lib/asset-catalog.js';
import { saveSession } from '../lib/sessions.js';
import { getJson } from '../lib/api-client.js';
import { fetchFiatCurrencies } from '../lib/providers/frankfurter.js';

const registry = createAssetRegistry();
const runtimeJson = (url, options = {}) => getJson(url, { ...options, requester: sdkFetch });
let loadedAt = 0;
const menu = { inline_keyboard: [[{ text: '💱 تبدیل ارز', callback_data: 'convert' }, { text: '🪙 قیمت رمزارزها', callback_data: 'crypto' }], [{ text: '⭐ علاقه‌مندی‌ها', callback_data: 'favorites' }, { text: '🕘 تاریخچه', callback_data: 'history' }], [{ text: '❓ راهنما', callback_data: 'help' }]] };
const prompts = {
  convert: 'درخواستت را مثل «100 USD to EUR» بفرست.',
  crypto: 'یک تبدیل مثل «1 BTC to USD» همراه مقدار بفرست.',
  fiat: 'یک تبدیل مثل «100 EUR to GBP» بفرست.',
  settings: 'تنظیمات زبان و ارز پیش‌فرض هنوز فعال نشده است.',
  help: 'فرمت تبدیل: مقدار مبدأ to مقصد\nمثال: 100 دلار به یورو',
};

async function answer(query, text, replyMarkup = menu) {
  try { await api.answerCallbackQuery({ callback_query_id: query.id }); } catch { /* stale callbacks can no longer be acknowledged */ }
  return api.sendMessage({ chat_id: query.message.chat.id, text, reply_markup: replyMarkup });
}

export default async function (query) {
  const chatId = query?.message?.chat?.id;
  const userId = query?.from?.id;
  if (!chatId || !userId) return;
  if (Date.now() - loadedAt > 60_000) { try { registry.addMany(await loadAssetCatalog()); } catch {} loadedAt = Date.now(); }
  const [action, first, second] = String(query.data || 'help').split(':');
  if (action === 'convert') {
    try { await saveSession(userId, { stage: 'source', sessionVersion: 1 }); } catch {}
    return answer(query, 'ارز مبدأ را بفرست (مثلاً USD یا BTC):');
  }
  if (action === 'fiat') {
    try { registry.addMany(await syncFiatCatalog({ fetcher: () => fetchFiatCurrencies(runtimeJson) })); } catch { return answer(query, 'فهرست ارزهای رسمی فعلاً در دسترس نیست.'); }
    const rows = registry.assets.filter((item) => item.assetType === 'FIAT' && item.isActive).slice(0, 40);
    const buttons = [];
    for (let index = 0; index < rows.length; index += 2) buttons.push(rows.slice(index, index + 2).map((item) => ({ text: `${item.symbol} — ${item.name}`, callback_data: `quick:${item.symbol}` })));
    return answer(query, 'ارز رسمی را انتخاب کن؛ سپس مقدار و مقصد را بفرست:', { inline_keyboard: buttons });
  }
  if (action === 'quick') return answer(query, `برای تبدیل ${first}، مقدار و مقصد را مثل «100 ${first} to EUR» بفرست.`);
  if (action === 'settings') return answer(query, 'ارز مقصد پیش‌فرض را انتخاب کن:', { inline_keyboard: [[{ text: '🇮🇷 تومان بازار آزاد (IRT)', callback_data: 'setdefault:IRT' }, { text: '🇺🇸 دلار (USD)', callback_data: 'setdefault:USD' }], [{ text: '🇪🇺 یورو (EUR)', callback_data: 'setdefault:EUR' }]] });
  if (action === 'setdefault') {
    const target = registry.resolve(first);
    if (!target || (target.symbol !== 'IRT' && !target.isActive) || !['IRT', 'USD', 'EUR'].includes(target.symbol)) return answer(query, 'ارز مقصد پشتیبانی نمی‌شود.');
    const now = Math.floor(Date.now() / 1000);
    try { await db.insert(users).values({ telegramId: userId, preferredCurrency: target.symbol, createdAt: now, updatedAt: now, lastSeenAt: now }).onConflictDoUpdate({ target: users.telegramId, set: { preferredCurrency: target.symbol, updatedAt: now, lastSeenAt: now } }).run(); } catch { return answer(query, 'ذخیره تنظیمات فعلاً در دسترس نیست.'); }
    return answer(query, `ارز مقصد پیش‌فرض روی ${target.symbol} تنظیم شد.`);
  }
  if (action === 'favorite') {
    const source = registry.resolve(first); const target = registry.resolve(second);
    if (!source || !target || !source.isActive || !target.isActive) return answer(query, 'این جفت‌ارز دیگر قابل ذخیره نیست.');
    try { await addFavorite(userId, source.id, target.id); } catch { return answer(query, 'ذخیره‌سازی علاقه‌مندی فعلاً در دسترس نیست.'); }
    return answer(query, `⭐ جفت‌ارز ${source.symbol} / ${target.symbol} ذخیره شد.`);
  }
  if (action === 'favorites') {
    let rows; try { rows = await listFavorites(userId); } catch { return answer(query, 'علاقه‌مندی‌ها فعلاً در دسترس نیست.'); }
    const buttons = rows.slice(0, 20).map((row) => [{ text: `💱 ${row.sourceAssetKey} / ${row.targetAssetKey}`, callback_data: `reverse:${row.sourceAssetKey}:${row.targetAssetKey}` }, { text: 'حذف', callback_data: `unfavorite:${row.id}` }]);
    return answer(query, rows.length ? '⭐ جفت‌ارزهای موردعلاقه:' : 'هنوز جفت‌ارزی ذخیره نکرده‌ای.', { inline_keyboard: [...buttons, [{ text: '💱 تبدیل جدید', callback_data: 'convert' }]] });
  }
  if (action === 'unfavorite') {
    try { await removeFavorite(userId, Number(first)); } catch { return answer(query, 'حذف علاقه‌مندی فعلاً در دسترس نیست.'); }
    return answer(query, 'جفت‌ارز از علاقه‌مندی‌ها حذف شد.');
  }
  if (action === 'history') {
    let rows; try { rows = await listHistory(userId); } catch { return answer(query, 'تاریخچه فعلاً در دسترس نیست.'); }
    return answer(query, rows.length ? rows.map((row) => `${row.inputAmountDecimal} ${row.sourceAssetKey} ≈ ${row.resultAmountDecimal} ${row.targetAssetKey}`).join('\n') : 'تاریخچه‌ای ثبت نشده است.', { inline_keyboard: [[{ text: 'پاک‌کردن تاریخچه', callback_data: 'clear_history' }], [{ text: '💱 تبدیل جدید', callback_data: 'convert' }]] });
  }
  if (action === 'clear_history') {
    try { await clearHistory(userId); } catch { return answer(query, 'پاک‌کردن تاریخچه فعلاً در دسترس نیست.'); }
    return answer(query, 'تاریخچه شما پاک شد.');
  }
  if (action === 'reverse') return answer(query, `برای تبدیل معکوس، مقدارت را مثل «1 ${second} to ${first}» بفرست.`);
  return answer(query, prompts[action] || prompts.help);
}
