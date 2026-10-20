import { Decimal } from './decimal.js';

const aliases = new Map([
  ['دلار', 'USD'], ['دلار آمریکا', 'USD'], ['یورو', 'EUR'], ['پوند', 'GBP'], ['ین', 'JPY'],
  ['بیت کوین', 'BTC'], ['بیتکوین', 'BTC'], ['اتریوم', 'ETH'], ['تتر', 'USDT'], ['تون', 'TON'], ['تومان', 'IRT'], ['ریال', 'IRR'],
]);

function normalize(text) {
  return String(text).toLowerCase().replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٫]/g, '.').replace(/[،٬]/g, '').replace(/\s+/g, ' ').trim();
}

export function parseConversionQuery(input) {
  const text = normalize(input);
  const match = text.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([\p{L}\d_-]+(?:\s+[\p{L}\d_-]+)?)\s*(?:to|in|به|→|->)\s*([\p{L}\d_-]+(?:\s+[\p{L}\d_-]+)?)$/iu);
  if (!match) throw new Error('فرمت تبدیل نامعتبر است. نمونه: 100 USD to EUR');
  const [, amount, sourceRaw, targetRaw] = match;
  const resolve = (raw) => aliases.get(raw.trim()) || raw.trim().toUpperCase();
  const result = { amount: Decimal.parse(amount), source: resolve(sourceRaw), target: resolve(targetRaw), raw: text };
  if (!result.source || !result.target) throw new Error('دارایی مبدأ یا مقصد نامعتبر است');
  return result;
}

export function normalizeDigits(value) { return normalize(value); }
