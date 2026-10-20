# Providers

Frankfurter v2 supplies the active fiat catalog and daily rates from USD; the adapter stores the reciprocal as each fiat's USD price. CoinGecko supplies crypto USD prices by CoinGecko ID in one batched `/simple/price` request, and `/search` is used only on demand for unknown assets. Prices are validated as positive and CoinGecko timestamps are retained. IRR/IRT remain unavailable because the reviewed free-market APIs require separate credentials or licensing; no official-rate fallback is used.

References: [Frankfurter v2](https://frankfurter.dev/), [CoinGecko Simple Price](https://docs.coingecko.com/reference/simple-price), [CoinGecko Search](https://docs.coingecko.com/reference/search-data).
