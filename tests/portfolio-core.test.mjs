import assert from 'node:assert/strict';
import test from 'node:test';
import { calculatePortfolio, calculateStockMetrics, currentShares, decodePortfolioBootstrap, sortPortfolioPositions, xirr } from '../portfolio-core.js';

const payload = {
  s: [['VOO', 'VOO', '美股', 'USD', 'NYSEARCA:VOO', 700]],
  q: [['NYSEARCA:VOO', 710, 'USD', 'test', '2026-09-03', 1]],
  d: { banks: ['國泰'], kinds: ['trade', 'dividend'], notes: ['股票', '股息'] },
  t: [[1, 0, '2025-01-01', -100, 1, 0, 0, 0, -3200], [2, 0, '2025-06-01', 2, 0, 0, 1, 1, 64]],
};

test('bootstrap rows decode without losing transaction fields', () => {
  const [stock] = decodePortfolioBootstrap(payload);
  assert.equal(stock.transactions.length, 2);
  assert.equal(stock.transactions[1].kind, 'dividend');
  assert.equal(stock.quote.price, 710);
});

test('net invested includes sales and dividends by reversing all cashflows', () => {
  const [stock] = decodePortfolioBootstrap(payload);
  const metrics = calculateStockMetrics(stock, 32, '2026-01-01');
  assert.equal(currentShares(stock), 1);
  assert.equal(metrics.netInvestedTwd, 3136);
  assert.equal(metrics.currentValueTwd, 22720);
  assert.equal(metrics.profitTwd, 19584);
});

test('portfolio groups markets without adding positions twice', () => {
  const [us] = decodePortfolioBootstrap(payload);
  const tw = { ...us, key: '2330', market: '台股', currency: 'TWD', quote: { price: 100 }, transactions: [{ date: '2025-01-01', amount: -50, shares: 1, twd: -50, kind: 'trade' }] };
  const result = calculatePortfolio([us, tw], 32, '2026-01-01');
  assert.equal(result.all.currentValueTwd, result.tw.currentValueTwd + result.us.currentValueTwd);
  assert.equal(result.all.transactions, 3);
});

test('xirr returns the annualized root for a simple one-year investment', () => {
  const result = xirr([{ date: '2025-01-01', amount: -100 }, { date: '2026-01-01', amount: 110 }]);
  assert.ok(Math.abs(result - 0.1) < 1e-6);
});

// 先進先出的重點：賣掉的那幾股要用「當初買它們」的成本算損益，不是整體平均。
// 分批在不同價位買進時兩者差很多，而且只有 FIFO 拆得出真正的已實現。
const lots = (transactions, quotePrice) => ({
  key: 'T', display: 'T', market: '台股', currency: 'TWD', symbol: 'TPE:1',
  manualPrice: null, quote: { price: quotePrice }, transactions,
});

test('已實現用先進先出配對，不是加權平均', () => {
  // 100 股 @100、100 股 @200，賣掉 100 股 @250。
  // FIFO 賣掉的是第一批（成本 10,000）→ 已實現 15,000，手上剩第二批（成本 20,000）。
  // 加權平均會算成已實現 10,000 / 未實現 10,000，那是錯的配對。
  const stock = lots([
    { id: 1, date: '2025-01-01', amount: -10000, shares: 100, twd: -10000, kind: 'trade' },
    { id: 2, date: '2025-02-01', amount: -20000, shares: 100, twd: -20000, kind: 'trade' },
    { id: 3, date: '2025-03-01', amount: 25000, shares: -100, twd: 25000, kind: 'trade' },
  ], 250);
  const metrics = calculateStockMetrics(stock, 1, '2026-01-01');
  assert.equal(metrics.realizedTwd, 15000);
  assert.equal(metrics.remainingCostTwd, 20000);
  assert.equal(metrics.unrealizedTwd, 5000);   // 100 股 × 250 − 20,000
});

