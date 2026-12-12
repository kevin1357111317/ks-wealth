// 淨資產趨勢的「每年」直方圖（屋主 2026-12-06）：每年股票損益 = 年底市值 − 年初市值 − 當年淨投入。
import assert from 'node:assert/strict';
import test from 'node:test';
import { yearlyProfit } from '../supabase/functions/portfolio-performance/core.js';

const snap = (date, twTwd, usTwd = 0) => ({ date, twTwd, usTwd, usUsd: 0, flow: {} });

test('兩年：第一年從零開始，第二年算到最後一張快照', () => {
  const snapshots = [
    snap('2024-06-03', 100_000),
    snap('2024-12-31', 130_000),
    snap('2025-06-02', 260_000),
    snap('2025-09-30', 300_000),
  ];
  // flows：正數是投入（買進），負數是拿出來（賣出、股息）
  const flows = {
    '2024-06-03': { twTwd: 100_000 },
    '2025-06-02': { twTwd: 120_000 },
    '2025-08-01': { twTwd: -10_000 },
  };
  const [y2024, y2025] = yearlyProfit({ snapshots, flows });
  assert.equal(y2024.year, 2024);
  assert.equal(y2024.startValue, 0);
  assert.equal(y2024.endValue, 130_000);
  assert.equal(y2024.netFlow, 100_000);
  assert.equal(y2024.profit, 30_000);
  assert.equal(y2025.year, 2025);
  assert.equal(y2025.endDate, '2025-09-30');
  assert.equal(y2025.startValue, 130_000);
  assert.equal(y2025.endValue, 300_000);
  assert.equal(y2025.netFlow, 110_000);
  assert.equal(y2025.profit, 60_000);
});

test('美股市值與美股金流都用台幣欄位，匯差算在損益裡', () => {
  const snapshots = [snap('2025-12-31', 0, 310_000), snap('2026-03-31', 0, 330_000)];
  // 年初 1 萬美金 × 31 = 31 萬；美股沒漲，匯率漲到 33 → 33 萬，賺的 2 萬就是匯差
  const [, y2026] = yearlyProfit({ snapshots, flows: { '2025-12-31': { usTwd: 310_000 } } });
  assert.equal(y2026.profit, 20_000);
});

test('Modified Dietz：年中投入的錢只算一半的本金', () => {
  const snapshots = [snap('2024-12-31', 100_000), snap('2025-12-31', 330_000)];
  const flows = { '2025-07-02': { twTwd: 200_000 } };
  const y2025 = yearlyProfit({ snapshots, flows }).find(row => row.year === 2025);
  assert.equal(y2025.profit, 30_000);
  // 7/2 到 12/31 剩 182 天 / 365 天
  const expected = 30_000 / (100_000 + 200_000 * 182 / 365);
  assert.ok(Math.abs(y2025.returnRate - expected) < 1e-12);
});

test('年中全部出清：年底市值是 0，不沿用出清前那天的市值', () => {
  const snapshots = [snap('2022-12-30', 500_000), snap('2023-06-30', 520_000), snap('2024-03-01', 50_000)];
  const flows = { '2023-07-03': { twTwd: -540_000 }, '2024-03-01': { twTwd: 50_000 } };
  const rows = yearlyProfit({ snapshots, flows });
  const y2023 = rows.find(row => row.year === 2023);
  assert.equal(y2023.endValue, 0);
  assert.equal(y2023.profit, 40_000);
  assert.equal(rows.find(row => row.year === 2024).startValue, 0);
});

test('最後一張快照之後的金流先不算（市值還沒反映）', () => {
  const snapshots = [snap('2026-12-04', 1_000_000)];
  const flows = { '2026-12-04': { twTwd: 1_000_000 }, '2026-12-05': { twTwd: 50_000 } };
  const [row] = yearlyProfit({ snapshots, flows });
  assert.equal(row.netFlow, 1_000_000);
  assert.equal(row.profit, 0);
});

test('沒有快照就回空陣列', () => {
  assert.deepEqual(yearlyProfit({ snapshots: [], flows: { '2026-01-02': { twTwd: 1 } } }), []);
});

test('匯差拆出來：美股台幣損益 − 美金損益 × 期末匯率', () => {
  const usSnap = (date, usUsd, rate) => ({ date, twTwd: 0, usTwd: usUsd * rate, usUsd, flow: {} });
  // 年初 1 萬美金 @31，年底 1.1 萬美金 @33：股價賺 1,000 美金 × 33，匯差是年初那 1 萬美金 × (33 − 31)
  const [, y2026] = yearlyProfit({
    snapshots: [usSnap('2025-12-31', 10_000, 31), usSnap('2026-03-31', 11_000, 33)],
    flows: {},
    fxHistory: [{ date: '2025-12-31', rate: 31 }, { date: '2026-03-31', rate: 33 }],
  });
  assert.equal(y2026.profit, 53_000);
  assert.equal(y2026.currencyProfit, 20_000);
  assert.equal(y2026.priceProfit, 33_000);
});

