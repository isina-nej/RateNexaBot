# Architecture

Telegram update handlers call a deterministic parser and conversion engine. The engine resolves assets, reads the shared SQLite `usd_rates` cache, batches CoinGecko IDs, and launches independent Frankfurter/CoinGecko requests with `Promise.allSettled`. All rates are normalized to USD and calculated with `Decimal`.
