import { Decimal } from './decimal.js';
import { createAssetRegistry } from './asset-registry.js';

const defaultFiatFetcher = (...args) => import('./providers/frankfurter.js').then((module) => module.fetchFiatUsdPrices(...args));
const defaultCryptoFetcher = (...args) => import('./providers/coingecko.js').then((module) => module.fetchCryptoUsdPrices(...args));

export function createMemoryRateCache(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    async get(id) { const value = values.get(id); return value && value.expiresAt > Date.now() ? value : null; },
    async set(id, value) { values.set(id, value); },
    values,
  };
}

export function createConversionEngine({ registry = createAssetRegistry(), cache = createMemoryRateCache(), fiatFetcher = defaultFiatFetcher, cryptoFetcher = defaultCryptoFetcher, cryptoApiKey = '', now = () => Date.now() } = {}) {
  async function convert({ amount, source, target }) {
    const sourceAsset = registry.resolve(source);
    const targetAsset = registry.resolve(target);
    if (!sourceAsset || !targetAsset || !sourceAsset.isActive || !targetAsset.isActive) throw new Error('دارایی پشتیبانی نمی‌شود');
    const value = Decimal.from(amount);
    if (!value.isPositive()) throw new Error('مقدار باید بزرگ‌تر از صفر باشد');
    if (sourceAsset.id === targetAsset.id) return { amount: value.toString(), result: value.toString(), source: sourceAsset, target: targetAsset, sourceRate: '1', targetRate: '1', isStale: false, fetchedAt: now(), providerUpdatedAt: [] };

    const ids = [sourceAsset, targetAsset];
    const cached = await Promise.all(ids.map(async (asset) => [asset.id, await cache.get(asset.id)]));
    const rates = new Map(cached.filter(([, rate]) => rate).map(([id, rate]) => [id, rate]));
    const missing = ids.filter((asset) => !rates.has(asset.id));
    const fiatMissing = missing.filter((asset) => asset.assetType === 'FIAT');
    const cryptoMissing = missing.filter((asset) => asset.assetType === 'CRYPTO' || asset.assetType === 'STABLECOIN');
    const requests = [];
    if (fiatMissing.length) requests.push(fiatFetcher(fiatMissing.map((asset) => asset.symbol)));
    if (cryptoMissing.length) requests.push(cryptoFetcher(cryptoMissing.map((asset) => asset.providerId), { apiKey: cryptoApiKey }));
    const responses = await Promise.allSettled(requests);
    let responseIndex = 0;
    if (fiatMissing.length) {
      const result = responses[responseIndex++];
      if (result.status === 'rejected') throw result.reason;
      for (const [key, rate] of result.value) rates.set(key, { ...rate, expiresAt: now() + 86_400_000, fetchedAt: now(), isStale: false });
    }
    if (cryptoMissing.length) {
      const result = responses[responseIndex++];
      if (result.status === 'rejected') throw result.reason;
      for (const [key, rate] of result.value) rates.set(key, { ...rate, expiresAt: now() + 60_000, fetchedAt: now(), isStale: false });
    }
    for (const asset of ids) { const rate = rates.get(asset.id); if (!rate) throw new Error(`نرخ ${asset.symbol} موجود نیست`); await cache.set(asset.id, rate); }
    const sourceRate = Decimal.from(rates.get(sourceAsset.id).usdPrice);
    const targetRate = Decimal.from(rates.get(targetAsset.id).usdPrice);
    const result = value.mul(sourceRate).div(targetRate, 40);
    return { amount: value.toString(), result: result.toString(), source: sourceAsset, target: targetAsset, sourceRate: sourceRate.toString(), targetRate: targetRate.toString(), isStale: Boolean(rates.get(sourceAsset.id).isStale || rates.get(targetAsset.id).isStale), fetchedAt: Math.max(rates.get(sourceAsset.id).fetchedAt || 0, rates.get(targetAsset.id).fetchedAt || 0), providerUpdatedAt: [rates.get(sourceAsset.id).providerUpdatedAt, rates.get(targetAsset.id).providerUpdatedAt].filter(Boolean) };
  }
  return { convert };
}
