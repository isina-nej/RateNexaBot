import { api, fetch as sdkFetch } from 'sdk';
import { parseConversionQuery } from '../lib/query-parser.js';
import { createAssetRegistry } from '../lib/asset-registry.js';
import { createConversionEngine } from '../lib/conversion-engine.js';
import { createDatabaseRateCache } from '../lib/rate-cache.js';
import { loadAssetCatalog, discoverCryptoCatalog, syncFiatCatalog } from '../lib/asset-catalog.js';
import { createDatabaseRateLimiter } from '../lib/rate-limiter.js';
import { getJson } from '../lib/api-client.js';
import { fetchFiatUsdPrices, fetchFiatCurrencies } from '../lib/providers/frankfurter.js';
import { fetchCryptoUsdPrices, searchCryptoAssets } from '../lib/providers/coingecko.js';

const registry = createAssetRegistry();
const limiter = createDatabaseRateLimiter({ limits: { frankfurter: { limit: 60, windowMs: 60_000 }, coingecko: { limit: 30, windowMs: 60_000 } } });
const runtimeJson = (url, options = {}) => getJson(url, { ...options, requester: sdkFetch });
const engine = createConversionEngine({ registry, cache: createDatabaseRateCache(), fiatFetcher: (codes) => fetchFiatUsdPrices(codes, runtimeJson), cryptoFetcher: (ids, options) => fetchCryptoUsdPrices(ids, { ...options, fetcher: runtimeJson }), beforeFetch: ({ provider }) => limiter.consume(provider) });
const syncDynamicFiat = () => syncFiatCatalog({ fetcher: () => fetchFiatCurrencies(runtimeJson) });
const discoverDynamicCrypto = (query) => discoverCryptoCatalog(query, { searcher: (value, options) => searchCryptoAssets(value, { ...options, fetcher: runtimeJson }) });
let loadedAt = 0;

export default async function (query) {
  const text = String(query?.query || '').trim();
  if (!text) return api.answerInlineQuery({ inline_query_id: query.id, results: [], cache_time: 1, is_personal: true });
  try {
    const parsed = parseConversionQuery(text);
    if (Date.now() - loadedAt > 60_000) { try { registry.addMany(await loadAssetCatalog()); } catch {} loadedAt = Date.now(); }
    for (const value of [parsed.source, parsed.target]) if (!registry.resolve(value)) {
      try { registry.addMany(await syncDynamicFiat()); } catch {}
      if (!registry.resolve(value)) { try { registry.addMany(await discoverDynamicCrypto(value)); } catch {} }
    }
    const result = await engine.convert(parsed);
    return api.answerInlineQuery({ inline_query_id: query.id, cache_time: 5, is_personal: true, results: [{ type: 'article', id: `${Date.now()}`, title: `${result.amount} ${result.source.symbol} → ${result.target.symbol}`, description: result.result, input_message_content: { message_text: `${result.amount} ${result.source.symbol} ≈ ${result.result} ${result.target.symbol}` } }] });
  } catch {
    return api.answerInlineQuery({ inline_query_id: query.id, results: [], cache_time: 2, is_personal: true });
  }
}
