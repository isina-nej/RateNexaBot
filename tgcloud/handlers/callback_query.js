import { api } from 'sdk';

const prompts = {
  convert: 'درخواستت را مثل «100 USD to EUR» بفرست.',
  crypto: 'برای قیمت رمزارز، یک تبدیل مثل «BTC to USD» همراه مقدار بفرست.',
  fiat: 'برای نرخ ارزهای جهانی، یک تبدیل مثل «100 EUR to GBP» بفرست.',
  favorites: 'ذخیره علاقه‌مندی‌ها در نسخه بعدی فعال می‌شود.',
  history: 'تاریخچه در نسخه بعدی به‌صورت محدود نگهداری می‌شود.',
  settings: 'تنظیمات زبان و ارز پیش‌فرض در نسخه بعدی فعال می‌شود.',
  help: 'فرمت تبدیل: مقدار مبدأ to مقصد\nمثال: 100 دلار به یورو',
};

export default async function (query) {
  const chatId = query?.message?.chat?.id;
  if (!chatId) return;
  await api.answerCallbackQuery({ callback_query_id: query.id });
  const key = String(query.data || 'help');
  return api.sendMessage({ chat_id: chatId, text: prompts[key] || prompts.help });
}
