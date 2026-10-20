import { db, eq } from 'sdk/db';
import { userSessions } from '../schema.js';

export async function saveSession(telegramId, state, { ttlMs = 15 * 60 * 1000, now = Date.now } = {}) {
  const timestamp = now();
  const value = { telegramId, stage: state.stage, sourceAssetKey: state.sourceAssetKey || null, targetAssetKey: state.targetAssetKey || null, sessionVersion: state.sessionVersion || 1, updatedAt: timestamp, expiresAt: timestamp + ttlMs };
  return db.insert(userSessions).values(value).onConflictDoUpdate({ target: userSessions.telegramId, set: value }).run();
}

export async function loadSession(telegramId, { now = Date.now } = {}) {
  const row = await db.select().from(userSessions).where(eq(userSessions.telegramId, telegramId)).get();
  return row && row.expiresAt > now() ? row : null;
}

export async function clearSession(telegramId) {
  return db.delete(userSessions).where(eq(userSessions.telegramId, telegramId)).run();
}
