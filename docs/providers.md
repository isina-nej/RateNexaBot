# Providers

Frankfurter v2 supplies daily fiat rates from USD; the adapter stores the reciprocal as each fiat's USD price. CoinGecko supplies crypto USD prices by CoinGecko ID in one batched `/simple/price` request and validates positive values plus `last_updated_at`. IRR/IRT remain inactive because no approved free-market provider is configured.
