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
