# RateNexa Bot

RateNexa is a Telegram Serverless currency and crypto converter. It accepts English or Persian conversion text such as `100 USD to EUR`, `0.5 BTC to ETH`, and `۲٫۵ بیت کوین به یورو`.

The engine stores every provider quote as a USD price and calculates `amount × sourceUsd / targetUsd` with a BigInt-backed decimal type. Fiat requests use Frankfurter, crypto requests use CoinGecko, and independent provider requests run in parallel. Crypto requests for both sides are batched. `usd_rates` provides a SQLite cache with 60-second crypto and one-day fiat TTLs.

## Development

```bash
npm install
npm test
npm run check
npm run lint
npx tgcloud status
npx tgcloud diff
```

Deploying or migrating is intentionally not part of the test workflow. Set up a CoinGecko Demo API key through the platform's supported secret/configuration mechanism before enabling crypto prices. Never commit credentials.

The current implementation includes `/start`, `/help`, `/convert`, direct and guided conversion, dynamic fiat discovery, on-demand CoinGecko search, ambiguity-safe asset search, inline queries, favorites, bounded history, SQLite sessions, lease-based cache refresh, provider rate limiting, and the USD-pivot conversion engine. IRR and IRT remain explicitly unavailable until a licensed free-market provider is configured; no official-rate fallback is used.
