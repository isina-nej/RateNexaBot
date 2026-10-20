import { getJson, providerError } from '../api-client.js';

export const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';

export async function fetchCryptoUsdPrices(ids, { apiKey = '', fetcher = getJson } = {}) {
  const unique = [...new Set(ids.map(String))];
  if (!unique.length) return new Map();
  try {
    const headers = apiKey ? { 'x-cg-demo-api-key': apiKey } : {};
    const query = `ids=${encodeURIComponent(unique.join(','))}&vs_currencies=usd&include_last_updated_at=true&precision=full`;
    const data = await fetcher(`${COINGECKO_BASE}/simple/price?${query}`, { headers });
    const result = new Map();
    for (const id of unique) {
      const row = data[id];
      if (!row || row.usd === null || row.usd === undefined || !Number.isFinite(Number(row.usd)) || Number(row.usd) <= 0) throw new Error(`Missing crypto price: ${id}`);
      result.set(id, { assetId: id, symbol: id.toUpperCase(), usdPrice: String(row.usd), provider: 'coingecko', providerUpdatedAt: row.last_updated_at || null });
    }
    return result;
  } catch (error) { throw providerError(error, 'CoinGecko'); }
}

export async function fetchCoinList({ apiKey = '', fetcher = getJson } = {}) {
  try {
    const headers = apiKey ? { 'x-cg-demo-api-key': apiKey } : {};
    const data = await fetcher(`${COINGECKO_BASE}/coins/list?include_platform=true`, { headers });
    if (!Array.isArray(data)) throw new Error('CoinGecko response must be an array');
    return data;
  } catch (error) { throw providerError(error, 'CoinGecko'); }
}

export async function searchCryptoAssets(query, { apiKey = '', fetcher = getJson } = {}) {
  const text = String(query || '').trim();
  if (!text || text.length > 80) return [];
  try {
    const headers = apiKey ? { 'x-cg-demo-api-key': apiKey } : {};
    const data = await fetcher(`${COINGECKO_BASE}/search?query=${encodeURIComponent(text)}`, { headers });
    if (!Array.isArray(data?.coins)) throw new Error('CoinGecko search response must contain coins');
    return data.coins.filter((coin) => coin?.id && coin?.symbol && coin?.name).slice(0, 20);
  } catch (error) { throw providerError(error, 'CoinGecko'); }
}
