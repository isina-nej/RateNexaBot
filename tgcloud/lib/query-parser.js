import { Decimal } from './decimal.js';
import { createAssetRegistry, normalizeAssetText } from './asset-registry.js';

const MAGNITUDES = new Map([
  ['هزار', ['thousand', '1000']], ['thousand', ['thousand', '1000']], ['k', ['thousand', '1000']], ['کیلو', ['thousand', '1000']], ['hezar', ['thousand', '1000']],
  ['میلیون', ['million', '1000000']], ['million', ['million', '1000000']], ['milion', ['million', '1000000']], ['milyon', ['million', '1000000']], ['m', ['million', '1000000']],
  ['میلیارد', ['billion', '1000000000']], ['billion', ['billion', '1000000000']], ['milyard', ['billion', '1000000000']], ['milliard', ['billion', '1000000000']], ['b', ['billion', '1000000000']],
  ['همت', ['همت', '1000000000000']], ['hmt', ['همت', '1000000000000']],
  ['تریلیون', ['trillion', '1000000000000']], ['trillion', ['trillion', '1000000000000']], ['trilyon', ['trillion', '1000000000000']], ['t', ['trillion', '1000000000000']],
  ['کوادریلیون', ['quadrillion', '1000000000000000']], ['quadrillion', ['quadrillion', '1000000000000000']], ['quadrilion', ['quadrillion', '1000000000000000']], ['q', ['quadrillion', '1000000000000000']],
]);
const NUMBER_WORDS = new Map([
  ['صفر', 0], ['یک', 1], ['یك', 1], ['یه', 1], ['دو', 2], ['سه', 3], ['چهار', 4], ['پنج', 5], ['شش', 6], ['هفت', 7], ['هشت', 8], ['نه', 9], ['ده', 10], ['یازده', 11], ['دوازده', 12], ['سیزده', 13], ['چهارده', 14], ['پانزده', 15], ['شانزده', 16], ['هفده', 17], ['هجده', 18], ['نوزده', 19], ['بیست', 20], ['سی', 30], ['چهل', 40], ['پنجاه', 50], ['شصت', 60], ['هفتاد', 70], ['هشتاد', 80], ['نود', 90], ['دویست', 200], ['سیصد', 300], ['چهارصد', 400], ['پانصد', 500], ['ششصد', 600], ['هفتصد', 700], ['هشتصد', 800], ['نهصد', 900],
  ['zero', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10], ['eleven', 11], ['twelve', 12], ['thirteen', 13], ['fourteen', 14], ['fifteen', 15], ['sixteen', 16], ['seventeen', 17], ['eighteen', 18], ['nineteen', 19], ['twenty', 20], ['thirty', 30], ['forty', 40], ['fifty', 50], ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90],
]);
const HUNDRED_WORDS = new Set(['صد', 'hundred']);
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
function parseWordAmount(parts) {
  let total = Decimal.zero(); let current = Decimal.zero(); let consumed = 0; let sawNumber = false; let magnitude = null;
  for (; consumed < parts.length; consumed += 1) {
    const part = parts[consumed];
    if (NUMBER_WORDS.has(part)) { current = current.add(NUMBER_WORDS.get(part)); sawNumber = true; continue; }
    if (HUNDRED_WORDS.has(part)) { current = (current.isPositive() ? current : Decimal.one()).mul(100); sawNumber = true; continue; }
    if ((part === 'and' || part === 'و') && sawNumber) continue;
    const scale = MAGNITUDES.get(part);
    if (scale && !sawNumber && consumed === 0) { total = total.add(scale[1]); sawNumber = true; magnitude = scale[0]; continue; }
    if (scale && sawNumber) { total = total.add((current.isPositive() ? current : Decimal.one()).mul(scale[1])); current = Decimal.zero(); magnitude = scale[0]; continue; }
    break;
  }
  if (!sawNumber) return null;
  return { amount: checked(total.add(current)), count: consumed, magnitude };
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
  const wordAmount = index < 0 ? parseWordAmount(parts) : null;
  if (wordAmount) { amount = wordAmount.amount; magnitude = wordAmount.magnitude; index = wordAmount.count; }
  else if (index >= 0) {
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
  const assetText = parts.slice(index).join(' ');
  const asset = assetText ? parseAsset(assetText, registry, role) : magnitude === 'همت' ? parseAsset('IRT', registry, role) : parseAsset(assetText, registry, role);
  if (magnitude === 'همت' && asset.id !== 'IRT') throw new Error('همت واحد تومان است؛ برای تبدیل بنویس «۲ همت به دلار».');
  return { amount, asset, magnitude };
}
function splitConnector(text) { const match = text.match(/\s+(?:to|in|به)\s+|\s*→\s*|\s*->\s*/iu); return match ? [text.slice(0, match.index), text.slice(match.index + match[0].length)] : null; }

export function parseConversionQuery(input, { registry = createAssetRegistry(), defaultTarget = 'IRT' } = {}) {
  const originalInput = String(input ?? ''); if (originalInput.length > 200) throw new Error('درخواست بیش از حد طولانی است'); const text = normalize(originalInput); if (!text) throw new Error('درخواست تبدیل خالی است');
  const sides = splitConnector(text);
  const sourceSide = parseSide(sides ? sides[0] : text, registry, 'source'); const targetSide = sides ? parseAsset(sides[1], registry, 'target') : parseAsset(defaultTarget, registry, 'target');
  return { intent: 'CONVERT', amount: sourceSide.amount, amountString: sourceSide.amount.toString(), source: sourceSide.asset.id, target: targetSide.id, sourceAssetId: sourceSide.asset.id, targetAssetId: targetSide.id, targetWasDefaulted: !sides, magnitude: sourceSide.magnitude, originalInput, raw: text };
}
export function normalizeDigits(value) { return normalize(value); }
