// 中間卡片三頁同高（V5.5.7）：持股多到分布圖例排滿八列，也不能把卡片撐高、讓趨勢／每年底下空一截。
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createReadStream, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let chromium = null;
for (const specifier of [process.env.PLAYWRIGHT_PATH, 'playwright'].filter(Boolean)) {
  try {
    const loaded = await import(specifier);
    chromium = loaded.chromium ?? loaded.default?.chromium ?? null;
    if (chromium) break;
  } catch { /* 換下一個 */ }
}

const REPO = fileURLToPath(new URL('..', import.meta.url));
const CODEX_BROWSER = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const BROWSER = process.env.PLAYWRIGHT_CHROMIUM_PATH
  || (existsSync(CODEX_BROWSER) ? CODEX_BROWSER : chromium?.executablePath());
const skip = !chromium ? 'playwright 未安裝'
  : !BROWSER || !existsSync(BROWSER) ? '找不到 Chromium'
  : false;

test('持股十檔時分布圖例不撐高卡片，三頁同高；軸線與長條數字同一套淺色', { skip }, async t => {
  const stub = `${await readFile(new URL('./support/fake-supabase.js', import.meta.url), 'utf8')}
db.klfan_stocks.push({ key: '台積電', display: '台積電', market: '台股', currency: 'TWD', symbol: 'TPE:2330', owner_scope: 'husband', household_id: 'H1' });
db.klfan_transactions.push({ id: 1, stock_key: '台積電', tx_date: '2026-01-05', amount: -20000, shares: 10, kind: 'trade' });
syncTrigger('台積電');
for (const [i, name] of ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9'].entries()) {
  db.klfan_stocks.push({ key: name, display: name, market: '台股', currency: 'TWD', symbol: name, owner_scope: 'husband', household_id: 'H1' });
  db.klfan_transactions.push({ id: 10 + i, stock_key: name, tx_date: '2025-01-05', amount: -9000, shares: 1, kind: 'trade' });
  QUOTES[name] = 100 + i * 37; syncTrigger(name);
}
globalThis.__performanceEngine = 'V5.5.12';
globalThis.__performanceProfitTrend = [{ date: '2025-01-06', twProfit: 0, usProfitUsd: 0 }, { date: '2026-12-10', twProfit: 2_000, usProfitUsd: 0 }];
globalThis.__performanceYearly = [{ year: 2026, endDate: '2026-12-10', startValue: 0, endValue: 22_000, netFlow: 20_000,
  profit: 2_000, priceProfit: 2_000, currencyProfit: 0, usProfitTwd: 0, usProfitUsd: 0,
  endTwTwd: 22_000, endUsUsd: 0, twCapital: 20_000, usCapitalUsd: 0, capital: 20_000, returnRate: 0.1 }];`;
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    const file = join(REPO, req.url.split('?')[0].replace(/^\/+/, '') || 'index.html');
    if (!file.startsWith(REPO) || !existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'text/plain' });
    createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, resolve));
  const browser = await chromium.launch({ executablePath: BROWSER });
  t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: 'zh-TW' });
  await page.route('**/cdn.jsdelivr.net/**', route =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: stub }));
  await page.route('**fonts.g**', route => route.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForSelector('[data-tab="husband"]', { timeout: 20_000 });
  await page.click('[data-tab="husband"]');
  await page.click('[data-open-portfolio]');
  await page.waitForSelector('.yearlyPane [data-trend-bar]', { state: 'attached' });
  assert.equal(await page.locator('.distributionPane .legendRow').count(), 8, '前七檔＋其他');
  const contentHeights = await page.$$eval('.stockOverviewPane', nodes => nodes.map(node => node.lastElementChild.getBoundingClientRect().bottom - node.getBoundingClientRect().top));
  assert.ok(Math.max(...contentHeights) - Math.min(...contentHeights) < 1, contentHeights.join(' / '));
  // 圖例八列都在圖區裡面，不被切掉
  const [area, lastRow] = await Promise.all([
    page.$eval('.distributionPane .allocation', node => node.getBoundingClientRect().bottom),
    page.$eval('.distributionPane .legendRow:last-child', node => node.getBoundingClientRect().bottom),
  ]);
  assert.ok(lastRow <= area + 0.5, `${lastRow} > ${area}`);
  // V5.5.8：整頁卡片同一套規格 —— 摘要卡與個股卡的小標、數值、標題字級一致，圓角與內距一致
  const font = selector => page.$eval(selector, node => getComputedStyle(node).fontSize);
  assert.equal(await font('.portfolioMetric span'), await font('.portfolioStockMeta span'));
  assert.equal(await font('.portfolioMetric b'), await font('.portfolioStockMeta b'));
  assert.equal(await font('.portfolioMetric b'), await font('.portfolioStockTop b'));
  const box = selector => page.$eval(selector, node => { const c = getComputedStyle(node); return `${c.borderTopLeftRadius}`; });
  assert.equal(await box('.portfolioMetric'), await box('.portfolioStockCard'));
  assert.equal(await box('.portfolioMetric'), await box('.stockOverview'));
  const pad = selector => page.$eval(selector, node => getComputedStyle(node).padding);
  assert.equal(await pad('.portfolioMetric'), await pad('.portfolioStockSummary'));
  // V5.5.9 圖表統一：TWR 圖跟累計損益圖同一個繪圖框、同格式刻度，折線圖例都用短線
  await page.click('[data-stock-overview-view="trend"]');
  const firstGrid = selector => page.$eval(selector, node => [node.getAttribute('x1'), node.getAttribute('x2')].join('-'));
  assert.equal(await firstGrid('.portfolioPerformanceAxis line'), await firstGrid('[data-trend-layer="value"] .trendChart line'));
  const iconShape = selector => page.$eval(selector, node => { const r = node.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; });
  assert.equal(await iconShape('.portfolioPerformanceLegend i'), await iconShape('[data-trend-layer="value"] .trendYearlyLegend i'));
  // 軸線、軸標、長條數字三頁同一套顏色
  const style = (selector, prop) => page.$eval(selector, (node, p) => getComputedStyle(node)[p], prop);
  assert.equal(await style('.yearlyPane .trendChart line', 'stroke'), 'rgb(233, 239, 237)');
  assert.equal(await style('.yearlyPane .trendBarValue', 'fill'), 'rgb(112, 129, 125)');
  assert.equal(await style('.yearlyPane .trendChart text', 'fill'), await style('.portfolioPerformanceAxis text', 'fill'));
});
