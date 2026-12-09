// 淨資產趨勢、每年股票損益直方圖、資產分布合成同一張卡，用「趨勢｜每年｜分布」分頁切換
// （屋主 2026-12-06）。個人頁用自己的 yearly；家庭頁把兩個人同一年的加起來；
// % 鈕在直方圖裡切成年報酬率；分布頁右上角是資產／負債切換。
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

const YEARLY = [
  { year: 2022, endDate: '2022-12-31', startValue: 2_944_799, endValue: 2_358_502, netFlow: 81_918, profit: -668_215, capital: 2_990_000, returnRate: -0.2235 },
  { year: 2025, endDate: '2025-12-31', startValue: 4_036_812, endValue: 13_848_044, netFlow: 6_587_227, profit: 3_224_005, priceProfit: 3_376_067, currencyProfit: -152_062, capital: 7_330_000, returnRate: 0.4398 },
  { year: 2026, endDate: '2026-12-04', startValue: 13_848_044, endValue: 31_426_572, netFlow: 13_871_970, profit: 3_706_558, priceProfit: 2_874_543, currencyProfit: 832_015, capital: 20_260_000, returnRate: 0.1829 },
];

test('淨資產趨勢切成每年直方圖：金額、%、家庭加總、切回折線', { skip }, async t => {
  const stub = `${await readFile(new URL('./support/fake-supabase.js', import.meta.url), 'utf8')}
globalThis.__performanceYearly = ${JSON.stringify(YEARLY)};`;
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
  const failures = [];
  page.on('pageerror', error => failures.push(String(error)));
  await page.route('**/cdn.jsdelivr.net/**', route =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: stub }));
  await page.route('**fonts.g**', route => route.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForSelector('[data-tab="husband"]', { timeout: 20_000 });
  await page.click('[data-tab="husband"]');
  await page.waitForSelector('[data-overview-view="yearly"]');
  // 一張卡三個分頁：預設是趨勢，資產分布不再是另一張卡
  assert.deepEqual(await page.$$eval('.overviewTabs button', nodes => nodes.map(node => node.textContent.trim())), ['趨勢', '每年', '分布']);
  assert.equal(await page.locator('.overviewCard').count(), 1);
  assert.equal(await page.locator('[data-overview="trend"]').count(), 1);
  assert.equal(await page.locator('.distributionPanel').count(), 0);

  await page.click('[data-overview-view="yearly"]');
  await page.waitForSelector('[data-trend-bar="2026"]');
  assert.equal(await page.locator('[data-trend-bar]').count(), 3);
  assert.equal(await page.getAttribute('[data-overview-view="yearly"]', 'aria-pressed'), 'true');
  assert.equal((await page.textContent('[data-trend-bar="2025"] .trendBarValue')).trim(), '+322萬');
  assert.equal((await page.textContent('[data-trend-bar="2022"] .trendBarValue')).trim(), '−67萬'.replace('−', '-'));
  // 今年還沒過完：年份標 *，下面註明算到哪一天
  assert.equal((await page.textContent('[data-trend-bar="2026"] text:last-child')).trim(), '2026*');
  assert.match(await page.textContent('.trendYearlyNote'), /算到 2026\/12\/4/);
  // 合計 = 三年加總
  assert.match(await page.textContent('.scopeTrend .trendChange b'), /^\+6,262,348$/);
  // 賺是紅、賠是綠，賠的那根在零線下面
  const fill = year => page.$eval(`[data-trend-bar="${year}"] .trendBarPrice`, node => node.getAttribute('fill'));
  assert.equal(await fill(2025), '#ff7f91');
  assert.equal(await fill(2022), '#72d7a7');
  // 每根拆成股價與匯差兩段（屋主 2026-12-09）：2026 匯差 +83 萬疊在股價上面，2025 匯差 −15 萬往下
  const segment = (year, kind) => page.$eval(`[data-trend-bar="${year}"] .${kind}`, node => Number(node.dataset.value));
  assert.equal(await segment(2026, 'trendBarPrice'), 2_874_543);
  assert.equal(await segment(2026, 'trendBarFx'), 832_015);
  assert.equal(await segment(2025, 'trendBarFx'), -152_062);
  assert.equal(await page.locator('[data-trend-bar="2022"] .trendBarFx').count(), 0, '只有台股的年份沒有匯差那段');
  const box = async (year, kind) => page.$eval(`[data-trend-bar="${year}"] .${kind}`, node => ({ y: Number(node.getAttribute('y')), h: Number(node.getAttribute('height')) }));
  const price2026 = await box(2026, 'trendBarPrice');
  const fx2026 = await box(2026, 'trendBarFx');
  assert.ok(Math.abs(fx2026.y + fx2026.h - price2026.y) < 0.01, '匯差疊在股價正上方');
  assert.match(await page.textContent('.trendYearlyLegend'), /股價.*匯差.*其中匯差 \+679,953/);

  await page.click('[data-trend-toggle]');
  assert.equal((await page.textContent('[data-trend-bar="2025"] .trendBarValue')).trim(), '+44.0%');
  // % 模式只畫總報酬率一段，不拆
  assert.equal(await page.locator('.trendBarFx').count(), 0);
  assert.equal(await page.locator('.trendYearlyLegend').count(), 0);

  // 家庭頁：兩個人同一年加起來（假資料兩個人一樣，所以剛好兩倍）
  await page.click('[data-trend-toggle]');
  await page.click('[data-tab="dashboard"]');
  await page.waitForSelector('[data-trend-bar="2025"]');
  assert.equal((await page.textContent('[data-trend-bar="2025"] .trendBarValue')).trim(), '+645萬');

  // 分布：圓餅加資產／負債切換，跟原本那張卡一樣
  await page.click('[data-overview-view="distribution"]');
  await page.waitForSelector('[data-overview="distribution"] .donut');
  assert.match(await page.textContent('.overviewCaption'), /家庭資產分布/);
  await page.click('[data-distribution-toggle]');
  assert.match(await page.getAttribute('[data-overview="distribution"] .donut', 'data-label'), /負債分布/);
  await page.click('[data-distribution-toggle]');

  await page.click('[data-overview-view="trend"]');
  await page.waitForSelector('[data-trend-chart]');
  assert.equal(await page.locator('[data-trend-bar]').count(), 0);
  assert.equal(await page.locator('.overviewCard').count(), 1);
  assert.deepEqual(failures, []);
});

