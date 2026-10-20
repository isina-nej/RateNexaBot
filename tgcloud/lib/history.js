import { db, eq, desc, sql } from 'sdk/db';
import { conversionHistory } from '../schema.js';

export async function listHistory(telegramId, { limit = 10, offset = 0 } = {}) {
  return db.select().from(conversionHistory).where(eq(conversionHistory.telegramId, telegramId)).orderBy(desc(conversionHistory.convertedAt)).limit(Math.min(limit, 50)).offset(Math.max(offset, 0)).all();
}

export async function clearHistory(telegramId) {
  return db.delete(conversionHistory).where(eq(conversionHistory.telegramId, telegramId)).run();
}

export async function trimHistory(telegramId, keep = 50) {
  return db.run(sql`DELETE FROM conversion_history WHERE telegram_id = ${telegramId} AND id NOT IN (SELECT id FROM conversion_history WHERE telegram_id = ${telegramId} ORDER BY converted_at DESC LIMIT ${keep})`);
}
