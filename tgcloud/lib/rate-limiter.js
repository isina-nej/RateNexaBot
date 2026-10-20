import { db, eq } from 'sdk/db';
import { rateLimits } from '../schema.js';

export function createDatabaseRateLimiter({ now = () => Date.now(), limits = {} } = {}) {
  return {
    async consume(key) {
      const config = limits[key] || { limit: 60, windowMs: 60_000 };
      const timestamp = now();
      const row = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
      if (!row || timestamp - row.windowStart >= config.windowMs) {
        const value = { key, windowStart: timestamp, requestCount: 1, updatedAt: timestamp };
        if (row) await db.update(rateLimits).set(value).where(eq(rateLimits.key, key)).run();
        else await db.insert(rateLimits).values(value).run();
        return { allowed: true, remaining: config.limit - 1, retryAfterMs: 0 };
      }
      if (row.requestCount >= config.limit) return { allowed: false, remaining: 0, retryAfterMs: config.windowMs - (timestamp - row.windowStart) };
      await db.update(rateLimits).set({ requestCount: row.requestCount + 1, updatedAt: timestamp }).where(eq(rateLimits.key, key)).run();
      return { allowed: true, remaining: config.limit - row.requestCount - 1, retryAfterMs: 0 };
    },
  };
}
