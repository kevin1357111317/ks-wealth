// 股票分析的持股分布可以切成台股／美股比例（屋主 2026-11-12）。只有「全部」分頁、兩邊都有持股才有切換鈕。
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

test('持股分布右上角可以切換台美股比例', { skip }, async t => {
  const stub = `${await readFile(new URL('./support/fake-supabase.js', import.meta.url), 'utf8')}
db.klfan_stocks.push({ key: '台積電', display: '台積電', market: '台股', currency: 'TWD', symbol: 'TPE:2330', owner_scope: 'husband', household_id: 'H1' });
db.klfan_stocks.push({ key: 'QQQ', display: 'QQQ', market: '美股', currency: 'USD', symbol: 'NASDAQ:QQQ', owner_scope: 'husband', household_id: 'H1' });
db.klfan_transactions.push({ id: 1, stock_key: '台積電', tx_date: '2026-01-05', amount: -20000, shares: 10, kind: 'trade' });
db.klfan_transactions.push({ id: 2, stock_key: 'QQQ', tx_date: '2026-01-05', amount: -600, shares: 1, kind: 'trade', twd: -18000 });
syncTrigger('台積電'); syncTrigger('QQQ');
// 引擎的每年損益：最後一張快照 12/10，台股市值 22,000、QQQ 650 美元（交易當天匯率 30 → 美股損益 1,500 台幣 / 50 美元）。
globalThis.__performanceEngine = 'V5.5.12';
// 累計損益趨勢（V5.2.0）：台股台幣、美股美金；第一點全是 0 不畫，最後接上摘要卡的即時損益。
globalThis.__performanceProfitTrend = [{ date: '2026-01-02', twProfit: 0, usProfitUsd: 0 },
  { date: '2026-06-01', twProfit: -1_000, usProfitUsd: 20 }, { date: '2026-12-10', twProfit: 2_000, usProfitUsd: 50 }];
globalThis.__performanceYearly = [{ year: 2026, endDate: '2026-12-10', startValue: 0, endValue: 41_500, netFlow: 38_000,
  profit: 3_500, priceProfit: 2_000, currencyProfit: 1_500, usProfitTwd: 1_500, usProfitUsd: 50,
  endTwTwd: 22_000, endUsUsd: 650, twCapital: 20_000, usCapitalUsd: 600, capital: 38_000, returnRate: 0.092 }];`;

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
  await page.waitForSelector('.portfolioAllocation');
  // V5.4.0：分頁順序「趨勢｜每年｜分布」，預設最左邊的趨勢（屋主 2026-12-12）
  assert.deepEqual(await page.$$eval('.stockOverview .overviewTabs button', nodes => nodes.map(node => node.textContent.trim())), ['趨勢', '每年', '分布']);
  assert.equal(await page.getAttribute('.stockOverview', 'data-stock-overview'), 'trend');
  await page.click('[data-stock-overview-view="distribution"]');

  assert.match(await page.textContent('.portfolioAllocation'), /持股分布.*2 檔/s);
  // 全部分頁用本幣口徑、不含匯差（屋主 2026-12-11 從 V4.0.0 選回）：QQQ 買進 US$600 時市場匯率 30
  // （私帳 twd 欄 18,000），但美股成本照美金 × 今日匯率 31.7 = 19,020，跟買股當天匯率無關。
  // 市值 24,000 + 717.67 × 31.7 = 46,750.1；淨投入 20,000 + 19,020 → 損益 7,730（含匯差會是 8,750）。
  const summary = await page.textContent('.portfolioSummary');
  assert.match(summary, /累計淨投入NT\$ 39,020/);
  assert.match(summary, /台幣綜合損益NT\$ 7,730/);
  assert.doesNotMatch(summary, /匯差見美金分析|美股以今日匯率換算|考慮實際投入金額與時間/, '說明小字拿掉了');
  assert.equal(await page.textContent('[data-holding-toggle]'), '台美');
  // 切個股／台美、切分布／每年，摘要卡與持股分布卡高度都不能跳（屋主 2026-12-11）。
  // 全部分頁的持股分布跟每年損益合成一張卡（兩頁疊在一起，高度取較高的那頁）。
  const heights = () => page.evaluate(() => ['.portfolioSummary', '.portfolioAllocation']
    .map(selector => Math.round(document.querySelector(selector).getBoundingClientRect().height * 10) / 10));
  const baseline = await heights();
  // 摘要卡只剩兩行（標題｜附註、數字），不留空白（V4.0.2）
  const tallest = await page.$$eval('.portfolioSummary .portfolioMetric', nodes => Math.max(...nodes.map(node => node.getBoundingClientRect().height)));
  assert.ok(tallest <= 64, `摘要卡最高 ${tallest}px`);
  assert.equal(await page.locator('.portfolioAllocation [data-yearly-card]').count(), 1, '每年損益在同一張卡裡');
  assert.equal(await page.locator('section[data-yearly-card]').count(), 0, '不再是獨立的一張卡');
  await page.click('[data-stock-overview-view="yearly"]');
  assert.deepEqual(await heights(), baseline, '切到每年');
  // 每年損益跟摘要卡同一套口徑（V5.0.0）：台股損益 + 美股美金損益 × 今天匯率，最後一年換成即時市值。
  // 2,000 + 50 × 31.7 = 3,585；即時市值多出 (24,000 − 22,000) + (717.67 − 650) × 31.7 = 4,145 → 7,730，
  // 跟摘要卡的台幣綜合損益一樣。舊算法是 3,500（交易當天匯率、含匯差、停在快照那天）。
  // V5.5.5：上面不放累計損益（屋主 2026-12-12），改驗每根長條加總
  await page.waitForSelector('.yearlyPane [data-trend-bar]');
  assert.equal(await page.locator('.yearlyPane .trendChange').count(), 0);
  assert.equal(await page.$$eval('.yearlyPane [data-trend-bar] rect', nodes => nodes.reduce((sum, node) => sum + Number(node.dataset.value), 0)), 7_730);
  assert.equal(await page.locator('.yearlyPane .trendBarFx').count(), 0, '不再拆匯差');
  // 全部分頁每根拆成台股、美股兩段（V5.4.0）：台股 2,000 + 即時多出的 2,000 = 4,000；
  // 美股 50 × 31.7 + (717.67 − 650) × 31.7 = 3,730，兩段分別等於台股／美股分頁摘要卡。
  const part = kind => page.$eval(`.yearlyPane [data-trend-bar="2026"] .${kind}`, node => Number(node.dataset.value));
  assert.equal(await part('trendBarTw'), 4_000);
  assert.equal(await part('trendBarUs'), 3_730);
  assert.match(await page.textContent('.yearlyPane .profitTrendLegend'), /^台股美股$/);
  // V5.4.1：每年切到 % 之後再看趨勢，趨勢圖的軸線仍是金額（之前被印成 +13707805.4%）
  await page.click('[data-trend-toggle]');
  await page.click('[data-stock-overview-view="trend"]');
  const axisLabels = await page.$$eval('[data-trend-layer="value"] svg > text', nodes => nodes.map(node => node.textContent).filter(text => /[0-9]/.test(text) && !text.includes('/')));
  assert.ok(axisLabels.length >= 5 && axisLabels.every(text => /M$/.test(text)), axisLabels.join(' '));
  await page.click('[data-stock-overview-view="yearly"]');
  await page.click('[data-trend-toggle]');
  assert.equal(await page.locator('[data-holding-toggle]').count(), 0, '每年分頁右上角換成 %');
  // 第三個分頁「趨勢」：累計損益折線（屋主 2026-12-12），終點 = 摘要卡的台幣綜合損益
  await page.click('[data-stock-overview-view="trend"]');
  assert.deepEqual(await heights(), baseline, '切到趨勢');
  // V5.5.6：三個分頁同一個版型（20px 標題列＋同比例圖區），所以內容一樣高，卡片底下不留空白
  const paneHeights = await page.$$eval('.stockOverviewPane', nodes => nodes.map(node => node.lastElementChild.getBoundingClientRect().bottom - node.getBoundingClientRect().top));
  assert.ok(Math.max(...paneHeights) - Math.min(...paneHeights) < 1, paneHeights.join(' / '));
  // V5.5.3：趨勢頁不放數字（屋主 2026-12-12「直接點圖來看」），終點改由點最右邊驗
  assert.equal(await page.locator('.profitTrendPane .trendChange, [data-performance-summary], .performanceAnnual').count(), 0);
  // V5.5.0：趨勢頁右上角也是 NT$／% 切換（% = TWR 對大盤）
  assert.equal(await page.locator('.stockOverview .overviewActions [data-trend-toggle]').count(), 1, '趨勢頁有 NT$／% 切換');
  // 2026-06-01：−1,000 + 20 × 31.7 = −366，在零線下面
  const svg = page.locator('[data-trend-layer="value"] [data-trend-chart]');
  const box = await svg.boundingBox();
  await page.mouse.click(box.x + box.width * 112 / 680 + 2, box.y + box.height / 2);
  assert.equal(await page.textContent('[data-trend-layer="value"] [data-trend-tooltip-value]'), '−NT$ 366');
  // 全部分頁另外畫台股、美股兩條（屋主 2026-12-12），台股 + 美股 = 全部
  assert.equal(await page.textContent('[data-trend-layer="value"] [data-trend-tooltip-split]'), '台股 −1,000 · 美股 +634');
  assert.equal(await page.locator('[data-trend-layer="value"] [data-profit-trend-line]').count(), 2);
  assert.match(await page.textContent('[data-trend-layer="value"] .profitTrendLegend'), /^全部台股美股$/);
  // V5.5.0 起 x 軸照日期比例：12/10 快照跟今天（即時）只差兩天，點最右邊
  await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2);
  assert.equal(await page.textContent('[data-trend-layer="value"] [data-trend-tooltip-value]'), '+NT$ 7,730');
  await page.click('[data-stock-overview-view="distribution"]');
  await page.click('[data-holding-toggle]');
  assert.deepEqual(await heights(), baseline, '切台美');
  await page.click('[data-portfolio-market="台股"]');
  const single = await heights();
  assert.equal(single[0], baseline[0], '台股分頁摘要卡同高');
  // 台股、美股分頁也是「分布｜每年」（V5.1.0），都用台幣（美股 = 美金 × 今天匯率），累計跟各自的摘要卡一樣。
  // 台股：3,500 − 1,500 = 2,000，即時 24,000 − 快照 22,000 → 4,000（摘要卡 24,000 − 20,000）。
  await page.click('[data-stock-overview-view="yearly"]');
  assert.deepEqual(await heights(), single, '台股切到每年不跳');
  assert.equal(await page.$$eval('.yearlyPane [data-trend-bar] rect', nodes => nodes.reduce((sum, node) => sum + Number(node.dataset.value), 0)), 4_000);
  await page.click('[data-stock-overview-view="trend"]');
  assert.deepEqual(await heights(), single, '台股切到趨勢不跳');
  await (async () => { const b = await page.locator('[data-trend-layer="value"] [data-trend-chart]').boundingBox(); await page.mouse.click(b.x + b.width - 2, b.y + b.height / 2); })();
  assert.equal(await page.textContent('[data-trend-layer="value"] [data-trend-tooltip-value]'), '+NT$ 4,000');
  assert.equal(await page.locator('[data-trend-layer="value"] [data-profit-trend-line]').count(), 0, '台股分頁只有一條');
  assert.equal(await page.locator('.profitTrendLegend').count(), 0);
  await page.click('[data-stock-overview-view="yearly"]');
  assert.match(await page.textContent('.portfolioSummary'), /累計損益NT\$ 4,000/);
  // 美股：50 + (717.67 − 650) = 117.67 美元 × 31.7 = 3,730（摘要卡 (717.67 − 600) × 31.7）。
  // 屋主 2026-12-12：美股分頁上面的數字也要台幣。
  await page.click('[data-portfolio-market="美股"]');
  assert.equal(await page.$$eval('.yearlyPane [data-trend-bar] rect', nodes => nodes.reduce((sum, node) => sum + Number(node.dataset.value), 0)), 3_730);
  await page.click('[data-stock-overview-view="trend"]');
  await (async () => { const b = await page.locator('[data-trend-layer="value"] [data-trend-chart]').boundingBox(); await page.mouse.click(b.x + b.width - 2, b.y + b.height / 2); })();
  assert.equal(await page.textContent('[data-trend-layer="value"] [data-trend-tooltip-value]'), '+NT$ 3,730');
  await page.click('[data-stock-overview-view="yearly"]');
  const usSummary = await page.textContent('.portfolioSummary');
  assert.match(usSummary, /累計淨投入NT\$ 19,020/);
  assert.match(usSummary, /累計損益NT\$ 3,730/);
  assert.doesNotMatch(usSummary, /US\$/);
  await page.click('[data-stock-overview-view="distribution"]');
  assert.deepEqual(await heights(), single, '美股分頁跟台股分頁同高');
  await page.click('[data-portfolio-market="all"]');
  assert.ok(await page.$eval('[data-portfolio-market="all"]', node => node.getBoundingClientRect().height) <= 34, '市場分頁鈕要小');
  const text = await page.textContent('.portfolioAllocation');
  // 台積電 10 × 2,400 = 24,000；QQQ 1 × 717.67 × 31.7 = 22,750 → 51.3% / 48.7%
  assert.match(text, /台美股比例.*台股.*51\.3%.*美股.*48\.7%/s, text);
  assert.equal(await page.textContent('[data-holding-toggle]'), '個股');

  // 切到台股分頁就只有一個市場，不給切換鈕，圓餅回到個股
  await page.click('[data-portfolio-market="台股"]');
  assert.equal(await page.locator('[data-holding-toggle]').count(), 0);
  assert.match(await page.textContent('.portfolioAllocation'), /持股分布.*台積電.*100\.0%/s);

  // 回到全部，維持上次選的台美比例
  await page.click('[data-portfolio-market="all"]');
  assert.match(await page.textContent('.portfolioAllocation'), /台美股比例/);
  await page.click('[data-holding-toggle]');
  assert.match(await page.textContent('.portfolioAllocation'), /持股分布.*台積電/s);
});

