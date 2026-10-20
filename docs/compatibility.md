# Runtime compatibility check

Checked 2026-10-21 against the repository's installed `@tgcloud/cli` **0.2.0** and the local SDK reference in [docs/tgcloud-sdk.md](tgcloud-sdk.md).

- Handlers use the documented `export default async function (payload, ctx)` contract and import project modules with `.js` extensions.
- Runtime code uses only `sdk`, `sdk/db`, the platform `fetch`, and project modules. No Node server, filesystem, or runtime npm dependency is used.
- Database calls are awaited and the schema intentionally has no foreign keys, matching the platform restriction.
- The currency adapter uses Frankfurter v2 `/rates?base=USD&quotes=...` records and reciprocals them into USD prices.
- The crypto adapter uses CoinGecko `/simple/price` with CoinGecko IDs, `include_last_updated_at=true`, and a single batched request for multiple coins.
- Unknown crypto assets use CoinGecko `/search` on demand; the full `/coins/list` payload is not downloaded during every conversion.
- CoinGecko credentials are configuration-dependent. The adapter sends `x-cg-demo-api-key` only when an operator provides a key; no key is stored in source.
- A timeout is implemented with a bounded `Promise.race`; `AbortSignal` was not assumed because it is not documented by the installed SDK reference.

References: [Telegram Bot API](https://core.telegram.org/bots/api), [Frankfurter](https://frankfurter.dev/), [CoinGecko simple price](https://docs.coingecko.com/reference/simple-price), [CoinGecko coins list](https://docs.coingecko.com/reference/coins-list).

The Telegram Serverless page and npm registry page were not machine-readable in this environment; the installed SDK reference and CLI status output are the authoritative local checks. Reviewed Iran market-data options require a provider-specific key or terms review, so IRT remains unavailable rather than using a fabricated or official-rate fallback.
