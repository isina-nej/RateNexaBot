import { db, eq } from 'sdk/db';
import { assets as assetTable } from '../schema.js';
import { fetchFiatCurrencies } from './providers/frankfurter.js';
import { searchCryptoAssets } from './providers/coingecko.js';

export { normalizeFiatCatalog, normalizeCryptoSearchResults } from './asset-catalog-core.js';
import { normalizeFiatCatalog, normalizeCryptoSearchResults } from './asset-catalog-core.js';

function toDbRecord(value, now) {
  return { providerId: value.providerId || value.id, symbol: value.symbol, name: value.name, localizedName: value.localizedName || null, assetType: value.assetType, network: value.network || null, contractAddress: value.contractAddress || null, isSupported: value.isSupported === false ? 0 : 1, isActive: value.isActive === false ? 0 : 1, metadataJson: JSON.stringify({ aliases: value.aliases || [], ...(value.metadata || {}) }), updatedAt: now };
}

export async function upsertAssetCatalog(records, { now = Date.now } = {}) {
  const timestamp = now();
  for (const record of records || []) {
    const value = toDbRecord(record, timestamp);
    const existing = await db.select().from(assetTable).where(eq(assetTable.providerId, value.providerId)).get();
    if (existing) await db.update(assetTable).set(value).where(eq(assetTable.providerId, value.providerId)).run();
    else await db.insert(assetTable).values(value).run();
  }
  return records || [];
}

export async function loadAssetCatalog() {
  const rows = await db.select().from(assetTable).all();
  return rows.map((row) => {
    let metadata = {};
    try { metadata = row.metadataJson ? JSON.parse(row.metadataJson) : {}; } catch { metadata = {}; }
    return { id: row.providerId, providerId: row.providerId, symbol: row.symbol, name: row.name, localizedName: row.localizedName, assetType: row.assetType, network: row.network, contractAddress: row.contractAddress, isActive: Boolean(row.isActive), isSupported: Boolean(row.isSupported), aliases: metadata.aliases || [], metadata };
  });
}

export async function syncFiatCatalog({ fetcher = fetchFiatCurrencies, now = Date.now } = {}) {
  const records = normalizeFiatCatalog(await fetcher());
  await upsertAssetCatalog(records, { now });
  return records;
}

export async function discoverCryptoCatalog(query, { apiKey = '', searcher = searchCryptoAssets, now = Date.now } = {}) {
  const records = normalizeCryptoSearchResults(await searcher(query, { apiKey }));
  await upsertAssetCatalog(records, { now });
  return records;
}
