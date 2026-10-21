import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssetChart, createAssetChartAndStats } from '../../tgcloud/lib/chart.js';

test('asset chart builds a seven-point QuickChart image URL', async () => {
  const url = await createAssetChart({ id: 'BTC', symbol: 'BTC', name: 'Bitcoin', assetType: 'CRYPTO' }, {
    fetcher: async (requested) => {
      assert.match(requested, /history\/BTC_IRR\.json$/);
      return { data: Array.from({ length: 7 }, (_, index) => ({ open: 99 + index, high: 101 + index, low: 98 + index, close: 100 + index, date_jalali: `1405/01/${index + 1}`, t: `2026-10-${index + 1}T00:00:00Z` })) };
    },
  });
  assert.match(url, /^https:\/\/quickchart\.io\/chart\?/);
  assert.match(url, /width=1200/);
  assert.match(url, /height=675/);
  assert.match(url, /version=4/);
  const config = JSON.parse(decodeURIComponent(new URL(url).searchParams.get('c')));
  assert.equal(config.data.datasets[1].data.some((point) => point === null), false);
});

test('asset chart returns no image when history is too short', async () => {
  assert.equal(await createAssetChart({ id: 'BTC', symbol: 'BTC', name: 'Bitcoin', assetType: 'CRYPTO' }, { fetcher: async () => ({ data: [{ close: 1 }] }) }), null);
});

test('asset history reports 24 hour and seven day percentage changes', async () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({
    close: 100 + index,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    t: `2026-10-${String(14 + index).padStart(2, '0')}T00:00:00Z`,
  }));
  const data = await createAssetChartAndStats({ id: 'BTC', symbol: 'BTC', name: 'Bitcoin', assetType: 'CRYPTO' }, { fetcher: async () => ({ data: rows }) });
  assert.equal(data.trend.change24h, '0.94');
  assert.equal(data.trend.change7d, '7');
});
