import { Decimal } from './decimal.js';

const HISTORY_BASE = 'https://raw.githubusercontent.com/iran-market/iran-market.github.io/main/data/history/';

function historySymbol(asset) {
  if (asset.id === 'IRT' || asset.id === 'IRR' || asset.symbol === 'USD') return 'USD_IRR_FREE';
  if (asset.assetType === 'CRYPTO' || asset.assetType === 'STABLECOIN') return `${asset.symbol}_IRR`;
  return `${asset.symbol}_IRR_FREE`;
}

function chartUrl(rows, title) {
  const candles = rows.map((row) => ({ x: row.t, o: Number(row.open), h: Number(row.high), l: Number(row.low), c: Number(row.close) }));
  const movingAverage = rows.map((row, index) => index < 2 ? null : { x: row.t, y: rows.slice(index - 2, index + 1).reduce((sum, item) => sum + Number(item.close), 0) / 3 }).filter(Boolean);
  const config = { type: 'candlestick', data: { datasets: [{ label: 'OHLC', data: candles, color: { up: '#16a34a', down: '#dc2626', unchanged: '#6b7280' } }, { type: 'line', label: 'MA3', data: movingAverage, borderColor: '#2563eb', borderWidth: 3, pointRadius: 0, spanGaps: false, yAxisID: 'price' }] }, options: { plugins: { legend: { display: true, labels: { color: '#111827' } }, title: { display: true, text: `${title} · ۷ روز · کندل + MA3`, color: '#111827', font: { size: 24, weight: 'bold' } } }, scales: { x: { type: 'time', ticks: { color: '#374151' }, grid: { display: false } }, price: { position: 'left', ticks: { color: '#374151' }, grid: { color: '#e5e7eb' } } } } };
  return `https://quickchart.io/chart?width=1200&height=675&devicePixelRatio=2&format=png&version=4&c=${encodeURIComponent(JSON.stringify(config))}`;
}

function normalizeRows(payload) {
  return (Array.isArray(payload?.data) ? payload.data : [])
    .filter((row) => Number.isFinite(Number(row.close)))
    .sort((left, right) => Date.parse(left.t || '') - Date.parse(right.t || ''));
}

function baselineRow(rows, days) {
  if (rows.length < 2) return null;
  const latest = rows[rows.length - 1];
  const latestTime = Date.parse(latest.t || '');
  if (Number.isFinite(latestTime)) {
    const target = latestTime - days * 86_400_000;
    const candidates = rows.filter((row) => {
      const time = Date.parse(row.t || '');
      return Number.isFinite(time) && time <= target;
    });
    if (candidates.length) return candidates[candidates.length - 1];
  }
  return rows[Math.max(0, rows.length - (days === 1 ? 2 : 8))];
}

function percentChange(latest, baseline) {
  if (!baseline || !Decimal.from(baseline.close).isPositive()) return null;
  return Decimal.from(latest.close).sub(baseline.close).div(baseline.close, 8).mul(100).round(2).toString();
}

export async function createAssetChartAndStats(asset, { fetcher } = {}) {
  if (!fetcher || !asset) return null;
  const symbol = historySymbol(asset);
  const payload = await fetcher(`${HISTORY_BASE}${symbol}.json`);
  const allRows = normalizeRows(payload);
  const latest = allRows[allRows.length - 1];
  const trend = latest ? { change24h: percentChange(latest, baselineRow(allRows, 1)), change7d: percentChange(latest, baselineRow(allRows, 7)) } : null;
  const rows = allRows.slice(-7);
  const photo = rows.length < 2 ? null : chartUrl(rows, asset.id === 'IRT' || asset.id === 'IRR' ? 'دلار آزاد به تومان' : `${asset.symbol} (${asset.name})`);
  return { photo, trend };
}

export async function createAssetChart(asset, options = {}) {
  const data = await createAssetChartAndStats(asset, options);
  return data?.photo || null;
}
