import { Decimal } from '../decimal.js';
import { getJson, providerError } from '../api-client.js';

export const IRAN_MARKET_BASE = 'https://raw.githubusercontent.com/iran-market/iran-market.github.io/main/data/latest-toman.json';

export async function fetchIranFreeMarketUsdPrice({ fetcher = getJson } = {}) {
  try {
    const payload = await fetcher(IRAN_MARKET_BASE);
    const rows = Object.values(payload?.data?.categories || {}).flat();
    const quote = rows.find((row) => row?.symbol === 'USD_IRR_FREE');
    if (!quote || quote.stale === true) throw new Error('Iran free-market USD rate is stale or missing');
    const tomanPerUsd = Decimal.from(String(quote.price));
    if (!tomanPerUsd.isPositive()) throw new Error('Iran free-market USD rate is invalid');
    return new Map([['IRT', {
      assetId: 'IRT',
      symbol: 'IRT',
      usdPrice: Decimal.one().div(tomanPerUsd, 30).toString(),
      provider: 'iran-market',
      providerUpdatedAt: quote.timestamp || payload.data.generated_at || null,
    }]]);
  } catch (error) { throw providerError(error, 'IranMarket'); }
}
