import { Decimal } from '../decimal.js';
import { getJson, providerError } from '../api-client.js';

export const FRANKFURTER_BASE = 'https://api.frankfurter.dev/v2';

export async function fetchFiatUsdPrices(codes, fetcher = getJson) {
  const normalized = [...new Set(codes.map((code) => code.toUpperCase()))];
  const quotes = normalized.filter((code) => code !== 'USD');
  if (!quotes.length) return new Map([['USD', { assetId: 'USD', symbol: 'USD', usdPrice: '1', provider: 'frankfurter', providerUpdatedAt: null }]]);
  try {
    const data = await fetcher(`${FRANKFURTER_BASE}/rates?base=USD&quotes=${encodeURIComponent(quotes.join(','))}`);
    if (!Array.isArray(data)) throw new Error('Frankfurter response must be an array');
    const result = new Map([['USD', { assetId: 'USD', symbol: 'USD', usdPrice: '1', provider: 'frankfurter', providerUpdatedAt: null }]]);
    for (const row of data) {
      const code = String(row.quote || '').toUpperCase();
      if (!quotes.includes(code) || row.rate === null || row.rate === undefined) continue;
      const sourceRate = Decimal.from(String(row.rate));
      if (!sourceRate.isPositive()) throw new Error(`Invalid fiat rate: ${code}`);
      const usdPrice = Decimal.one().div(sourceRate, 30).toString();
      result.set(code, { assetId: code, symbol: code, usdPrice, provider: 'frankfurter', providerUpdatedAt: row.date || null });
    }
    for (const code of quotes) if (!result.has(code)) throw new Error(`Missing fiat rate: ${code}`);
    return result;
  } catch (error) { throw providerError(error, 'Frankfurter'); }
}

export async function fetchFiatCurrencies(fetcher = getJson) {
  try { return await fetcher(`${FRANKFURTER_BASE}/currencies`); }
  catch (error) { throw providerError(error, 'Frankfurter'); }
}
