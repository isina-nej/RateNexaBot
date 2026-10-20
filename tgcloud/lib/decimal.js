const MAX_DIGITS = 1000;

function normalizeDigits(value) {
  return String(value)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٬،]/g, '')
    .replace(/٫/g, '.');
}

export class Decimal {
  constructor(coefficient, scale = 0) {
    if (typeof coefficient !== 'bigint' || !Number.isInteger(scale) || scale < 0) throw new Error('Invalid decimal');
    let c = coefficient;
    let s = scale;
    while (s > 0 && c % 10n === 0n) { c /= 10n; s -= 1; }
    this.coefficient = c;
    this.scale = s;
  }

  static parse(input) {
    const value = normalizeDigits(input).trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) throw new Error('Invalid amount');
    const [mantissa, exponentText] = value.toLowerCase().split('e');
    const exponent = exponentText ? Number(exponentText) : 0;
    if (!Number.isInteger(exponent) || Math.abs(exponent) > MAX_DIGITS) throw new Error('Amount exponent is too large');
    const sign = mantissa.startsWith('-') ? -1n : 1n;
    const unsigned = mantissa.replace(/^[+-]/, '');
    const [whole, fraction = ''] = unsigned.split('.');
    const digits = `${whole || '0'}${fraction}`.replace(/^0+(?=\d)/, '');
    let scale = fraction.length - exponent;
    let coefficient = BigInt(digits || '0');
    if (scale < 0) { coefficient *= 10n ** BigInt(-scale); scale = 0; }
    if (scale > MAX_DIGITS || digits.length > MAX_DIGITS) throw new Error('Amount is too large');
    return new Decimal(sign * coefficient, scale);
  }

  static from(value) { return value instanceof Decimal ? value : Decimal.parse(value); }
  static zero() { return new Decimal(0n); }
  static one() { return new Decimal(1n); }
  _align(other) {
    const b = Decimal.from(other);
    const scale = Math.max(this.scale, b.scale);
    return [this.coefficient * 10n ** BigInt(scale - this.scale), b.coefficient * 10n ** BigInt(scale - b.scale), scale];
  }
  add(other) { const [a, b, s] = this._align(other); return new Decimal(a + b, s); }
  sub(other) { const [a, b, s] = this._align(other); return new Decimal(a - b, s); }
  mul(other) { const b = Decimal.from(other); return new Decimal(this.coefficient * b.coefficient, this.scale + b.scale); }
  div(other, precision = 40) {
    const b = Decimal.from(other);
    if (b.coefficient === 0n) throw new Error('Division by zero');
    const sign = (this.coefficient < 0n) === (b.coefficient < 0n) ? 1n : -1n;
    const numerator = (this.coefficient < 0n ? -this.coefficient : this.coefficient) * 10n ** BigInt(precision);
    const denominator = b.coefficient < 0n ? -b.coefficient : b.coefficient;
    return new Decimal(sign * (numerator / denominator), precision + this.scale - b.scale);
  }
  compare(other) { const [a, b] = this._align(other); return a < b ? -1 : a > b ? 1 : 0; }
  isPositive() { return this.coefficient > 0n; }
  abs() { return new Decimal(this.coefficient < 0n ? -this.coefficient : this.coefficient, this.scale); }
  round(scale = 2) {
    if (!Number.isInteger(scale) || scale < 0) throw new Error('Invalid rounding scale');
    if (this.scale <= scale) return new Decimal(this.coefficient * 10n ** BigInt(scale - this.scale), scale);
    const factor = 10n ** BigInt(this.scale - scale);
    let q = this.coefficient / factor;
    const remainder = this.coefficient < 0n ? -(this.coefficient % factor) : this.coefficient % factor;
    if (remainder * 2n >= factor) q += this.coefficient < 0n ? -1n : 1n;
    return new Decimal(q, scale);
  }
  toString() {
    const negative = this.coefficient < 0n;
    let digits = (negative ? -this.coefficient : this.coefficient).toString();
    if (this.scale === 0) return `${negative ? '-' : ''}${digits}`;
    if (digits.length <= this.scale) digits = digits.padStart(this.scale + 1, '0');
    const point = digits.length - this.scale;
    return `${negative ? '-' : ''}${digits.slice(0, point)}.${digits.slice(point)}`.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  }
  valueOf() { return Number(this.toString()); }
}

export function parseDecimal(value) { return Decimal.parse(value); }
