import { db, eq, sql } from 'sdk/db';
import { usdRates } from '../schema.js';
import { acquireCacheLease, isCacheLeaseOwner, releaseCacheLease } from './cache-lock.js';

export function createDatabaseRateCache({ now = () => Date.now(), leaseMs = 5000 } = {}) {
  return {
    async get(assetKey, { allowStale = false } = {}) {
      const row = await db.select().from(usdRates).where(eq(usdRates.assetKey, assetKey)).get();
      if (!row) return null;
      const fresh = row.expiresAt > now() && row.status === 'fresh';
      if (!fresh && !allowStale) return null;
      return { assetId: assetKey, usdPrice: row.usdPriceDecimal, provider: row.provider, providerUpdatedAt: row.providerUpdatedAt, fetchedAt: row.fetchedAt, expiresAt: row.expiresAt, isStale: !fresh, status: fresh ? 'FRESH' : 'STALE', refreshToken: row.refreshToken || null };
    },
    async set(assetKey, value, leaseToken = null, leaseKey = assetKey) {
      if (leaseToken && !(await isCacheLeaseOwner(leaseKey, leaseToken, { now, db, sql }))) return false;
      const existing = await db.select().from(usdRates).where(eq(usdRates.assetKey, assetKey)).get();
      const record = { assetKey, usdPriceDecimal: value.usdPrice, provider: value.provider, providerUpdatedAt: value.providerUpdatedAt ? String(value.providerUpdatedAt) : null, fetchedAt: value.fetchedAt || now(), expiresAt: value.expiresAt, status: value.isStale ? 'stale' : 'fresh', refreshToken: leaseToken };
      if (existing) await db.update(usdRates).set(record).where(eq(usdRates.assetKey, assetKey)).run();
      else await db.insert(usdRates).values(record).run();
      return true;
    },
    acquireLease(cacheKey) { return acquireCacheLease(cacheKey, { leaseMs, now, db, sql }); },
    isLeaseOwner(cacheKey, leaseToken) { return isCacheLeaseOwner(cacheKey, leaseToken, { now, db, sql }); },
    releaseLease(lease) { return releaseCacheLease(lease, { now, db, sql }); },
  };
}
