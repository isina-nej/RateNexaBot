const FIAT = [
  ['USD', 'US Dollar', 'دلار', ['usd', 'dollar', 'dollars', 'dolar', 'dollar usd', 'us dollar', '$', 'دلار آمریکا', 'دلار امریکا']], ['EUR', 'Euro', 'یورو', ['eur', 'euro', 'euros', 'yuro', '€']], ['GBP', 'British Pound', 'پوند', ['gbp', 'pound', 'pounds', 'sterling']],
  ['JPY', 'Japanese Yen', 'ین', ['jpy', 'yen', 'ین ژاپن']], ['CAD', 'Canadian Dollar', 'دلار کانادا', ['cad', 'canadian dollar']], ['AUD', 'Australian Dollar', 'دلار استرالیا', ['aud', 'australian dollar']],
  ['CHF', 'Swiss Franc', 'فرانک', ['chf', 'swiss franc']], ['CNY', 'Chinese Yuan', 'یوان', ['cny', 'yuan', 'renminbi']], ['TRY', 'Turkish Lira', 'لیر', ['try', 'lira']],
  ['INR', 'Indian Rupee', 'روپیه', ['inr', 'rupee']], ['AED', 'UAE Dirham', 'درهم', ['aed', 'dirham', 'درهم امارات']], ['SAR', 'Saudi Riyal', 'ریال سعودی', ['sar']],
  ['IQD', 'Iraqi Dinar', 'دینار عراق', ['iqd', 'iraqi dinar', 'دینار عراقی', 'دینار']],
];
const CRYPTO = [
  ['bitcoin', 'BTC', 'Bitcoin', 'بیت کوین', ['btc', 'bitcoin', 'bit coin', 'bitkoin', 'بیتکوین', 'بیت‌کوین', '₿']], ['ethereum', 'ETH', 'Ethereum', 'اتریوم', ['eth', 'ethereum']],
  ['tether', 'USDT', 'Tether', 'تتر', ['usdt', 'tether', 'teter']], ['usd-coin', 'USDC', 'USD Coin', 'یو اس دی کوین', ['usdc']],
  ['dai', 'DAI', 'Dai', 'دای', ['dai']], ['the-open-network', 'TON', 'Toncoin', 'تون', ['ton', 'toncoin']],
];

function asset({ id, providerId = id, symbol, name, localizedName = null, assetType, aliases = [], network = null, contractAddress = null, isActive = true, isSupported = true, metadata = null }) {
  return { id, providerId, symbol, name, localizedName, assetType, aliases, network, contractAddress, isActive, isSupported, metadata };
}

export function defaultAssets() {
  return [
    ...FIAT.map(([symbol, name, localizedName, aliases]) => asset({ id: symbol, symbol, name, localizedName, aliases, assetType: 'FIAT' })),
    ...CRYPTO.map(([id, symbol, name, localizedName, aliases]) => asset({ id, providerId: id, symbol, name, localizedName, aliases, assetType: ['USDT', 'USDC', 'DAI'].includes(symbol) ? 'STABLECOIN' : 'CRYPTO' })),
    asset({ id: 'IRR', symbol: 'IRR', name: 'Iranian Rial', localizedName: 'ریال', aliases: ['rial', 'iranian rial', 'ریال ایران', 'ریال رسمی'], assetType: 'FIAT' }),
    asset({ id: 'IRT', symbol: 'IRT', name: 'Iranian Toman', localizedName: 'تومان', aliases: ['toman', 'تومن', 'تومان ایران', 'تومان بازار آزاد'], assetType: 'FIAT' }),
  ];
}

export function normalizeAssetText(value) {
  return String(value ?? '').normalize('NFKC').replace(/[يى]/g, 'ی').replace(/[ك]/g, 'ک').replace(/[ۀة]/g, 'ه').replace(/[\u200b\u200c\u200d\ufeff]/g, '').replace(/[\u064B-\u065F\u0670]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}
function key(value) { return normalizeAssetText(value); }

export function createAssetRegistry(initial = []) {
  const assets = [];
  const byKey = new Map();
  const add = (value) => {
    if (!value?.id || !value?.symbol || !value?.name) return null;
    const normalized = { aliases: [], isActive: true, isSupported: true, ...value, aliases: [...new Set(value.aliases || [])] };
    const existingIndex = assets.findIndex((item) => item.id === normalized.id || item.providerId === normalized.providerId);
    if (existingIndex >= 0) {
      const old = assets[existingIndex];
      normalized.localizedName ||= old.localizedName;
      if (old.assetType === 'STABLECOIN' && normalized.assetType === 'CRYPTO') normalized.assetType = old.assetType;
      normalized.aliases = [...new Set([...(old.aliases || []), ...normalized.aliases])];
      assets[existingIndex] = normalized;
      for (const bucket of byKey.values()) {
        const index = bucket.findIndex((item) => item.id === old.id);
        if (index >= 0) bucket.splice(index, 1);
      }
    } else assets.push(normalized);
    for (const candidate of [normalized.id, normalized.providerId, normalized.symbol, normalized.name, normalized.localizedName, ...normalized.aliases]) {
      if (!candidate) continue;
      const bucket = byKey.get(key(candidate)) || [];
      if (!bucket.some((item) => item.id === normalized.id)) bucket.push(normalized);
      byKey.set(key(candidate), bucket);
    }
    return normalized;
  };
  const registry = {
    assets,
    add,
    addMany(values) { for (const value of values || []) add(value); return registry; },
    resolve(value) {
      const matches = byKey.get(key(value)) || [];
      return matches.length === 1 ? matches[0] : null;
    },
    matches(value) { return [...(byKey.get(key(value)) || [])]; },
    search(query, limit = 20, offset = 0) {
      const q = key(query);
      const ranked = assets.map((item) => {
        const fields = [item.id, item.providerId, item.symbol, item.name, item.localizedName, ...(item.aliases || [])].map(key);
        const exact = fields.some((field) => field === q);
        const exactSymbol = key(item.symbol) === q;
        const prefix = fields.some((field) => field.startsWith(q));
        const contains = fields.some((field) => field.includes(q));
        return { item, score: exact ? 0 : exactSymbol ? 1 : prefix ? 2 : contains ? 3 : 4 };
      }).filter(({ score }) => score < 4 || !q).sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name));
      return ranked.slice(offset, offset + limit).map(({ item }) => item);
    },
  };
  registry.addMany(defaultAssets());
  registry.addMany(initial);
  return registry;
}