test('已實現加未實現等於累計損益', () => {
  const stock = lots([
    { id: 1, date: '2025-01-01', amount: -10000, shares: 100, twd: -10000, kind: 'trade' },
    { id: 2, date: '2025-02-01', amount: -20000, shares: 100, twd: -20000, kind: 'trade' },
    { id: 3, date: '2025-03-01', amount: 25000, shares: -100, twd: 25000, kind: 'trade' },
    { id: 4, date: '2025-04-01', amount: 500, shares: 0, twd: 500, kind: 'dividend' },
  ], 250);
  const metrics = calculateStockMetrics(stock, 1, '2026-01-01');
  assert.equal(metrics.realizedTwd + metrics.unrealizedTwd, metrics.profitTwd);
  assert.equal(metrics.realizedTwd, 15500, '股息整筆算已實現');
});

test('全部出清後未實現歸零', () => {
  const stock = lots([
    { id: 1, date: '2025-01-01', amount: -10000, shares: 100, twd: -10000, kind: 'trade' },
    { id: 2, date: '2025-03-01', amount: 12000, shares: -100, twd: 12000, kind: 'trade' },
  ], 250);
  const metrics = calculateStockMetrics(stock, 1, '2026-01-01');
  assert.equal(metrics.unrealizedTwd, 0);
  assert.equal(metrics.realizedTwd, 2000);
  assert.equal(metrics.realizedTwd, metrics.profitTwd);
});

test('投資期間從首筆交易起算', () => {
  const stock = lots([
    { id: 2, date: '2025-03-01', amount: -100, shares: 1, twd: -100, kind: 'trade' },
    { id: 1, date: '2024-03-01', amount: -100, shares: 1, twd: -100, kind: 'trade' },
  ], 250);
  const metrics = calculateStockMetrics(stock, 1, '2026-03-01');
  assert.equal(metrics.firstTradeDate, '2024-03-01', '不管交易順序，取最早那筆');
  assert.ok(Math.abs(metrics.holdingYears - 2) < 0.01);
});

test('出清後投資期間算到最後一次賣出，不會一直跟著今天長', () => {
  // 金益鼎：2023-08-04 買、2023-08-09 賣，總共只持有 5 天。
  // 舊版一律算到今天，2026 年打開會顯示 3.12 年，看起來像抱了三年才賠。
  const closed = lots([
    { id: 1, date: '2023-08-04', amount: -53075, shares: 1000, twd: -53075, kind: 'trade' },
    { id: 2, date: '2023-08-09', amount: 48784, shares: -1000, twd: 48784, kind: 'trade' },
  ], 0);
  const metrics = calculateStockMetrics(closed, 1, '2026-09-16');
  assert.equal(metrics.shares, 0);
  assert.equal(metrics.lastTradeDate, '2023-08-09');
  assert.ok(Math.abs(metrics.holdingYears - 5 / 365) < 1e-9,
    `出清部位要算 5 天，實際 ${metrics.holdingYears * 365} 天`);

  // 還握著的部位仍然算到今天 —— 錢還在裡面。
  const open = lots([
    { id: 1, date: '2024-09-16', amount: -10000, shares: 100, twd: -10000, kind: 'trade' },
  ], 150);
  const holding = calculateStockMetrics(open, 1, '2026-09-16');
  assert.ok(holding.shares > 0);
  assert.ok(Math.abs(holding.holdingYears - 730 / 365) < 1e-9);
});

test('賣光之後才入帳的股息不算進投資期間', () => {
  // 期間看的是「錢投在裡面多久」，最後一筆賣出就結束了；
  // 之後才到帳的股息只是尾款，不該把期間往後拉。XIRR 仍然吃它的日期。
  const stock = lots([
    { id: 1, date: '2025-01-01', amount: -10000, shares: 100, twd: -10000, kind: 'trade' },
    { id: 2, date: '2025-07-01', amount: 11000, shares: -100, twd: 11000, kind: 'trade' },
    { id: 3, date: '2025-09-01', amount: 300, shares: 0, twd: 300, kind: 'dividend' },
  ], 0);
  const metrics = calculateStockMetrics(stock, 1, '2026-09-16');
  assert.equal(metrics.lastTradeDate, '2025-07-01');
  assert.ok(Math.abs(metrics.holdingYears - 181 / 365) < 1e-9);
});