test('年中買進的美股：匯差只算買進那天到期末的匯率變動', () => {
  const rows = yearlyProfit({
    snapshots: [
      { date: '2026-02-02', twTwd: 0, usTwd: 32_000, usUsd: 1_000, flow: {} },
      { date: '2026-06-30', twTwd: 0, usTwd: 36_300, usUsd: 1_100, flow: {} },
    ],
    // 2/2 用 32 換成台幣買 1,000 美金的股票
    flows: { '2026-02-02': { usTwd: 32_000, usUsd: 1_000 } },
    fxHistory: [{ date: '2026-02-02', rate: 32 }, { date: '2026-06-30', rate: 33 }],
  });
  const [row] = rows;
  assert.equal(row.profit, 4_300);
  assert.equal(row.currencyProfit, 1_000);
  assert.equal(row.priceProfit, 3_300);
});

test('只有台股的年份：匯差是 0，股價損益就是全部', () => {
  const [row] = yearlyProfit({ snapshots: [snap('2023-12-29', 100_000), snap('2024-12-31', 120_000)], flows: {} })
    .filter(item => item.year === 2024);
  assert.equal(row.currencyProfit, 0);
  assert.equal(row.priceProfit, 20_000);
});

test('每年拆出台股／美股原幣損益與期末市值，給前端換成摘要卡口徑（V5.0.0）', () => {
  const snapshots = [
    { date: '2025-12-31', twTwd: 100_000, usTwd: 310_000, usUsd: 10_000, flow: {} },
    { date: '2026-06-30', twTwd: 120_000, usTwd: 363_000, usUsd: 11_000, flow: {} },
  ];
  const flows = { '2026-03-02': { twTwd: 5_000, usTwd: 0, usUsd: 0 } };
  const y2026 = yearlyProfit({ snapshots, flows, fxHistory: [{ date: '2026-06-30', rate: 33 }] }).find(row => row.year === 2026);
  assert.equal(y2026.usProfitUsd, 1_000);
  assert.equal(y2026.usProfitTwd, 53_000);
  assert.equal(y2026.profit - y2026.usProfitTwd, 15_000, '台股損益 = 120k − 100k − 5k');
  assert.equal(y2026.endTwTwd, 120_000);
  assert.equal(y2026.endUsUsd, 11_000);
  // 分市場的 Modified Dietz 分母（V5.1.0）：台股 3/2 投入 5,000，到 6/30 還剩 120/181
  assert.ok(Math.abs(y2026.twCapital - (100_000 + 5_000 * 120 / 181)) < 1e-6);
  assert.equal(y2026.usCapitalUsd, 10_000);
});

test('累計損益趨勢：每天 = 市值 − 累計淨投入，台股台幣、美股美金分開；年底那點 = 每年損益加總', async () => {
  const { profitTrend } = await import('../supabase/functions/portfolio-performance/core.js');
  const snapshots = [
    { date: '2024-06-03', twTwd: 100_000, usTwd: 3_200, usUsd: 100, flow: {} },
    { date: '2024-12-31', twTwd: 130_000, usTwd: 3_300, usUsd: 110, flow: {} },
    { date: '2025-09-30', twTwd: 300_000, usTwd: 6_000, usUsd: 200, flow: {} },
  ];
  const flows = {
    '2024-06-03': { twTwd: 100_000, usTwd: 3_000, usUsd: 100 },
    '2025-06-02': { twTwd: 120_000, usTwd: 2_900, usUsd: 95 },
    '2025-08-01': { twTwd: -10_000 },
  };
  const rows = profitTrend({ snapshots, flows });
  assert.deepEqual(rows, [
    { date: '2024-06-03', twProfit: 0, usProfitUsd: 0 },
    { date: '2024-12-31', twProfit: 30_000, usProfitUsd: 10 },
    { date: '2025-09-30', twProfit: 90_000, usProfitUsd: 5 },
  ]);
  const yearly = yearlyProfit({ snapshots, flows });
  const usByYear = yearly.reduce((sum, row) => sum + row.usProfitUsd, 0);
  const twByYear = yearly.reduce((sum, row) => sum + row.profit - row.usProfitTwd, 0);
  assert.equal(usByYear, rows.at(-1).usProfitUsd);
  assert.equal(twByYear, rows.at(-1).twProfit);
});

test('累計損益趨勢抽樣：最近 400 天逐日保留，更早的均勻抽成上限點數、保留第一天', async () => {
  const { profitTrend } = await import('../supabase/functions/portfolio-performance/core.js');
  const snapshots = Array.from({ length: 1000 }, (_, index) => ({
    date: new Date(Date.UTC(2020, 0, 1) + index * 86_400_000).toISOString().slice(0, 10), twTwd: index, usUsd: 0,
  }));
  const rows = profitTrend({ snapshots, flows: {} }, 50, 400);
  const cutoff = new Date(Date.parse(`${snapshots.at(-1).date}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
  assert.equal(cutoff, '2021-08-22'); // 最後一天 2022-09-26 往前 400 天
  const recent = snapshots.filter(row => row.date >= cutoff);
  assert.equal(rows.length, 50 + recent.length);
  assert.equal(rows[0].date, snapshots[0].date);
  assert.deepEqual(rows.slice(-recent.length).map(row => row.date), recent.map(row => row.date));
  assert.equal(rows.at(-1).date, snapshots.at(-1).date);
});