test('趨勢固定顯示全部，沒有期間按鈕（V5.5.2）', { skip }, async t => {
  const stub = `${await readFile(new URL('./support/fake-supabase.js', import.meta.url), 'utf8')}
db.klfan_stocks.push({ key: '台積電', display: '台積電', market: '台股', currency: 'TWD', symbol: 'TPE:2330', owner_scope: 'husband', household_id: 'H1' });
db.klfan_stocks.push({ key: 'QQQ', display: 'QQQ', market: '美股', currency: 'USD', symbol: 'NASDAQ:QQQ', owner_scope: 'husband', household_id: 'H1' });
db.klfan_transactions.push({ id: 1, stock_key: '台積電', tx_date: '2025-01-05', amount: -20000, shares: 10, kind: 'trade' });
db.klfan_transactions.push({ id: 2, stock_key: 'QQQ', tx_date: '2025-01-05', amount: -600, shares: 1, kind: 'trade', twd: -18000 });
syncTrigger('台積電'); syncTrigger('QQQ');
globalThis.__performanceEngine = 'V5.5.12';
// 2025-12-31 收在台股 +500、美股 +10 美元（× 31.7 = 317）；期間固定全部，所以不扣這 817
globalThis.__performanceProfitTrend = [{ date: '2025-01-06', twProfit: 0, usProfitUsd: 0 },
  { date: '2025-12-31', twProfit: 500, usProfitUsd: 10 }, { date: '2026-12-10', twProfit: 2_000, usProfitUsd: 50 }];`;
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
  await page.waitForSelector('[data-trend-layer="value"] [data-trend-chart]');
  // 期間固定全部（屋主 2026-12-12 拿掉今年以來／近一年按鈕）：終點 = 摘要卡的台幣綜合損益，不扣去年底那 817
  assert.equal(await page.locator('[data-performance-period]').count(), 0);
  await (async () => { const b = await page.locator('[data-trend-layer="value"] [data-trend-chart]').boundingBox(); await page.mouse.click(b.x + b.width - 2, b.y + b.height / 2); })();
  assert.equal(await page.textContent('[data-trend-layer="value"] [data-trend-tooltip-value]'), '+NT$ 7,730');
  // 第一點從 2025 起算
  await (async () => { const b = await page.locator('[data-trend-layer="value"] [data-trend-chart]').boundingBox(); await page.mouse.click(b.x + b.width * 112 / 680 + 2, b.y + b.height / 2); })();
  assert.match(await page.textContent('[data-trend-layer="value"] [data-trend-tooltip-date]'), /^2025\//);
});