test('彙總的已實現與未實現逐檔相加', () => {
  const a = lots([{ id: 1, date: '2025-01-01', amount: -10000, shares: 100, twd: -10000, kind: 'trade' }], 150);
  const b = { ...lots([{ id: 2, date: '2025-01-01', amount: -5000, shares: 50, twd: -5000, kind: 'trade' }], 80), key: 'B', market: '美股', currency: 'USD' };
  const result = calculatePortfolio([a, b], 1, '2026-01-01');
  assert.equal(result.all.realizedTwd, result.tw.realizedTwd + result.us.realizedTwd);
  assert.equal(result.all.unrealizedTwd, result.tw.unrealizedTwd + result.us.unrealizedTwd);
  assert.ok(Math.abs(result.all.realizedTwd + result.all.unrealizedTwd - result.all.profitTwd) < 1e-9);
});


test('美股把股票本身損益與匯率影響拆開且仍能對帳', () => {
  const stock = {
    key: 'US', display: 'US', market: '美股', currency: 'USD', symbol: 'NASDAQ:US',
    manualPrice: null, quote: { price: 105 }, transactions: [
      { id: 1, date: '2025-01-01', amount: -100, shares: 1, twd: -3200, kind: 'trade' },
      { id: 2, date: '2026-01-01', amount: 105, shares: -1, twd: 3150, kind: 'trade' },
    ],
  };
  const metrics = calculateStockMetrics(stock, 30, '2026-01-01');
  assert.equal(metrics.profitNative, 5);
  assert.equal(metrics.realizedNative, 5);
  assert.equal(metrics.unrealizedNative, 0);
  assert.ok(Math.abs(metrics.nativeReturnRate - 0.05) < 1e-9);
  assert.equal(metrics.stockProfitTwd, 150);
  assert.equal(metrics.profitTwd, -50);
  assert.equal(metrics.fxImpactTwd, -200);
  assert.equal(metrics.stockProfitTwd + metrics.fxImpactTwd, metrics.profitTwd);
  assert.ok(Math.abs(metrics.nativeXirr - 0.05) < 1e-6);
});

test('美股明細的已實現／未實現／股息用今日匯率換成台幣（本幣口徑）', () => {
  const stock = {
    key: 'US', display: 'US', market: '美股', currency: 'USD', symbol: 'NASDAQ:US',
    manualPrice: null, quote: { price: 120 }, transactions: [
      { id: 1, date: '2025-01-01', amount: -200, shares: 2, twd: -6400, kind: 'trade' },
      { id: 2, date: '2025-06-01', amount: 110, shares: -1, twd: 3300, kind: 'trade' },
      { id: 3, date: '2025-07-01', amount: 7, shares: 0, twd: 210, kind: 'dividend' },
    ],
  };
  const metrics = calculateStockMetrics(stock, 30, '2026-01-01');
  assert.equal(metrics.realizedLocalTwd, metrics.realizedNative * 30);
  assert.equal(metrics.unrealizedLocalTwd, 20 * 30);
  assert.equal(metrics.dividendsLocalTwd, 7 * 30);
  assert.equal(metrics.stockProfitTwd, metrics.profitNative * 30);
  const tw = calculateStockMetrics({ ...stock, currency: 'TWD', market: '台股' }, 30, '2026-01-01');
  assert.equal(tw.realizedLocalTwd, tw.realizedNative);
});

test('美股個股卡片與明細不再顯示 US$ 損益', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../app-v3.js', import.meta.url), 'utf8');
  assert.ok(!source.includes('signedUsd(stock.profitNative)'));
  assert.ok(!source.includes('signedUsd(stock.realizedNative)'));
  assert.ok(source.includes('NT$ ${formatNumber(stock.stockProfitTwd)}'));
});

test('美股帳戶彙總延續股票損益與匯率影響的不變式', () => {
  const makeUsStock = (key, buyUsd, buyTwd, sellUsd, sellTwd) => ({
    key, display: key, market: '美股', currency: 'USD', symbol: `NASDAQ:${key}`,
    manualPrice: null, quote: { price: sellUsd }, transactions: [
      { id: 1, date: '2025-01-01', amount: -buyUsd, shares: 1, twd: -buyTwd, kind: 'trade' },
      { id: 2, date: '2026-01-01', amount: sellUsd, shares: -1, twd: sellTwd, kind: 'trade' },
    ],
  });
  const result = calculatePortfolio([
    makeUsStock('AVGO', 100, 3200, 105, 3150),
    makeUsStock('VOO', 200, 6400, 220, 6600),
  ], 30, '2026-01-01');
  assert.equal(result.us.nativeCurrency, 'USD');
  assert.equal(result.us.profitNative, 25);
  assert.ok(Math.abs(result.us.nativeReturnRate - (25 / 300)) < 1e-9);
  assert.equal(result.us.stockProfitTwd, 750);
  assert.equal(result.us.profitTwd, 150);
  assert.equal(result.us.fxImpactTwd, -600);
  assert.equal(result.us.stockProfitTwd + result.us.fxImpactTwd, result.us.profitTwd);
});


