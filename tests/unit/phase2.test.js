import test from 'node:test';
import assert from 'node:assert/strict';
import { Decimal } from '../../tgcloud/lib/decimal.js';
import { createAssetRegistry } from '../../tgcloud/lib/asset-registry.js';
import { normalizeFiatCatalog, normalizeCryptoSearchResults } from '../../tgcloud/lib/asset-catalog-core.js';
import { createMemoryLeaseStore } from '../../tgcloud/lib/cache-lock.js';
import { createConversionEngine, createMemoryRateCache } from '../../tgcloud/lib/conversion-engine.js';
import { parseConversionQuery } from '../../tgcloud/lib/query-parser.js';

for (const [input, expected] of [['1e-8', '0.00000001'], ['1000000000000000000000', '1000000000000000000000'], ['.5', '0.5'], ['-0.5', '-0.5']]) {
  test(`decimal parses ${input}`, () => assert.equal(Decimal.parse(input).toString(), expected));
}

test('decimal rounding is half away from zero', () => {
  assert.equal(Decimal.parse('1.25').round(1).toString(), '1.3');
  assert.equal(Decimal.parse('-1.25').round(1).toString(), '-1.3');
});

test('decimal bounds reject oversized input', () => {
  assert.throws(() => Decimal.parse('9'.repeat(1001)));
  assert.throws(() => Decimal.parse('1e1001'));
  assert.throws(() => Decimal.parse('Infinity'));
});

test('asset search prioritizes exact keys and aliases', () => {
  const registry = createAssetRegistry([{ id: 'example-token', providerId: 'example-token', symbol: 'EXM', name: 'Example Token', aliases: ['نمونه'], assetType: 'CRYPTO' }]);
  assert.equal(registry.resolve('نمونه').id, 'example-token');
  assert.equal(registry.search('EXM')[0].id, 'example-token');
});

test('duplicate symbols remain ambiguous instead of selecting a random asset', () => {
  const registry = createAssetRegistry([
    { id: 'one', providerId: 'one', symbol: 'DUP', name: 'One', assetType: 'CRYPTO' },
    { id: 'two', providerId: 'two', symbol: 'DUP', name: 'Two', assetType: 'CRYPTO' },
  ]);
  assert.equal(registry.resolve('DUP'), null);
  assert.equal(registry.matches('DUP').length, 2);
});

test('asset search supports pagination', () => {
  const registry = createAssetRegistry([{ id: 'a', symbol: 'AA', name: 'Alpha', assetType: 'CRYPTO' }, { id: 'b', symbol: 'AB', name: 'Alpine', assetType: 'CRYPTO' }]);
  assert.equal(registry.search('Al', 1, 1).length, 1);
});

test('catalog normalizers preserve fiat codes and crypto network metadata', () => {
  assert.equal(normalizeFiatCatalog({ AED: 'UAE Dirham', SAR: 'Saudi Riyal' })[0].symbol, 'AED');
  assert.equal(normalizeFiatCatalog([{ iso_code: 'AED', name: 'United Arab Emirates Dirham' }])[0].symbol, 'AED');
  const [coin] = normalizeCryptoSearchResults([{ id: 'token', symbol: 'tok', name: 'Token', platforms: { ethereum: '0xabc' } }]);
  assert.deepEqual({ network: coin.network, contractAddress: coin.contractAddress }, { network: 'ethereum', contractAddress: '0xabc' });
});

for (const [input, source, target] of [['١٠ USD → EUR', 'USD', 'EUR'], ['100 usd in eur', 'USD', 'EUR'], ['۲ بیت کوین به تتر', 'BTC', 'USDT']]) {
  test(`parser supports ${input}`, () => { const result = parseConversionQuery(input); assert.equal(result.source, source); assert.equal(result.target, target); });
}

test('parser defaults amount to one when a connector has no amount', () => {
  for (const [input, source, target] of [['USD to EUR', 'USD', 'EUR'], ['دلار به ریال ایران', 'USD', 'IRR'], ['دلار به ریال', 'USD', 'IRR'], ['دلار به تومان', 'USD', 'IRT'], ['دلار به تومن', 'USD', 'IRT']]) {
    const result = parseConversionQuery(input);
    assert.equal(result.amountString, '1');
    assert.equal(result.source, source);
    assert.equal(result.target, target);
  }
});

test('parser still rejects malformed or empty conversion text', () => {
  assert.throws(() => parseConversionQuery('100 USD EUR'));
});

test('memory lease prevents duplicate refresh and recovers expired leases', async () => {
  let clock = 1000;
  const leases = createMemoryLeaseStore({ now: () => clock });
  const first = await leases.acquire('btc', 100);
  assert.ok(first);
  assert.equal(await leases.acquire('btc', 100), null);
  assert.equal(await leases.owns(first), true);
  clock = 1200;
  const second = await leases.acquire('btc', 100);
  assert.ok(second);
  assert.equal(await leases.release(first), false);
  assert.equal(await leases.owns(second), true);
});

test('engine uses cache hits without provider calls', async () => {
  const cache = createMemoryRateCache({ USD: { usdPrice: '1', expiresAt: Date.now() + 10000 }, EUR: { usdPrice: '2', expiresAt: Date.now() + 10000 }, IRT: { usdPrice: '0.000004', expiresAt: Date.now() + 10000 } });
  let calls = 0;
  const engine = createConversionEngine({ cache, fiatFetcher: async () => { calls += 1; return new Map(); } });
  assert.equal((await engine.convert({ amount: '3', source: 'EUR', target: 'USD' })).result, '6');
  assert.equal(calls, 0);
});

test('engine rejects zero and negative provider prices', async () => {
  const engine = createConversionEngine({ fiatFetcher: async () => new Map([['EUR', { usdPrice: '0', provider: 'test' }]]) });
  await assert.rejects(() => engine.convert({ amount: '1', source: 'EUR', target: 'USD' }));
  await assert.rejects(() => engine.convert({ amount: '-1', source: 'EUR', target: 'USD' }));
});

test('engine shares a refresh lease across concurrent conversions', async () => {
  const values = new Map();
  const leaseStore = createMemoryLeaseStore();
  const cache = {
    async get(key) { const value = values.get(key); return value && value.expiresAt > Date.now() ? value : null; },
    async set(key, value) { values.set(key, value); },
    acquireLease: leaseStore.acquire,
    releaseLease: leaseStore.release,
  };
  let calls = 0;
  const engine = createConversionEngine({ cache, fiatFetcher: async () => { calls += 1; await new Promise((resolve) => setTimeout(resolve, 10)); return new Map([['EUR', { usdPrice: '2', provider: 'test' }]]); }, irtFetcher: async () => new Map([['IRT', { usdPrice: '0.000004', provider: 'test' }]]) });
  await Promise.all([engine.convert({ amount: '1', source: 'EUR', target: 'USD' }), engine.convert({ amount: '1', source: 'EUR', target: 'USD' })]);
  assert.equal(calls, 1);
});
