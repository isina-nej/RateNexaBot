import { Decimal } from './decimal.js';
import { createAssetRegistry, normalizeAssetText } from './asset-registry.js';

const MAGNITUDES = new Map([
  ['هزار', ['thousand', '1000']], ['thousand', ['thousand', '1000']], ['k', ['thousand', '1000']], ['کیلو', ['thousand', '1000']], ['hezar', ['thousand', '1000']],
  ['میلیون', ['million', '1000000']], ['million', ['million', '1000000']], ['milion', ['million', '1000000']], ['milyon', ['million', '1000000']], ['m', ['million', '1000000']],
  ['میلیارد', ['billion', '1000000000']], ['billion', ['billion', '1000000000']], ['milyard', ['billion', '1000000000']], ['milliard', ['billion', '1000000000']], ['b', ['billion', '1000000000']],
  ['تریلیون', ['trillion', '1000000000000']], ['trillion', ['trillion', '1000000000000']], ['trilyon', ['trillion', '1000000000000']], ['t', ['trillion', '1000000000000']],
  ['کوادریلیون', ['quadrillion', '1000000000000000']], ['quadrillion', ['quadrillion', '1000000000000000']], ['quadrilion', ['quadrillion', '1000000000000000']], ['q', ['quadrillion', '1000000000000000']],
]);
const IGNORABLE = new Set(['price', 'rate', 'today', 'now', 'please', 'of', 'the', 'is', 'چنده', 'چند', 'شده', 'امروز', 'الان', 'لطفا', 'لطفاً', 'قیمت', 'نرخ']);
const NUMBER = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';

export function normalize(input) {
  return normalizeAssetText(input).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٫]/g, '.').replace(/[،٬]/g, '').replace(/[؟?!،,؛:]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function tokens(value) { return normalize(value).split(' ').filter(Boolean); }
function magnitudeAt(parts, index) {
  const first = MAGNITUDES.get(parts[index]); const second = MAGNITUDES.get(parts[index + 1]);
  if (first && second && first[0] === 'thousand' && second[0] === 'billion') return { label: 'trillion', scale: Decimal.parse('1000000000000'), count: 2 };
  if (!first) return null; return { label: first[0], scale: Decimal.parse(first[1]), count: 1 };
}
function checked(value) {
  if (value.toString().replace(/[-.]/g, '').length > 1000) throw new Error('مقدار عددی بیش از حد بزرگ است');
  return value;
}
function cleanRequestWords(parts) {
  let result = parts.slice();
  while (result.length && IGNORABLE.has(result[0])) result.shift(); while (result.length && IGNORABLE.has(result[result.length - 1])) result.pop();
  if (result[0] === 'how' && result[1] === 'much' && result[2] === 'is') result = result.slice(3);
  if (result[0] === 'what' && result[1] === 'is') result = result.slice(2);
  return result.filter((part) => !IGNORABLE.has(part));
}
function parseAsset(value, registry, role) {
  const raw = normalize(value).replace(/^(?:to|in|به)\s+/i, '').trim();
  if (!raw) throw new Error(role === 'source' ? 'دارایی مبدأ مشخص نیست' : 'دارایی مقصد مشخص نیست');
  const exact = registry.matches(raw);
  if (exact.length > 1) throw new Error(`برای «${raw}» چند دارایی پیدا شد: ${exact.slice(0, 8).map((item) => `${item.name} (${item.symbol})`).join('، ')}. لطفاً CoinGecko ID یا نام کامل را وارد کن.`);
  if (exact.length === 1) return { id: exact[0].symbol || exact[0].id, raw };
  const parts = tokens(raw);
  for (let length = parts.length; length > 0; length -= 1) {
    const candidate = parts.slice(0, length).join(' '); const matches = registry.matches(candidate);
    if (matches.length > 1) throw new Error(`برای «${candidate}» چند دارایی پیدا شد: ${matches.slice(0, 8).map((item) => `${item.name} (${item.symbol})`).join('، ')}. لطفاً CoinGecko ID یا نام کامل را وارد کن.`);
    if (matches.length === 1 && parts.slice(length).every((part) => IGNORABLE.has(part))) return { id: matches[0].symbol || matches[0].id, raw };
  }
  if (parts.length > 1) throw new Error(`دارایی ${raw} شناخته نشد`);
  return { id: raw.toUpperCase(), raw };
}
function parseSide(value, registry, role) {
  const parts = cleanRequestWords(tokens(value)); if (!parts.length) throw new Error('درخواست تبدیل خالی است');
  let amount = Decimal.one(); let magnitude = null; let index = parts.findIndex((part) => new RegExp(`^${NUMBER}$`, 'u').test(part) || new RegExp(`^${NUMBER}([kmbtq])$`, 'iu').test(part));
  if (index >= 0) {
    const compact = parts[index].match(new RegExp(`^(${NUMBER})([kmbtq])$`, 'iu')); amount = Decimal.parse(compact ? compact[1] : parts[index]); index += 1;
    const compactMagnitude = compact && MAGNITUDES.get(compact[2].toLowerCase());
    const firstMagnitude = compactMagnitude ? { label: compactMagnitude[0], scale: Decimal.parse(compactMagnitude[1]), count: 0 } : magnitudeAt(parts, index);
    if (firstMagnitude) { amount = checked(amount.mul(firstMagnitude.scale)); magnitude = firstMagnitude.label; index += compact ? 0 : firstMagnitude.count; }
    if (parts[index] === 'and' || parts[index] === 'و' || parts[index] === '+') {
      const second = parts[index + 1]; const secondNumber = second && new RegExp(`^${NUMBER}$`, 'u').test(second) ? Decimal.parse(second) : null;
      if (secondNumber) { const secondMagnitude = magnitudeAt(parts, index + 2); if (!secondMagnitude) throw new Error('مقیاس عددی ناقص است'); amount = checked(amount.add(secondNumber.mul(secondMagnitude.scale))); index += 2 + secondMagnitude.count; }
    }
  } else index = 0;
  if (!amount.isPositive()) throw new Error('مقدار باید بزرگ‌تر از صفر باشد');
  return { amount, asset: parseAsset(parts.slice(index).join(' '), registry, role), magnitude };
}
function splitConnector(text) { const match = text.match(/\s+(?:to|in|به)\s+|\s*→\s*|\s*->\s*/iu); return match ? [text.slice(0, match.index), text.slice(match.index + match[0].length)] : null; }

export function parseConversionQuery(input, { registry = createAssetRegistry(), defaultTarget = 'IRT' } = {}) {
  const originalInput = String(input ?? ''); if (originalInput.length > 200) throw new Error('درخواست بیش از حد طولانی است'); const text = normalize(originalInput); if (!text) throw new Error('درخواست تبدیل خالی است');
  const sides = splitConnector(text);
  if (sides && !new RegExp(NUMBER, 'u').test(sides[0])) throw new Error('مقدار مبدأ مشخص نیست. نمونه: 100 USD to EUR');
  const sourceSide = parseSide(sides ? sides[0] : text, registry, 'source'); const targetSide = sides ? parseAsset(sides[1], registry, 'target') : parseAsset(defaultTarget, registry, 'target');
  return { intent: 'CONVERT', amount: sourceSide.amount, amountString: sourceSide.amount.toString(), source: sourceSide.asset.id, target: targetSide.id, sourceAssetId: sourceSide.asset.id, targetAssetId: targetSide.id, targetWasDefaulted: !sides, magnitude: sourceSide.magnitude, originalInput, raw: text };
}
export function normalizeDigits(value) { return normalize(value); }
