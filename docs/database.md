# Database

`tgcloud/schema.js` defines users, assets, USD rates, cache leases, favorites, conversion history, rate limits, sessions, and provider health. Foreign keys are intentionally absent because tgcloud disables them; application code owns integrity. `rate-cache.js` only returns unexpired rows, records provider and fetch timestamps separately, and coordinates refreshes with an expiring SQLite lease token.
