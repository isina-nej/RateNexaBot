const FIAT = [
  ['USD', 'US Dollar', 'دلار'], ['EUR', 'Euro', 'یورو'], ['GBP', 'British Pound', 'پوند'], ['JPY', 'Japanese Yen', 'ین'],
  ['CAD', 'Canadian Dollar', 'دلار کانادا'], ['AUD', 'Australian Dollar', 'دلار استرالیا'], ['CHF', 'Swiss Franc', 'فرانک'],
  ['CNY', 'Chinese Yuan', 'یوان'], ['TRY', 'Turkish Lira', 'لیر'], ['INR', 'Indian Rupee', 'روپیه'],
];
const CRYPTO = [
  ['bitcoin', 'BTC', 'Bitcoin', 'بیت کوین'], ['ethereum', 'ETH', 'Ethereum', 'اتریوم'], ['tether', 'USDT', 'Tether', 'تتر'],
  ['usd-coin', 'USDC', 'USD Coin', 'یو اس دی کوین'], ['dai', 'DAI', 'Dai', 'دای'], ['the-open-network', 'TON', 'Toncoin', 'تون'],
];

export function defaultAssets() {
  return [
    ...FIAT.map(([symbol, name, localizedName]) => ({ id: symbol, providerId: symbol, symbol, name, localizedName, assetType: 'FIAT', isActive: true })),
    ...CRYPTO.map(([id, symbol, name, localizedName]) => ({ id, providerId: id, symbol, name, localizedName, assetType: symbol === 'USDT' || symbol === 'USDC' || symbol === 'DAI' ? 'STABLECOIN' : 'CRYPTO', isActive: true })),
    { id: 'IRR', providerId: 'IRR', symbol: 'IRR', name: 'Iranian Rial', localizedName: 'ریال', assetType: 'FIAT', isActive: false },
    { id: 'IRT', providerId: 'IRT', symbol: 'IRT', name: 'Iranian Toman', localizedName: 'تومان', assetType: 'FIAT', isActive: false },
  ];
}

export function createAssetRegistry(extra = []) {
  const assets = [...defaultAssets(), ...extra];
  const byKey = new Map();
  for (const asset of assets) for (const value of [asset.id, asset.providerId, asset.symbol, asset.name, asset.localizedName]) if (value) byKey.set(String(value).toLowerCase(), asset);
  return {
    assets,
    resolve(value) { return byKey.get(String(value).trim().toLowerCase()) || null; },
    search(query, limit = 20) {
      const q = String(query).toLowerCase().trim();
      return assets.filter((a) => [a.id, a.symbol, a.name, a.localizedName].some((v) => String(v || '').toLowerCase().includes(q))).slice(0, limit);
    },
  };
}
