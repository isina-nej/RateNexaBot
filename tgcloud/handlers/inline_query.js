import { api } from 'sdk';
import { parseConversionQuery } from '../lib/query-parser.js';
import { createAssetRegistry } from '../lib/asset-registry.js';
import { createConversionEngine } from '../lib/conversion-engine.js';
import { createDatabaseRateCache } from '../lib/rate-cache.js';

const engine = createConversionEngine({ registry: createAssetRegistry(), cache: createDatabaseRateCache() });

export default async function (query) {
  const text = String(query?.query || '').trim();
  if (!text) return api.answerInlineQuery({ inline_query_id: query.id, results: [], cache_time: 1, is_personal: true });
  try {
    const result = await engine.convert(parseConversionQuery(text));
    return api.answerInlineQuery({ inline_query_id: query.id, cache_time: 5, is_personal: true, results: [{ type: 'article', id: `${Date.now()}`, title: `${result.amount} ${result.source.symbol} → ${result.target.symbol}`, description: result.result, input_message_content: { message_text: `${result.amount} ${result.source.symbol} ≈ ${result.result} ${result.target.symbol}` } }] });
  } catch {
    return api.answerInlineQuery({ inline_query_id: query.id, results: [], cache_time: 2, is_personal: true });
  }
}
