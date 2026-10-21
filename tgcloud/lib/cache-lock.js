function token() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }

export async function acquireCacheLease(cacheKey, { leaseMs = 5000, now = Date.now, db, sql } = {}) {
  if (!db || !sql) throw new Error('Database lease store is unavailable');
  const leaseToken = token();
  const timestamp = now();
  const result = await db.run(sql`INSERT INTO cache_locks (cache_key, lease_token, lease_expires_at, updated_at)
    VALUES (${cacheKey}, ${leaseToken}, ${timestamp + leaseMs}, ${timestamp})
    ON CONFLICT(cache_key) DO UPDATE SET lease_token = ${leaseToken}, lease_expires_at = ${timestamp + leaseMs}, updated_at = ${timestamp}
    WHERE cache_locks.lease_expires_at <= ${timestamp}`);
  return result.rowsAffected === 1 ? { cacheKey, leaseToken, leaseExpiresAt: timestamp + leaseMs } : null;
}

export async function isCacheLeaseOwner(cacheKey, leaseToken, { now = Date.now, db, sql } = {}) {
  if (!db || !sql) throw new Error('Database lease store is unavailable');
  const row = await db.get(sql`SELECT lease_token, lease_expires_at FROM cache_locks WHERE cache_key = ${cacheKey}`);
  return Boolean(row && row.lease_token === leaseToken && row.lease_expires_at > now());
}

export async function releaseCacheLease(lease, { db, sql } = {}) {
  if (!lease) return false;
  if (!db || !sql) throw new Error('Database lease store is unavailable');
  const result = await db.run(sql`DELETE FROM cache_locks WHERE cache_key = ${lease.cacheKey} AND lease_token = ${lease.leaseToken}`);
  return result.rowsAffected === 1;
}

export function createMemoryLeaseStore({ now = Date.now } = {}) {
  const leases = new Map();
  return {
    leases,
    async acquire(cacheKey, leaseMs = 5000) {
      const current = leases.get(cacheKey);
      const timestamp = now();
      if (current && current.expiresAt > timestamp) return null;
      const value = { cacheKey, leaseToken: token(), expiresAt: timestamp + leaseMs };
      leases.set(cacheKey, value);
      return value;
    },
    async owns(lease) { const current = leases.get(lease.cacheKey); return Boolean(current && current.leaseToken === lease.leaseToken && current.expiresAt > now()); },
    async release(lease) { const current = leases.get(lease.cacheKey); if (!current || current.leaseToken !== lease.leaseToken) return false; leases.delete(lease.cacheKey); return true; },
  };
}