test('舊引擎沒有 yearly：不壞掉，說明引擎還沒更新', { skip }, async t => {
  const stub = await readFile(new URL('./support/fake-supabase.js', import.meta.url), 'utf8');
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
  await page.click('[data-overview-view="yearly"]');
  await page.waitForSelector('[data-trend-yearly-state="engine"]');
});

test('每年損益存在手機：重開 App 時線上還在算，也直接畫上次的結果', { skip }, async t => {
  const engine = (await readFile(new URL('../app-v3.js', import.meta.url), 'utf8'))
    .match(/const PERFORMANCE_ENGINE_VERSION = '([^']+)'/)[1];
  const base = await readFile(new URL('./support/fake-supabase.js', import.meta.url), 'utf8');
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
  let stub = `${base}
globalThis.__performanceEngine = ${JSON.stringify(engine)};
globalThis.__performanceYearly = ${JSON.stringify(YEARLY)};`;
  await page.route('**/cdn.jsdelivr.net/**', route =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: stub }));
  await page.route('**fonts.g**', route => route.abort());
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  await page.goto(url);
  await page.waitForSelector('[data-tab="husband"]', { timeout: 20_000 });
  await page.click('[data-tab="husband"]');
  await page.click('[data-overview-view="yearly"]');
  await page.waitForSelector('[data-trend-bar="2025"]');
  assert.ok(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('ks-yearly|U1|husband'))), '算完要存起來');

  // 重開：這次線上永遠算不完，畫面仍然馬上有上次的長條，並註明背景更新中
  stub = `${base}
globalThis.__performanceHang = true;`;
  await page.reload();
  await page.waitForSelector('[data-tab="husband"]', { timeout: 20_000 });
  await page.click('[data-tab="husband"]');
  await page.click('[data-overview-view="yearly"]');
  await page.waitForSelector('[data-trend-bar="2025"]', { timeout: 5_000 });
  assert.equal((await page.textContent('[data-trend-bar="2025"] .trendBarValue')).trim(), '+322萬');
  assert.match(await page.textContent('.trendYearlyNote'), /背景更新中/);
  assert.equal(await page.locator('[data-trend-yearly-state="loading"]').count(), 0);
});
