import { db, eq, and, desc } from 'sdk/db';
import { favorites } from '../schema.js';

export async function addFavorite(telegramId, sourceAssetKey, targetAssetKey) {
  return db.insert(favorites).values({ telegramId, sourceAssetKey, targetAssetKey, createdAt: Math.floor(Date.now() / 1000) }).onConflictDoNothing().run();
}

export async function removeFavorite(telegramId, favoriteId) {
  return db.delete(favorites).where(and(eq(favorites.id, favoriteId), eq(favorites.telegramId, telegramId))).run();
}

export async function listFavorites(telegramId, { limit = 20, offset = 0 } = {}) {
  return db.select().from(favorites).where(eq(favorites.telegramId, telegramId)).orderBy(desc(favorites.createdAt)).limit(Math.min(limit, 50)).offset(Math.max(offset, 0)).all();
}
