import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHistoricalSnapshots,
  transactionFlows,
  yearlyProfit,
} from '../supabase/functions/portfolio-performance/core.js';

test('年底全數出清、隔年買回：損益留在正確年份', () => {
  const stocks = [{ key: 'TEST', market: '台股', currency: 'TWD' }];
  const transactions = [
    ['2024-12-31', 1_000, -100_000],
    ['2025-12-24', -1_000, 110_000],
    ['2026-02-02', 1_000, -50_000],
  ].map(([tx_date, shares, twd]) => ({
    stock_key: 'TEST',
    kind: shares > 0 ? 'buy' : 'sell',
    tx_date,
    shares,
    amount: twd,
    twd,
  }));
  const priceHistory = new Map([['TEST', [
    ['2024-12-31', 100],
    ['2025-12-23', 105],
    ['2025-12-24', 110],
    ['2025-12-31', 110],
    ['2026-02-02', 50],
  ].map(([date, value]) => ({ date, value }))]]);
  const fxHistory = [];
  const flatSnapshots = [];
  const snapshots = buildHistoricalSnapshots({
    stocks, transactions, priceHistory, fxHistory, flatSnapshots,
  });
  assert.deepEqual(snapshots.map(row => row.date), ['2024-12-31', '2025-12-23', '2026-02-02']);
  const flows = transactionFlows(transactions, new Map(stocks.map(s => [s.key, s])));
  const actual = yearlyProfit({ snapshots, flatSnapshots, flows, fxHistory })
    .filter(row => row.year >= 2025)
    .map(({ year, startValue, endValue, netFlow, profit }) => ({
      year, startValue, endValue, netFlow, profit,
    }));

  // 兩年加總即使一致，也要逐年驗證期初、期末和損益。
  assert.deepEqual(actual, [
    { year: 2025, startValue: 100_000, endValue: 0, netFlow: -110_000, profit: 10_000 },
    { year: 2026, startValue: 0, endValue: 50_000, netFlow: 50_000, profit: 0 },
  ]);
});

test('最後一筆是全數賣出：年度結算納入賣出，TWR 快照仍不含零值', () => {
  const stocks = [{ key: 'TEST', market: '台股', currency: 'TWD' }];
  const transactions = [
    { stock_key: 'TEST', kind: 'buy', tx_date: '2025-01-02', shares: 1, twd: -100 },
    { stock_key: 'TEST', kind: 'sell', tx_date: '2025-12-24', shares: -1, twd: 110 },
  ];
  const priceHistory = new Map([['TEST', [{ date: '2025-01-02', value: 100 }]]]);
  const flatSnapshots = [];
  const snapshots = buildHistoricalSnapshots({ stocks, transactions, priceHistory, flatSnapshots });
  const flows = transactionFlows(transactions, new Map([[stocks[0].key, stocks[0]]]));
  assert.deepEqual(snapshots.map(row => row.date), ['2025-01-02']);
  const [year] = yearlyProfit({ snapshots, flatSnapshots, flows });
  assert.deepEqual([year.endDate, year.endValue, year.profit], ['2025-12-24', 0, 10]);
});

test('仍有股票但缺報價：不把不完整快照標記為已出清', () => {
  const stocks = [
    { key: 'TEST', market: '台股', currency: 'TWD' },
    { key: 'UNPRICED', market: '台股', currency: 'TWD' },
  ];
  const transactions = [
    { stock_key: 'TEST', kind: 'buy', tx_date: '2025-01-02', shares: 1 },
    { stock_key: 'TEST', kind: 'sell', tx_date: '2025-12-24', shares: -1 },
    { stock_key: 'UNPRICED', kind: 'buy', tx_date: '2025-12-24', shares: 1 },
    { stock_key: 'UNPRICED', kind: 'sell', tx_date: '2026-01-02', shares: -1 },
  ];
  const priceHistory = new Map([['TEST', [{ date: '2025-01-02', value: 100 }]]]);
  const flatSnapshots = [];
  const snapshots = buildHistoricalSnapshots({ stocks, transactions, priceHistory, flatSnapshots });
  assert.deepEqual(snapshots.map(row => row.date), ['2025-01-02']);
  assert.deepEqual(flatSnapshots.map(row => row.date), ['2026-01-02']);
});
