export function normalizeFiatCatalog(payload) {
  const entries = Array.isArray(payload)
    ? payload.map((row) => [row.iso_code || row.code || row.symbol || row.id, row.name || row.currency || row.code || row.iso_code])
    : Object.entries(payload || {});
  return entries.filter(([code, name]) => code && name).map(([code, name]) => ({
    id: String(code).toUpperCase(), providerId: String(code).toUpperCase(), symbol: String(code).toUpperCase(), name: String(name), localizedName: null,
    aliases: [], assetType: 'FIAT', isActive: true, isSupported: true,
  }));
}

export function normalizeCryptoSearchResults(coins) {
  return (coins || []).filter((coin) => coin?.id && coin?.symbol && coin?.name).map((coin) => {
    const platforms = coin.platforms || {};
    const [network, contractAddress] = Object.entries(platforms).find(([, address]) => address) || [null, null];
    return {
      id: String(coin.id), providerId: String(coin.id), symbol: String(coin.symbol).toUpperCase(), name: String(coin.name), localizedName: null,
      aliases: [], assetType: 'CRYPTO', network, contractAddress, isActive: true, isSupported: true, metadata: { marketCapRank: coin.market_cap_rank ?? null },
    };
  });
}
