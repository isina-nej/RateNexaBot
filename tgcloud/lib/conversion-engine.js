import { Decimal } from './decimal.js';
import { createAssetRegistry } from './asset-registry.js';
import { fetchFiatUsdPrices } from './providers/frankfurter.js';
import { fetchCryptoUsdPrices } from './providers/coingecko.js';

const defaultFiatFetcher = (codes) => fetchFiatUsdPrices(codes);
const defaultCryptoFetcher = (ids, options) => fetchCryptoUsdPrices(ids, options);
const defaultIrtFetcher = async () => { throw new Error('نرخ بازار آزاد تومان در دسترس نیست'); };

export function createMemoryRateCache(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    async get(id) { const value = values.get(id); return value && value.expiresAt > Date.now() ? value : null; },
    async set(id, value) { values.set(id, value); },
    values,
  };
}

export function createConversionEngine({ registry = createAssetRegistry(), cache = createMemoryRateCache(), fiatFetcher = defaultFiatFetcher, cryptoFetcher = defaultCryptoFetcher, irtFetcher = defaultIrtFetcher, cryptoApiKey = '', beforeFetch = async () => {}, now = () => Date.now() } = {}) {
  const sleep = (ms) => typeof setTimeout === 'function' ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
  async function loadGroup(missing, fetcher, lockKey, ttl, fetchOptions = undefined, provider = 'unknown') {
    if (!missing.length) return new Map();
    const readFresh = async () => {
      const entries = await Promise.all(missing.map(async (asset) => [asset.id, await cache.get(asset.id)]));
      return new Map(entries.filter(([, value]) => value).map(([id, value]) => [id, value]));
    };
    let lease = null;
    if (cache.acquireLease) {
      lease = await cache.acquireLease(lockKey);
      if (!lease) {
        await sleep(75);
        const refreshed = await readFresh();
        if (refreshed.size === missing.length) return refreshed;
        lease = await cache.acquireLease(lockKey);
        if (!lease) throw new Error('نرخ در حال به‌روزرسانی است؛ کمی بعد دوباره تلاش کنید');
      }
    }
    try {
      const quota = await beforeFetch({ provider, count: missing.length, assets: missing });
      if (quota && quota.allowed === false) throw new Error('Provider rate limit reached; please retry later');
      const response = fetchOptions === undefined
        ? await fetcher(missing.map((asset) => asset.assetType === 'FIAT' ? asset.symbol : asset.providerId))
        : await fetcher(missing.map((asset) => asset.assetType === 'FIAT' ? asset.symbol : asset.providerId), fetchOptions);
      const result = new Map();
      for (const [key, rate] of response) {
        const value = { ...rate, expiresAt: now() + ttl, fetchedAt: now(), isStale: false };
        result.set(key, value);
        await cache.set(key, value, lease?.leaseToken, lockKey);
      }
      return result;
    } finally { if (lease && cache.releaseLease) await cache.releaseLease(lease); }
  }

  async function convert({ amount, source, target }) {
    const sourceAsset = registry.resolve(source);
    const targetAsset = registry.resolve(target);
    if (!sourceAsset || !targetAsset || !sourceAsset.isActive || !targetAsset.isActive) throw new Error('دارایی پشتیبانی نمی‌شود');
    const value = Decimal.from(amount);
    if (!value.isPositive()) throw new Error('مقدار باید بزرگ‌تر از صفر باشد');
    const ids = [sourceAsset, targetAsset];
    const tomanAsset = registry.resolve('IRT');
    const displayAssets = sourceAsset.id === 'IRT' || targetAsset.id === 'IRT' || !tomanAsset ? ids : [...ids, tomanAsset];
    const uniqueDisplayAssets = [...new Map(displayAssets.map((asset) => [asset.id, asset])).values()];
    const cached = await Promise.all(uniqueDisplayAssets.map(async (asset) => [asset.id, await cache.get(asset.id)]));
    const rates = new Map(cached.filter(([, rate]) => rate).map(([id, rate]) => [id, rate]));
    if (ids.some((asset) => asset.id === 'USD')) rates.set('USD', { usdPrice: '1', provider: 'internal', providerUpdatedAt: null, fetchedAt: now(), expiresAt: Number.MAX_SAFE_INTEGER, isStale: false });
    const missing = uniqueDisplayAssets.filter((asset) => asset.id !== 'IRR' && !rates.has(asset.id));
    const iranMissing = missing.filter((asset) => asset.id === 'IRT');
    const fiatMissing = missing.filter((asset) => asset.assetType === 'FIAT' && asset.id !== 'IRT');
    const cryptoMissing = missing.filter((asset) => asset.assetType === 'CRYPTO' || asset.assetType === 'STABLECOIN');
    const requests = [
      loadGroup(fiatMissing, fiatFetcher, `rates:fiat:${fiatMissing.map((asset) => asset.symbol).sort().join(',')}`, 86_400_000, undefined, 'frankfurter'),
      loadGroup(iranMissing, irtFetcher, 'rates:iran-free:USD_IRR_FREE', 1_800_000, undefined, 'iran-market'),
      loadGroup(cryptoMissing, cryptoFetcher, `rates:crypto:${cryptoMissing.map((asset) => asset.providerId).sort().join(',')}`, 60_000, { apiKey: cryptoApiKey }, 'coingecko'),
    ];
    const responses = await Promise.allSettled(requests);
    for (const response of responses) {
      if (response.status === 'rejected') throw response.reason;
      for (const [key, value] of response.value) rates.set(key, value);
    }
    if (!rates.has('IRR') && rates.has('IRT')) {
      const tomanRate = Decimal.from(rates.get('IRT').usdPrice);
      rates.set('IRR', { ...rates.get('IRT'), assetId: 'IRR', symbol: 'IRR', usdPrice: tomanRate.div(10, 40).toString(), provider: 'iran-market-derived' });
    }
    for (const asset of ids) { const rate = rates.get(asset.id); if (!rate) throw new Error(`نرخ ${asset.symbol} موجود نیست`); }
    const sourceRate = Decimal.from(rates.get(sourceAsset.id).usdPrice);
    const targetRate = Decimal.from(rates.get(targetAsset.id).usdPrice);
    const tomanEntry = rates.get('IRT');
    if (!tomanEntry) throw new Error('نرخ تومان موجود نیست');
    const tomanRate = Decimal.from(tomanEntry.usdPrice);
    if (!sourceRate.isPositive() || !targetRate.isPositive()) throw new Error('نرخ دریافتی نامعتبر است');
    const result = value.mul(sourceRate).div(targetRate, 40);
    if (!tomanRate.isPositive()) throw new Error('نرخ تومان دریافتی نامعتبر است');
    const sourceTomanRate = sourceRate.div(tomanRate, 40);
    const providerUpdatedAt = uniqueDisplayAssets.map((asset) => rates.get(asset.id)?.providerUpdatedAt).filter(Boolean);
    return { amount: value.toString(), result: sourceAsset.id === targetAsset.id ? value.toString() : result.toString(), source: sourceAsset, target: targetAsset, sourceRate: sourceRate.toString(), targetRate: targetRate.toString(), sourceTomanRate: sourceTomanRate.toString(), isStale: uniqueDisplayAssets.some((asset) => rates.get(asset.id)?.isStale), fetchedAt: Math.max(...uniqueDisplayAssets.map((asset) => rates.get(asset.id)?.fetchedAt || 0)), providerUpdatedAt };
  }
  return { convert };
}
