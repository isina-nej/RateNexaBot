import { db, eq } from 'sdk/db';
import { usdRates } from '../schema.js';

export function createDatabaseRateCache({ now = () => Date.now() } = {}) {
  return {
    async get(assetKey) {
      const row = await db.select().from(usdRates).where(eq(usdRates.assetKey, assetKey)).get();
      return row && row.expiresAt > now() ? { assetId: assetKey, usdPrice: row.usdPriceDecimal, provider: row.provider, providerUpdatedAt: row.providerUpdatedAt, fetchedAt: row.fetchedAt, expiresAt: row.expiresAt, isStale: row.status !== 'fresh' } : null;
    },
    async set(assetKey, value) {
      const existing = await db.select().from(usdRates).where(eq(usdRates.assetKey, assetKey)).get();
      const record = { assetKey, usdPriceDecimal: value.usdPrice, provider: value.provider, providerUpdatedAt: value.providerUpdatedAt ? String(value.providerUpdatedAt) : null, fetchedAt: value.fetchedAt || now(), expiresAt: value.expiresAt, status: value.isStale ? 'stale' : 'fresh' };
      if (existing) await db.update(usdRates).set(record).where(eq(usdRates.assetKey, assetKey)).run();
      else await db.insert(usdRates).values(record).run();
    },
  };
}