test('分析依結算幣別分組，AMSC 類 TWD 美股歸到台股頁', () => {
  const usd = {
    key: 'VOO', display: 'VOO', market: '美股', currency: 'USD', quote: { price: 120 },
    transactions: [{ id: 1, date: '2025-01-01', amount: -100, shares: 1, twd: -3200, kind: 'trade' }],
  };
  const legacyTwd = {
    key: 'AMSC', display: 'AMSC', market: '美股', currency: 'TWD', quote: { price: 0 },
    transactions: [
      { id: 2, date: '2024-01-01', amount: -3000, shares: 1, twd: -3000, kind: 'trade' },
      { id: 3, date: '2024-02-01', amount: 3100, shares: -1, twd: 3100, kind: 'trade' },
    ],
  };
  const result = calculatePortfolio([usd, legacyTwd], 32, '2026-01-01');
  assert.equal(result.us.nativeCurrency, 'USD');
  assert.equal(result.tw.nativeCurrency, 'TWD');
  assert.equal(result.tw.netInvestedNative, -100);
  assert.equal(result.tw.profitNative, 100);
  assert.equal(result.us.netInvestedNative, 100);
  assert.equal(result.us.profitNative, 20);
  assert.ok(Number.isFinite(result.us.nativeXirr));
});

test('股票可依市值、損益與年化排序，空值永遠排最後', () => {
  const rows = [
    { display: 'A', currentValueTwd: 100, profitNative: 5, nativeReturnRate: 0.05, nativeXirr: 0.1 },
    { display: 'B', currentValueTwd: 300, profitNative: 20, nativeReturnRate: 0.2, nativeXirr: null },
    { display: 'C', currentValueTwd: 200, profitNative: -5, nativeReturnRate: -0.05, nativeXirr: 0.3 },
  ];
  assert.deepEqual(sortPortfolioPositions(rows, { criterion: 'marketValue', direction: 'desc' }).map(x => x.display), ['B', 'C', 'A']);
  assert.deepEqual(sortPortfolioPositions(rows, { criterion: 'profit', direction: 'asc', currency: 'USD' }).map(x => x.display), ['C', 'A', 'B']);
  assert.deepEqual(sortPortfolioPositions(rows, { criterion: 'xirr', direction: 'desc', currency: 'USD' }).map(x => x.display), ['C', 'A', 'B']);
});

test('全部分頁照卡片顯示的數字排：美股看 USD 損益（乘匯率比大小），台股看 TWD', () => {
  // AVGO 賺 10,480 美元，但台幣口徑因匯率是 −8,770；以前全部分頁照台幣排，AVGO 會夾在虧損的美股中間
  const rows = [
    { display: 'USD', currency: 'USD', currentValueTwd: 0, profitNative: -2011, profitTwd: -65749, nativeXirr: null, xirr: null },
    { display: 'AVGO', currency: 'USD', currentValueTwd: 0, profitNative: 10480, profitTwd: -8770, nativeXirr: 0.3087, xirr: -0.01 },
    { display: 'PLTR', currency: 'USD', currentValueTwd: 0, profitNative: -643, profitTwd: -18910, nativeXirr: null, xirr: null },
    { display: '金益鼎', currency: 'TWD', currentValueTwd: 0, profitNative: -4291, profitTwd: -4291, nativeXirr: -0.9941, xirr: -0.9941 },
  ];
  const order = options => sortPortfolioPositions(rows, options).map(x => x.display);
  assert.deepEqual(order({ criterion: 'profit', direction: 'desc', currency: 'DISPLAY', fxRate: 32.9 }), ['AVGO', '金益鼎', 'PLTR', 'USD']);
  assert.deepEqual(order({ criterion: 'profit', direction: 'asc', currency: 'DISPLAY', fxRate: 32.9 }), ['USD', 'PLTR', '金益鼎', 'AVGO']);
  // 舊口徑還在：台幣分頁照台幣損益
  assert.deepEqual(order({ criterion: 'profit', direction: 'asc', currency: 'TWD' }), ['USD', 'PLTR', 'AVGO', '金益鼎']);
  // XIRR 也照卡片顯示的：美股用原幣 XIRR
  assert.deepEqual(order({ criterion: 'xirr', direction: 'desc', currency: 'DISPLAY' }).slice(0, 2), ['AVGO', '金益鼎']);
});

