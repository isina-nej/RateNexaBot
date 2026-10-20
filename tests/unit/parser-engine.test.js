import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConversionQuery } from '../../tgcloud/lib/query-parser.js';
import { createAssetRegistry } from '../../tgcloud/lib/asset-registry.js';
import { createConversionEngine, createMemoryRateCache } from '../../tgcloud/lib/conversion-engine.js';
import { fetchFiatUsdPrices } from '../../tgcloud/lib/providers/frankfurter.js';
import { fetchCryptoUsdPrices } from '../../tgcloud/lib/providers/coingecko.js';

test('parser accepts Persian digits and aliases', () => {
  const query = parseConversionQuery('۲٫۵ بیت کوین به یورو');
  assert.equal(query.amount.toString(), '2.5');
  assert.equal(query.source, 'BTC');
  assert.equal(query.target, 'EUR');
});

test('engine uses USD pivot and starts independent providers together', async () => {
  const starts = [];
  const engine = createConversionEngine({
    registry: createAssetRegistry(), cache: createMemoryRateCache(),
    fiatFetcher: async () => { starts.push('fiat'); return new Map([['EUR', { usdPrice: '1.25', provider: 'test' }]]); },
    cryptoFetcher: async () => { starts.push('crypto'); return new Map([['bitcoin', { usdPrice: '50000', provider: 'test' }]]); },
  });
  const result = await engine.convert({ amount: '2', source: 'EUR', target: 'BTC' });
  assert.deepEqual(starts.sort(), ['crypto', 'fiat']);
  assert.equal(result.result, '0.00005');
});

test('same asset conversion does not call providers', async () => {
  let calls = 0;
  const engine = createConversionEngine({ registry: createAssetRegistry(), fiatFetcher: async () => { calls += 1; return new Map(); }, cryptoFetcher: async () => { calls += 1; return new Map(); } });
  const result = await engine.convert({ amount: '100', source: 'USD', target: 'USD' });
  assert.equal(result.result, '100');
  assert.equal(calls, 0);
});

test('provider adapters normalize Frankfurter reciprocals and batch CoinGecko IDs', async () => {
  const fiat = await fetchFiatUsdPrices(['EUR'], async () => [{ quote: 'EUR', rate: 0.8, date: '2026-10-20' }]);
  assert.equal(fiat.get('EUR').usdPrice, '1.25');
  let requested;
  const crypto = await fetchCryptoUsdPrices(['bitcoin', 'ethereum'], { fetcher: async (url) => { requested = url; return { bitcoin: { usd: 50000, last_updated_at: 1 }, ethereum: { usd: 2500, last_updated_at: 1 } }; } });
  assert.match(requested, /ids=bitcoin%2Cethereum/);
  assert.equal(crypto.get('ethereum').usdPrice, '2500');
});

test('provider adapters reject incomplete or invalid responses', async () => {
  await assert.rejects(() => fetchFiatUsdPrices(['EUR'], async () => ({ rate: 0.8 })));
  await assert.rejects(() => fetchFiatUsdPrices(['EUR'], async () => [{ quote: 'EUR', rate: 0 }]));
  await assert.rejects(() => fetchCryptoUsdPrices(['bitcoin'], { fetcher: async () => ({}) }));
});
