import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConversionQuery } from '../../tgcloud/lib/query-parser.js';
import { createAssetRegistry } from '../../tgcloud/lib/asset-registry.js';
import { createConversionEngine } from '../../tgcloud/lib/conversion-engine.js';

const parse = (input) => parseConversionQuery(input, { registry: createAssetRegistry() });

for (const [input, amount, source, target] of [
  ['دلار', '1', 'USD', 'IRT'], ['USD', '1', 'USD', 'IRT'], ['dolar', '1', 'USD', 'IRT'], ['$','1', 'USD', 'IRT'],
  ['۵۰۰ یورو', '500', 'EUR', 'IRT'], ['2 bitcoin', '2', 'BTC', 'IRT'], ['0.05 ETH', '0.05', 'ETH', 'IRT'],
  ['200 million USD', '200000000', 'USD', 'IRT'], ['۲۰۰ میلیون دلار', '200000000', 'USD', 'IRT'],
  ['یک میلیون دلار', '1000000', 'USD', 'IRT'], ['one million dollars', '1000000', 'USD', 'IRT'],
  ['میلیون دلار', '1000000', 'USD', 'IRT'], ['billion USD', '1000000000', 'USD', 'IRT'],
  ['۲ همت', '2000000000000', 'IRT', 'IRT'], ['۲ همت تومان', '2000000000000', 'IRT', 'IRT'], ['همت تومان', '1000000000000', 'IRT', 'IRT'],
  ['2.5 billion USDT', '2500000000', 'USDT', 'IRT'], ['۲.۵ میلیارد تتر', '2500000000', 'USDT', 'IRT'],
  ['500k BTC', '500000', 'BTC', 'IRT'], ['1.2m EUR', '1200000', 'EUR', 'IRT'], ['۱.۵ تریلیون ین', '1500000000000', 'JPY', 'IRT'],
  ['200 milion dolar', '200000000', 'USD', 'IRT'], ['۲۰۰ هزار دلار', '200000', 'USD', 'IRT'],
  ['۱.۲۵ میلیون یورو به بیت‌کوین', '1250000', 'EUR', 'BTC'], ['۲ میلیون و ۵۰۰ هزار دلار', '2500000', 'USD', 'IRT'],
  ['100 USD to EUR', '100', 'USD', 'EUR'], ['۲۰۰ دلار به بیت کوین', '200', 'USD', 'BTC'], ['500 USDT به درهم', '500', 'USDT', 'AED'],
  ['قیمت امروز یورو', '1', 'EUR', 'IRT'], ['bitcoin price', '1', 'BTC', 'IRT'], ['how much is btc', '1', 'BTC', 'IRT'],
]) {
  test(`smart parser: ${input}`, () => {
    const result = parse(input);
    assert.equal(result.amount.toString(), amount);
    assert.equal(result.source, source);
    assert.equal(result.target, target);
  });
}

test('parser normalizes Arabic digits, zero width characters, and symbols', () => {
  const result = parse('١٠٠\u200c بیت‌کوین→€');
  assert.equal(result.amount.toString(), '100');
  assert.equal(result.source, 'BTC');
  assert.equal(result.target, 'EUR');
});

test('default target is configurable while IRT remains the initial default', () => {
  assert.equal(parse('USD').target, 'IRT');
  assert.equal(parseConversionQuery('USD', { registry: createAssetRegistry(), defaultTarget: 'EUR' }).target, 'EUR');
});

test('parser preserves explicit targets and rejects negative, malformed, and oversized values', () => {
  assert.equal(parse('100 USD to CAD').target, 'CAD');
  assert.throws(() => parse('-1 USD'));
  assert.throws(() => parse('100 USD EUR'));
  assert.throws(() => parse(`${'9'.repeat(1000)} million USD`));
});

test('duplicate coin symbols remain ambiguous', () => {
  const registry = createAssetRegistry([
    { id: 'coin-one', providerId: 'coin-one', symbol: 'DUP', name: 'Coin One', assetType: 'CRYPTO' },
    { id: 'coin-two', providerId: 'coin-two', symbol: 'DUP', name: 'Coin Two', assetType: 'CRYPTO' },
  ]);
  assert.throws(() => parseConversionQuery('DUP', { registry }));
});

test('natural aliases and price questions default to IRT', () => {
  for (const [input, source] of [['دلار آمریکا', 'USD'], ['دلار امریکا', 'USD'], ['dollar usd', 'USD'], ['us dollar', 'USD'], ['$' , 'USD'], ['یورو', 'EUR'], ['yuro', 'EUR'], ['€', 'EUR'], ['بیت‌کوین', 'BTC'], ['bit coin', 'BTC'], ['bitkoin', 'BTC'], ['₿', 'BTC'], ['teter', 'USDT'], ['تتر', 'USDT'], ['نرخ دلار', 'USD'], ['دلار چنده؟', 'USD'], ['قیمت تتر الان', 'USDT']]) {
    const result = parse(input);
    assert.equal(result.amountString, '1');
    assert.equal(result.source, source);
    assert.equal(result.target, 'IRT');
    assert.equal(result.targetWasDefaulted, true);
  }
});

test('TON, Toman, USD and USDT remain distinct assets', () => {
  assert.equal(parse('TON').source, 'TON');
  assert.equal(parse('تومان').source, 'IRT');
  assert.equal(parse('تومن').source, 'IRT');
  assert.equal(parse('ریال').source, 'IRR');
  assert.equal(parse('USD').source, 'USD');
  assert.equal(parse('USDT').source, 'USDT');
});

test('common Iraqi dinar names resolve to IQD', () => {
  assert.equal(parse('دینار').source, 'IQD');
  assert.equal(parse('دینار عراق').source, 'IQD');
});

test('large Persian amount can explicitly target USD', () => {
  const result = parse('۲ میلیارد تومان به دلار');
  assert.equal(result.amountString, '2000000000');
  assert.equal(result.source, 'IRT');
  assert.equal(result.target, 'USD');
  assert.equal(result.targetWasDefaulted, false);
});

test('hemّت is a toman unit and needs a connector for dollar conversion', () => {
  const result = parse('۲ همت به دلار');
  assert.equal(result.source, 'IRT');
  assert.equal(result.target, 'USD');
  assert.throws(() => parse('۲ همت دلار'), /همت واحد تومان/);
});

test('missing IRT provider is explicit and never falls back to IRR', async () => {
  const engine = createConversionEngine({ registry: createAssetRegistry() });
  await assert.rejects(() => engine.convert({ amount: '1', source: 'USD', target: 'IRT' }), /بازار آزاد تومان/);
});