test('全部分頁本幣口徑：美股用美金損益乘今日匯率，匯差不攤進股票（2026-11-19）', () => {
  // 美股：2025 匯率 30 買 100 美元，現在值 120 美元、今日匯率 33。
  // 舊口徑（含匯差）：120×33 − 3,000 = 960；本幣口徑：(120 − 100) × 33 = 660，那 300 是匯差，歸美金分析。
  const voo = {
    key: 'VOO', display: 'VOO', market: '美股', currency: 'USD', quote: { price: 120 },
    transactions: [{ id: 1, date: '2025-01-01', amount: -100, shares: 1, twd: -3000, kind: 'trade' }],
  };
  const tsmc = {
    key: '2330', display: '台積電', market: '台股', currency: 'TWD', quote: { price: 1200 },
    transactions: [{ id: 2, date: '2025-01-01', amount: -1000, shares: 1, twd: -1000, kind: 'trade' }],
  };
  const { all, tw } = calculatePortfolio([voo, tsmc], 33, '2026-01-01');
  assert.equal(all.profitTwd, 960 + 200, '舊欄位保留：含匯差');
  assert.equal(all.netInvestedLocalTwd, 100 * 33 + 1000);
  assert.equal(all.profitLocalTwd, 660 + 200);
  assert.ok(Math.abs(all.returnRateLocal - 860 / 4300) < 1e-12);
  assert.ok(Math.abs(all.xirrLocal - 0.2) < 1e-3, `一年賺 20%：${all.xirrLocal}`);
  assert.equal(all.profitLocalTwd, all.stockProfitTwd, '等於各檔股票本身損益的加總');
  // 台股兩種口徑一樣
  assert.equal(tw.profitLocalTwd, tw.profitTwd);
  assert.equal(tw.xirrLocal, tw.xirr);
});

test('同日賣單先匯入：先沖掉舊庫存，再配對同日買單，出清不殘留成本', () => {
  const tx = (id, date, shares, amount) => ({ id, date, shares, amount, twd: amount * 30 });
  const transactions = [tx(1,'2025-01-01',1,-10), tx(2,'2025-01-02',-2,36), tx(3,'2025-01-02',1,-15)];
  const stock = { currency: 'USD', transactions };
  const m = calculateStockMetrics(stock, 32);
  assert.equal(m.remainingCostNative, 0);
  assert.equal(m.realizedLocalTwd, 11 * 32);
  assert.equal(m.unrealizedTwd, 0);
  assert.equal(m.realizedTwd, 330);
  const reopened = calculateStockMetrics({ ...stock, transactions: [...transactions,tx(4,'2025-01-02',1,-17)] }, 32);
  assert.equal(reopened.remainingCostNative, 17);
  assert.equal(reopened.realizedNative, 11);
});

test('全部虧損出清時以買入成本為分母，包含股息與各幣別彙總', () => {
  const stock = { currency: 'USD', transactions: [
    {date:'2025-01-01', shares:1, amount:-100, twd:-3000},
    {date:'2025-02-01', shares:0, amount:2, twd:60, kind:'dividend'},
    {date:'2025-03-01', shares:-1, amount:90, twd:2700},
  ] };
  const {positions, us, all} = calculatePortfolio([stock], 32);
  for (const row of [positions[0], us, all]) {
    assert.equal(row.returnRate, -0.08);
    assert.equal(row.nativeReturnRate, -0.08);
  }
  assert.equal(all.returnRateLocal, -0.08);
  assert.equal(all.profitLocalTwd, -256);
});

test('同日現金流打平無法年化', () => {
  assert.equal(xirr([-100, 100].map(amount => ({ date:'2025-01-01', amount }))), null);
});
