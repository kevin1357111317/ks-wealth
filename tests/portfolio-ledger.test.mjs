// 台股／美股的股數與市值是從 klfan_transactions 推算出來的，financial_items 那一列
// 完全是 sync_klfan_financial_item() 觸發器寫出來的衍生資料。這裡在真的瀏覽器裡跑
// app-v3.js，把 supabase client 換成記憶體版（含觸發器與 FK cascade 的行為），
// 確認「新增財務項目 → 選台股 → 記交易」這條路徑不會重複記帳、股數確實由交易決定。
//
// 需要 playwright；沒裝就整支跳過，讓 node --test tests/*.test.mjs 在任何機器上都能跑完。
// 裝在專案外面（例如全域）的話，用 PLAYWRIGHT_PATH 指到它的進入點：
//   PLAYWRIGHT_PATH=$(npm root -g)/playwright node --test tests/*.test.mjs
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
    // playwright 是 CommonJS，用路徑載進來時具名匯出不一定認得出來，要退回 default。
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

test('新增財務項目選台股就能記交易，而且不會重複記帳', { skip }, async t => {
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png' };
  const stub = await readFile(new URL('./support/fake-supabase.js', import.meta.url), 'utf8');
  const server = http.createServer((req, res) => {
    const file = join(REPO, req.url.split('?')[0].replace(/^\/+/, '') || 'index.html');
    if (!file.startsWith(REPO) || !existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'text/plain' });
    createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: BROWSER });
  t.after(async () => { await browser.close(); server.close(); });

  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: 'zh-TW' });
  const failures = [];
  page.on('pageerror', error => failures.push(String(error)));
  page.on('console', entry => { if (entry.type() === 'error') failures.push(entry.text()); });
  page.on('dialog', dialog => dialog.accept());
  await page.route('**/cdn.jsdelivr.net/**', route =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: stub }));
  await page.route('**fonts.g**', route => route.abort());

  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(globalThis.__fake.db)));
  const settle = () => page.waitForTimeout(400);
  const openCard = async () => {
    // 資產列表的分類預設收合。
    if (!(await page.isVisible('.itemCard'))) await page.click('.categoryHead');
    await page.click('.itemCard');
    await page.waitForSelector('#editform');
  };
  const save = async () => {
    await page.click('#save');
    await page.waitForSelector('#editform', { state: 'detached', timeout: 10_000 });
    await settle();
  };

  await page.goto(`${base}/index.html`);
  await page.waitForSelector('[data-tab]', { timeout: 20_000 });
  await page.click('[data-tab="husband"]');   // ＋ 只在個人頁出現
  await page.waitForSelector('[data-add-ready]');

  await t.test('選台股就換成交易輸入，不再問持有股數', async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#editform');
    await page.selectOption('#cat', 'stock-tw');
    assert.ok(await page.isVisible('#ledgerFields'), '應該出現新增交易區');
    assert.ok(!(await page.isVisible('#qtyBox')), '股數由交易推算，不該再手打');
    assert.ok(!(await page.isVisible('#nameBox')), '股票沒有名稱欄，用代號當名字');
    assert.equal(await page.locator('#txNote').count(), 0, '交易備註拿掉了，只留項目自己的備註');
    // 代號＋類型／金額＋股數／日期＋銀行，三組都要是整齊的兩欄
    const widths = await page.$$eval('#stockFields .two', rows => rows
      .filter(row => row.getBoundingClientRect().height > 0)
      .map(row => [...row.children].filter(el => el.getBoundingClientRect().width > 0)
        .map(el => Math.round(el.getBoundingClientRect().width))));
    assert.equal(widths.length, 3, '應該是三組兩欄');
    for (const [a, b] of widths) assert.equal(a, b, `兩欄要等寬，實際 ${a} vs ${b}`);
    await page.fill('#symbol', '2330');
    await page.waitForFunction(() => document.querySelector('#stockHint')?.textContent.includes('台積電'), null, { timeout: 5000 });
    assert.match(await page.textContent('#stockHint'), /台積電（TPE:2330）/, '打代號要查出證交所名稱');
  });

  await t.test('打中文名也查得到，上櫃股要配 TWO 前綴', async () => {
    await page.fill('#symbol', '金益鼎');
    await page.waitForFunction(() => document.querySelector('#stockHint')?.textContent.includes('TWO'), null, { timeout: 5000 });
    assert.match(await page.textContent('#stockHint'), /金益鼎（TWO:8390）/);
    await page.fill('#symbol', '2330');
    await page.waitForFunction(() => document.querySelector('#stockHint')?.textContent.includes('台積電'), null, { timeout: 5000 });
  });

  await t.test('第一筆交易寫進私帳，資產列由觸發器產生', async () => {
    await page.fill('#txAmount', '2400000');
    await page.fill('#txShares', '1000');
    await save();
    const data = await db();
    assert.equal(data.klfan_stocks.length, 1);
    assert.equal(data.klfan_stocks[0].symbol, 'TPE:2330', '裸代號要自動補交易所前綴');
    assert.equal(data.klfan_stocks[0].display, '台積電', '台股用證交所的正式名稱當標的名');
    assert.equal(data.klfan_transactions.length, 1);
    assert.equal(data.klfan_transactions[0].amount, -2400000, '買進要存成負數現金流');
    assert.equal(data.klfan_transactions[0].shares, 1000);
    assert.equal(data.financial_items.length, 1, '不能同時自己再插一列，否則資產會被算兩次');
    assert.equal(data.financial_items[0].portfolio_stock_key, '2330');
    assert.equal(data.financial_items[0].amount_twd, 2_400_000);
  });

  await t.test('編輯既有標的看得到紀錄，賣出會改變股數', async () => {
    await openCard();
    assert.ok(await page.isVisible('#txHistoryBox'));
    assert.equal(await page.locator('#txHistory .portfolioTx').count(), 1);
    await page.selectOption('#txAction', 'sell');
    await page.fill('#txAmount', '500000');
    await page.fill('#txShares', '200');
    await save();
    const data = await db();
    assert.equal(data.klfan_transactions.length, 2);
    assert.equal(data.financial_items.length, 1);
    assert.equal(data.financial_items[0].quantity, 800);
    assert.equal(data.financial_items[0].amount_twd, 1_920_000);
  });

  await t.test('股息不動股數', async () => {
    await openCard();
    await page.selectOption('#txAction', 'dividend');
    assert.ok(!(await page.isVisible('#txSharesBox')), '股息沒有股數');
    await page.fill('#txAmount', '30000');
    await save();
    const data = await db();
    assert.equal(data.financial_items[0].quantity, 800);
    assert.equal(data.klfan_transactions.filter(row => row.kind === 'dividend').length, 1);
  });

  await t.test('交易區留白就只改標的本身', async () => {
    await openCard();
    await page.fill('#symbol', '2317');
    await page.waitForFunction(() => document.querySelector('#stockHint')?.textContent.includes('鴻海'), null, { timeout: 5000 });
    await save();
    const data = await db();
    assert.equal(data.klfan_transactions.length, 3, '留白不該多記一筆');
    assert.equal(data.klfan_stocks[0].symbol, 'TPE:2317', '改代號要寫回私帳');
    assert.equal(data.klfan_stocks[0].display, '鴻海', '名稱跟著證交所走');
  });

  await t.test('私帳卡片就地展開，不跳頁', async () => {
    await page.click('[data-open-portfolio]');
    await page.waitForSelector('[data-portfolio-stock]');
    await page.waitForSelector('.portfolioPerformanceChart');
    // 持股分布圓餅放在摘要下面、績效趨勢上面，只算目前還持有的標的
    const order = await page.$$eval('.portfolioView > *', nodes => nodes.map(node => node.className));
    const allocationAt = order.findIndex(name => /portfolioAllocation/.test(name));
    assert.ok(allocationAt > order.findIndex(name => /portfolioSummary/.test(name)), '圓餅在摘要卡下面');
    assert.ok(allocationAt < order.findIndex(name => /portfolioPerformance/.test(name)), '圓餅在績效趨勢上面');
    assert.match(await page.textContent('.portfolioAllocation'), /持股分布.*1 檔.*鴻海.*100\.0%/s);
    assert.match(await page.getAttribute('.portfolioAllocation .donut', 'style'), /--segments:#8b94ff 0% 100%/);
    assert.equal(await page.locator('[data-holding-toggle]').count(), 0, '只有台股時不給台美切換鈕');
    assert.match(await page.textContent('.portfolioPerformance'), /我的投資組合 vs 大盤/);
    assert.match(await page.textContent('.portfolioPerformance'), /TWR 績效趨勢/);
    assert.match(await page.textContent('.portfolioPerformanceStats'), /我的 TWR.*大盤 TWR.*超額報酬/s);
    assert.match(await page.textContent('.portfolioPerformance'), /年化比較.*期間未滿一年.*我的年化 TWR.*大盤年化 TWR.*年化超額報酬/s);
    assert.match(await page.textContent('.portfolioPerformance'), /實際資金績效.*我的 XIRR.*\+8\.00%.*Benchmark XIRR.*\+6\.00%.*XIRR 差距.*\+2\.00pp/s);
    assert.match(await page.textContent('.portfolioSummary'), /XIRR 年化報酬/);
    assert.doesNotMatch(await page.textContent('.portfolioSummary'), /考慮實際投入金額與時間/, '說明小字拿掉了（屋主 2026-12-11）');
    assert.doesNotMatch(await page.textContent('.portfolioPerformanceStats'), /0050＋VOO 動態混合/);
    assert.match(await page.textContent('.portfolioPerformanceLegend'), /含息總報酬/);
    await page.selectOption('[data-performance-benchmark]', 'QQQ');
    assert.match(await page.textContent('.portfolioPerformanceLegend'), /QQQ｜含息總報酬/);
    assert.match(await page.textContent('.portfolioPerformanceStats'), /大盤 TWR.*\+2\.00%.*超額報酬.*\+1\.25pp/s);
    await page.selectOption('[data-performance-benchmark]', 'mixed');
    await page.locator('.portfolioPerformanceChart').click({ position: { x: 190, y: 100 } });
    assert.equal(await page.locator('[data-portfolio-performance-selection]').getAttribute('hidden'), null);
    assert.match(await page.textContent('[data-portfolio-performance-selection]'), /2026\/.*我的.*大盤.*(領先|落後)/s);
    assert.match(await page.textContent('.portfolioPerformanceStats'), /我的 TWR.*\+3\.25%.*超額報酬/s);
    // 日期區間要帶年份：只有 M/D 的話「9/17－9/16」看起來像同一天
    assert.match(await page.textContent('.portfolioPerformanceLegend'), /2026\/1\/2－2026\/9\/16/);
    await page.click('[data-performance-period="all"]');
    assert.match(await page.textContent('.portfolioPerformanceLegend'), /2019\/10\/23－2026\/9\/16/);
    assert.match(await page.textContent('.portfolioPerformanceStats'), /\+40\.00%/);
    assert.match(await page.textContent('.portfolioPerformance'), /我的年化 TWR.*\+5\.00%.*大盤年化 TWR.*\+3\.80%.*年化超額報酬.*\+1\.20pp/s);
    // 跨年時 X 軸刻度也要看得到年份
    assert.match(await page.textContent('.portfolioPerformanceAxis'), /2019\/10\/23/);
    await page.click('[data-performance-period="year"]');
    assert.match(await page.textContent('.portfolioPerformanceLegend'), /2025\/9\/17－2026\/9\/16/);
    // 期間剛好一年，年化 TWR 必然等於累積 TWR，加註說明而不是讓兩個一樣的數字看起來像 bug
    assert.match(await page.textContent('.portfolioPerformance'), /年化比較.*期間為一年，年化＝累積/s);
    assert.match(await page.textContent('.portfolioPerformance'), /我的年化 TWR.*\+6\.00%/s);
    assert.match(await page.textContent('.portfolioPerformanceStats'), /我的 TWR.*\+6\.00%/s);
    await page.click('[data-performance-period="ytd"]');
    assert.match(await page.textContent('.portfolioPerformance'), /年化比較.*期間未滿一年，不年化/s);
    await page.click('[data-portfolio-market="台股"]');
    assert.match(await page.textContent('.portfolioPerformanceHead'), /我的投資組合 vs 大盤/);
    assert.match(await page.textContent('.portfolioPerformanceLegend'), /0050/);
    await page.click('[data-portfolio-market="美股"]');
    assert.match(await page.textContent('.portfolioPerformanceLegend'), /VOO/);
    assert.equal(await page.locator('.portfolioAllocation').count(), 0, '沒有美股持股就不放空的圓餅');
    await page.click('[data-portfolio-market="all"]');
    assert.equal(await page.locator('.portfolioStockDetail').count(), 0, '一開始是收合的');
    // 台股名字是中文、美股名字就是代號，標題不該再貼一組報價代號
    assert.doesNotMatch(await page.textContent('.portfolioStockTop'), /TPE:|NASDAQ:|NYSEARCA:/);
    // 標題列只留名字與市值：報酬率會被切掉，下面那一列也講得更清楚
    assert.doesNotMatch(await page.textContent('.portfolioStockTop'), /%/);
    // 收合摘要只留累計損益與 XIRR 年化；股數與淨投入移到展開區／不再重複
    const meta = await page.textContent('.portfolioStockMeta');
    assert.match(meta, /累計損益/);
    assert.match(meta, /XIRR 年化/);
    assert.doesNotMatch(meta, /累計淨投入|持有股數/);
    await page.click('[data-portfolio-stock]');
    await page.waitForSelector('.portfolioStockDetail');
    // 還在同一頁：清單的市場切換與其他卡片都還在
    assert.ok(await page.isVisible('[data-portfolio-market="台股"]'), '沒有離開清單頁');
    assert.equal(await page.locator('#portfolioTxForm').count(), 0, '記交易只留在財務項目表單那一處');
    assert.equal(await page.locator('.portfolioTx').count(), 3, '完整歷史列在展開的卡片裡');
    const detail = await page.textContent('.portfolioStockDetail');
    for (const label of ['已實現損益', '未實現損益', '累計股息', '目前股價', '投資期間', '持有股數']) {
      assert.match(detail, new RegExp(label), `展開的內容應該有「${label}」`);
    }
    // 收合的摘要已經有這些了，展開不該再列一次
    for (const label of ['目前市值', '累計損益', '累計淨投入', '首筆交易']) {
      assert.doesNotMatch(detail, new RegExp(label), `「${label}」跟上面的摘要重複，不該出現在展開區`);
    }
    await page.click('[data-portfolio-stock]');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.portfolioStockDetail').count(), 0, '再點一次收起來');

    // render() 會重建整個 DOM，捲動位置本來會掉回頂部。把視窗壓矮讓頁面可捲，
    // 確認展開後畫面留在原地、被點的卡片也不動。
    await page.setViewportSize({ width: 390, height: 500 });
    // 卡片一定要先在畫面內：click() 會把視窗外的元素捲進來，那會蓋掉我們要量的東西。
    await page.evaluate(() => document.querySelector('[data-portfolio-stock]').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(100);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    assert.ok(scrollBefore > 0, '測試前提：頁面要是可捲的');
    const topBefore = await page.$eval('[data-portfolio-stock]', el => Math.round(el.getBoundingClientRect().top));
    await page.click('[data-portfolio-stock]');
    await page.waitForSelector('.portfolioStockDetail');
    assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, '展開不該彈回頂部');
    const topAfter = await page.$eval('[data-portfolio-stock]', el => Math.round(el.getBoundingClientRect().top));
    assert.ok(Math.abs(topAfter - topBefore) <= 2, `被點的卡片要留在原位，實際差 ${topAfter - topBefore}px`);
    await page.click('[data-portfolio-stock]');
    await page.waitForTimeout(150);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goBack();
    await page.waitForSelector('[data-add-ready]');
  });

  await t.test('私帳頁靠返回手勢離開，不再放返回按鈕', async () => {
    await page.click('[data-open-portfolio]');
    await page.waitForSelector('[data-portfolio-market]');
    assert.equal(await page.locator('[data-close-portfolio]').count(), 0, '返回按鈕已移除');
    // 新增股票統一走財務項目表單，私帳頁不再放第二個入口
    assert.equal(await page.locator('[data-add-portfolio-stock]').count(), 0, '新增標的按鈕已移除');

    // 私帳是狀態切換不是換頁，沒有推歷史的話返回手勢不會有反應
    await page.goBack();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-portfolio-market]').count(), 0, '返回鍵要能離開私帳');
    assert.ok(await page.isVisible('[data-add-ready]'), '回到的是個人資產頁');

    // 底部導覽是拿掉按鈕後的另一條出口：render() 在私帳頁會直接回傳私帳畫面，
    // 不先收掉就會被困住
    await page.click('[data-open-portfolio]');
    await page.waitForSelector('[data-portfolio-market]');
    await page.click('[data-tab="dashboard"]');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-portfolio-market]').count(), 0, '切分頁也要離得開');

    // 切分頁時是用 history.back() 收的，所以那一筆歷史要被消耗掉、不留在堆疊上
    assert.notEqual(await page.evaluate(() => window.history.state?.ks), 'portfolio',
      '切分頁後不該還留著私帳那一筆歷史');
    await page.click('[data-tab="husband"]');
    await page.waitForSelector('[data-add-ready]');
  });

  await t.test('卡片每一列共用同一組左右邊界', async () => {
    await page.click('[data-open-portfolio]');
    await page.waitForSelector('[data-portfolio-stock]');
    await page.click('[data-portfolio-stock]');
    await page.waitForSelector('.portfolioStockDetail');
    const edges = await page.evaluate(() => {
      const card = document.querySelector('.portfolioStockCard');
      const rows = [];
      const push = (label, el) => {
        const box = el.getBoundingClientRect();
        rows.push({ label, left: Math.round(box.left), right: Math.round(box.right) });
      };
      const top = card.querySelector('.portfolioStockTop');
      push('title-name', top.children[0]);
      push('title-value', top.children[1]);
      const meta = card.querySelector('.portfolioStockMeta');
      push('meta-left', meta.children[0]);
      push('meta-right', meta.children[1]);
      card.querySelectorAll('.portfolioPair').forEach((pair, index) => {
        push(`pair${index}-left`, pair.children[0]);
        push(`pair${index}-right`, pair.children[1]);
      });
      return rows;
    });
    // 標題用 space-between、下面卻各佔一半的話，右欄會從卡片正中間開始，
    // 跟貼齊右緣的市值對不起來。所有列應該只有兩條邊界。
    const lefts = new Set(edges.filter(r => r.label.endsWith('-left') || r.label === 'title-name').map(r => r.left));
    const rights = new Set(edges.filter(r => r.label.endsWith('-right') || r.label === 'title-value').map(r => r.right));
    assert.equal(lefts.size, 1, `左邊界應該只有一種，實際 ${[...lefts].join(', ')}`);
    assert.equal(rights.size, 1, `右邊界應該只有一種，實際 ${[...rights].join(', ')}`);
    await page.click('[data-portfolio-stock]');
    await page.waitForTimeout(150);
    await page.goBack();
    await page.waitForSelector('[data-add-ready]');
  });

  await t.test('刪除要連私帳一起刪，否則觸發器會把它重建回來', async () => {
    await openCard();
    await page.click('#del');
    await page.waitForTimeout(800);
    const data = await db();
    assert.equal(data.klfan_stocks.length, 0);
    assert.equal(data.klfan_transactions.length, 0, 'cascade 應該把交易一起帶走');
    assert.equal(data.financial_items.length, 0);
  });

  await t.test('其他資產類別完全不受影響', async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#editform');
    await page.selectOption('#cat', 'cash-twd');
    assert.ok(!(await page.isVisible('#ledgerFields')));
    assert.ok(await page.isVisible('#manualFields'));
    await page.fill('#nm', '活存');
    await page.fill('#amt', '50000');
    await save();
    const data = await db();
    assert.equal(data.financial_items.length, 1);
    assert.equal(data.financial_items[0].amount_twd, 50000);
    assert.equal(data.klfan_stocks.length, 0, '現金不該碰私帳');
  });

  await t.test('同一檔再買一次要併回原本的標的，不是另開一筆', async () => {
    // 先建一檔並全部賣掉 —— 出清後再買回來是最容易踩到的情境
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#editform');
    await page.selectOption('#cat', 'stock-tw');
    await page.fill('#symbol', '2330');
    await page.waitForFunction(() => document.querySelector('#stockHint')?.textContent.includes('台積電'), null, { timeout: 5000 });
    await page.fill('#txAmount', '100000');
    await page.fill('#txShares', '100');
    await save();
    await openCard();
    await page.selectOption('#txAction', 'sell');
    await page.fill('#txAmount', '110000');
    await page.fill('#txShares', '100');
    await save();

    // 再從「＋」買回同一檔
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#editform');
    await page.selectOption('#cat', 'stock-tw');
    await page.fill('#symbol', '2330');
    await page.waitForFunction(() => document.querySelector('#stockHint')?.textContent.includes('台積電'), null, { timeout: 5000 });
    await page.fill('#txAmount', '240000');
    await page.fill('#txShares', '100');
    await save();

    const data = await db();
    const tsmc = data.klfan_stocks.filter(row => String(row.symbol).endsWith('2330'));
    assert.equal(tsmc.length, 1, `同一檔不該變成兩個標的，實際 ${tsmc.map(r => r.key).join(', ')}`);
    assert.equal(data.klfan_transactions.filter(t => t.stock_key === tsmc[0].key).length, 3,
      '三筆交易要都掛在同一個標的下');
    assert.equal(data.financial_items.filter(i => i.portfolio_stock_key === tsmc[0].key).length, 1);
  });

  await t.test('夫妻持有同一檔股票要分開私帳，不互相改歸屬', async () => {
    // 老公已經有 2330；老婆再從自己的頁面新增同一檔，必須建立另一個 owner-scoped 標的。
    await page.click('[data-tab="wife"]');
    await page.waitForSelector('[data-add-ready]');
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#editform');
    await page.selectOption('#cat', 'stock-tw');
    await page.fill('#symbol', '2330');
    await page.waitForFunction(() => document.querySelector('#stockHint')?.textContent.includes('台積電'), null, { timeout: 5000 });
    await page.fill('#txAmount', '123456');
    await page.fill('#txShares', '100');
    await save();

    const data = await db();
    const tsmc = data.klfan_stocks.filter(row => String(row.symbol).endsWith('2330'));
    assert.equal(tsmc.length, 2, '夫妻各自持有同一檔時要有兩個獨立私帳標的');
    const husband = tsmc.find(row => row.owner_scope === 'husband');
    const wife = tsmc.find(row => row.owner_scope === 'wife');
    assert.ok(husband, '老公原本的台積電標的不能被搬走');
    assert.ok(wife, '老婆要建立自己的台積電標的');
    assert.notEqual(husband.key, wife.key, '夫妻同股不可共用同一個 stock key');
    assert.equal(data.klfan_transactions.filter(row => row.stock_key === husband.key).length, 3,
      '老婆新增交易不能混進老公原本的三筆交易');
    assert.equal(data.klfan_transactions.filter(row => row.stock_key === wife.key).length, 1,
      '老婆的新交易只掛在自己的標的');
    assert.equal(data.financial_items.filter(row => row.portfolio_stock_key === husband.key && row.owner_scope === 'husband').length, 1);
    assert.equal(data.financial_items.filter(row => row.portfolio_stock_key === wife.key && row.owner_scope === 'wife').length, 1);

    await page.click('[data-tab="husband"]');
    await page.waitForSelector('[data-add-ready]');
  });

  await t.test('分類展開後照金額由大到小排', async () => {
    // 刻意由小到大建立：照 sort_order（建立先後）與照金額會給出相反的結果
    for (const [name, amount] of [['小額', '10000'], ['中額', '500000'], ['大額', '9000000']]) {
      await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
      await page.waitForSelector('#editform');
      await page.selectOption('#cat', 'cash-twd');
      await page.fill('#nm', name);
      await page.fill('#amt', amount);
      await save();
    }
    const cash = page.locator('.categoryGroup', { hasText: '現金及存款' });
    if (!(await cash.evaluate(el => el.classList.contains('open')))) await cash.locator('.categoryHead').click();
    await page.waitForTimeout(200);
    const order = await cash.locator('.itemCard .compactIdentity b').allTextContents();
    const mine = order.map(t => t.trim()).filter(name => ['大額', '中額', '小額'].includes(name));
    assert.deepEqual(mine, ['大額', '中額', '小額']);
  });

  await t.test('進私帳從最上面開始，返回回到原本停的位置', async () => {
    await page.setViewportSize({ width: 390, height: 500 });
    // click() 會把視窗外的元素捲進來，先自己捲到定位再量，才不會量到 Playwright 捲過的位置
    await page.evaluate(() => document.querySelector('[data-open-portfolio]').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(100);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    assert.ok(scrollBefore > 0, '測試前提：資產頁要是可捲的');
    assert.match(await page.textContent('[data-open-portfolio]'), /^\s*股票/);

    await page.click('[data-open-portfolio]');
    await page.waitForSelector('[data-portfolio-market]');
    assert.equal(await page.evaluate(() => window.scrollY), 0, '進私帳要從最上面開始，不是接著原本的位置顯示');

    await page.goBack();
    await page.waitForSelector('[data-add-ready]');
    assert.equal(await page.evaluate(() => window.scrollY), scrollBefore, '返回要回到原本停的位置');

    // 切分頁是換畫面不是返回，新畫面要從頂端開始
    await page.click('[data-open-portfolio]');
    await page.waitForSelector('[data-portfolio-market]');
    await page.click('[data-tab="dashboard"]');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.scrollY), 0, '切到別的分頁要從頂端開始');
    await page.click('[data-tab="husband"]');
    await page.waitForSelector('[data-add-ready]');
    await page.setViewportSize({ width: 390, height: 900 });
  });

  await t.test('分析入口排在資產／負債切換的上面', async () => {
    const order = await page.evaluate(() => {
      const entry = document.querySelector('.analysisEntry');
      const seg = document.querySelector('#personSeg');
      if (!entry || !seg) return null;
      // 2 = DOCUMENT_POSITION_FOLLOWING：seg 在 entry 後面
      return entry.compareDocumentPosition(seg) & Node.DOCUMENT_POSITION_FOLLOWING ? 'entry-first' : 'seg-first';
    });
    assert.equal(order, 'entry-first');

    const compactEntry = await page.evaluate(() => {
      const entry = document.querySelector('.analysisEntry');
      const buttons = [...entry.querySelectorAll('button')];
      return {
        labels: buttons.map(button => button.textContent.trim()),
        rows: new Set(buttons.map(button => Math.round(button.getBoundingClientRect().top))).size,
        height: entry.getBoundingClientRect().height,
      };
    });
    assert.deepEqual(compactEntry.labels, ['股票', '貸款', '黃金', '美金', '保險']);
    assert.equal(compactEntry.rows, 1, '五個入口要整合成同一列');
    assert.ok(compactEntry.height <= 64, `入口列不應超過 64px，實際 ${compactEntry.height}px`);

    // 卡片講的是整體投資，不屬於資產或負債任何一邊，切到負債也要留著
    await page.click('#personSeg button[data-kind="liability"]');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-open-portfolio]').count(), 1, '切到負債也要看得到');
    await page.click('#personSeg button[data-kind="asset"]');
    await page.waitForTimeout(200);
  });

  await t.test('美金分析可以記買賣，數字跟著動，也退得回來', async () => {
    assert.match(await page.textContent('[data-open-usd]'), /^\s*美金/);
    // 入口只留按鈕，數字都收進分析頁裡
    const entry = (await page.textContent('.analysisEntry')).replace(/[\s›]+/g, '');
    assert.equal(entry, '股票貸款黃金美金保險');

    await page.click('[data-open-usd]');
    await page.waitForSelector('.portfolioSummary');
    assert.equal(await page.locator('[data-portfolio-market]').count(), 0, '進的是美金分析，不是股票私帳');
    assert.match(await page.textContent('.portfolioEmpty'), /還沒有美金交易/);

    const addUsd = async (kind, usd, rate) => {
      await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
      await page.waitForSelector('#usdform');
      await page.selectOption('#usdKind', kind);
      await page.fill('#usdAmount', usd);
      await page.fill('#usdRate', rate);
      await page.click('#usdSave');
      await page.waitForSelector('#usdform', { state: 'detached', timeout: 10_000 });
      await settle();
    };

    // 台幣欄空著就用美元×匯率換算：1,000 × 30 = 30,000
    await addUsd('buy', '1000', '30');
    await addUsd('buy', '1000', '32');
    const summary = await page.textContent('.portfolioSummary');
    assert.match(summary, /US\$ 2,000\.00/, '目前美元部位要是兩筆相加');
    assert.match(summary, /平均換匯匯率31\.000/, '平均換匯匯率走移動加權平均');
    assert.match(summary, /NT\$ 62,000/, '剩餘成本＝30,000＋32,000');
    assert.equal(await page.locator('.portfolioTx').count(), 2);

    // 賣 500 美元 @33：成本 31×500=15,500，收到 16,500，已實現 +1,000
    await addUsd('sell', '500', '33');
    const afterSell = await page.textContent('.portfolioSummary');
    assert.match(afterSell, /US\$ 1,500\.00/, '賣掉之後部位要減少');
    assert.match(afterSell, /已實現匯兌損益NT\$ 1,000/, '已實現損益 1,000');
    assert.equal(await page.evaluate(() => globalThis.__fake.db.usd_transactions.length), 3);
    // 美金的買賣不碰資產頁：不會多出任何一列 financial_items
    assert.equal(await page.evaluate(() =>
      globalThis.__fake.db.financial_items.filter(item => item.category === '美金').length), 0);

    await page.click('[data-delete-usd-tx]');
    await settle();
    assert.equal(await page.locator('.portfolioTx').count(), 2, '刪掉一筆之後只剩兩筆');

    await page.goBack();
    await page.waitForSelector('[data-add-ready]');
    assert.equal(await page.locator('[data-open-usd]').count(), 1, '返回手勢要能離開美金分析');
  });


  await t.test('美股分析摘要、個股卡片與明細都用台幣（美金 × 今天匯率），只有股價留 USD', async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#editform');
    await page.selectOption('#cat', 'stock-us');
    await page.fill('#symbol', 'AVGO');
    await page.fill('#txAmount', '100');
    await page.fill('#txShares', '1');
    await save();

    await page.click('[data-open-portfolio]');
    await page.waitForSelector('[data-portfolio-market]');
    await page.click('[data-portfolio-market="美股"]');
    await page.waitForSelector('[data-portfolio-stock]');
    const summary = await page.textContent('.portfolioSummary');
    // #120 把美股頁的口徑統一成 USD 之後，市值那格就叫「目前市值」——
    // 只有它是換算成台幣的，標題不再重複講一次「美股」。
    // ui-consistency.test.mjs 明文禁止 app-v3.js 出現「目前美股市值」，這裡沒跟上就會兩支互相打架。
    for (const label of ['目前市值', '累計淨投入', '累計損益', 'XIRR 年化報酬']) {
      assert.match(summary, new RegExp(label));
    }
    // 屋主 2026-12-12：美股分頁上面的摘要也換成台幣（V5.1.0）
    assert.match(summary, /NT\$/);
    assert.doesNotMatch(summary, /US\$/);
    assert.doesNotMatch(summary, /台幣總損益|匯率影響|台幣年化/);
    const sort = page.locator('[data-portfolio-sort]');
    assert.equal(await sort.count(), 1);
    // V3.27.8 起排序拆成「依據」下拉 + 雙向方向鈕，八個組合選項不再存在；
    // 同時拿掉總報酬率，只留市值／XIRR 年化／損益。
    assert.deepEqual(await sort.locator('option').allTextContents(), ['市值', 'XIRR 年化', '損益']);
    await sort.selectOption('xirr');
    assert.equal(await sort.inputValue(), 'xirr');
    const direction = page.locator('[data-sort-direction]');
    assert.equal(await direction.getAttribute('data-sort-direction'), 'desc');
    await direction.click();
    assert.equal(await page.locator('[data-sort-direction]').getAttribute('data-sort-direction'), 'asc');

    const meta = await page.textContent('.portfolioStockMeta');
    assert.match(meta, /累計損益/);
    assert.match(meta, /XIRR 年化/);
    // 屋主 2026-12-12「都改成台幣」（V5.1.1）：個股卡片的損益也換台幣
    assert.match(meta, /NT\$/);
    assert.doesNotMatch(meta, /US\$/);
    assert.doesNotMatch(meta, /台幣總損益|匯率影響/);

    await page.click('[data-portfolio-stock]');
    const detail = await page.textContent('.portfolioStockDetail');
    for (const label of ['已實現損益', '未實現損益', '累計股息', '目前股價']) {
      assert.match(detail, new RegExp(label));
    }
    // 已實現／未實現／股息換台幣；目前股價是報價，維持 US$
    assert.match(detail, /已實現損益[+−]NT\$/);
    assert.match(detail, /未實現損益[+−]NT\$/);
    assert.match(detail, /累計股息NT\$/);
    assert.match(detail, /目前股價[^U]*US\$/);
    assert.doesNotMatch(detail, /台幣|匯率影響/);
    await page.goBack();
    await page.waitForSelector('[data-add-ready]');
  });


  await t.test('老婆頁也有各項分析入口，而且看到的是自己的部位', async () => {
    await page.click('[data-tab="wife"]');
    await page.waitForSelector('[data-add-ready]');
    assert.equal(await page.locator('[data-open-portfolio]').count(), 1, '老婆頁也要有股票分析');
    assert.equal(await page.locator('[data-open-usd]').count(), 1, '老婆頁也要有美金分析');
    assert.equal(await page.locator('[data-open-loans]').count(), 1, '老婆頁也要有貸款分析');
    assert.equal(await page.locator('[data-open-insurance]').count(), 1, '老婆頁也要有保險分析');

    // 目前所有標的都掛在老公名下，老婆進去應該是空的、不是看到老公的
    await page.click('[data-open-portfolio]');
    await page.waitForSelector('.portfolioView');
    assert.match(await page.textContent('.topbar h1'), /老婆股票分析/);
    assert.equal(await page.locator('[data-portfolio-stock]').count(), 0, '不該看到老公的標的');
    await page.goBack();
    await page.waitForSelector('[data-add-ready]');

    // 美金也一樣：老公那邊剛剛記了兩筆，老婆這邊要是乾淨的
    await page.click('[data-open-usd]');
    await page.waitForSelector('.portfolioSummary');
    assert.match(await page.textContent('.topbar h1'), /老婆美金分析/);
    assert.match(await page.textContent('.portfolioEmpty'), /還沒有美金交易/);

    // 在老婆頁記一筆，要記到老婆名下
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#usdform');
    await page.fill('#usdAmount', '100');
    await page.fill('#usdRate', '30');
    await page.click('#usdSave');
    await page.waitForSelector('#usdform', { state: 'detached', timeout: 10_000 });
    await settle();
    assert.equal(await page.locator('.portfolioTx').count(), 1);
    const scopes = await page.evaluate(() =>
      globalThis.__fake.db.usd_transactions.map(row => row.owner_scope));
    assert.deepEqual(scopes.filter(scope => scope === 'wife').length, 1, '新的那筆記在老婆名下');
    assert.ok(scopes.filter(scope => scope === 'husband').length >= 1, '老公原本的那幾筆不動');

    await page.goBack();
    await page.waitForSelector('[data-add-ready]');
    // 老公那邊的美金筆數不會因為老婆記了一筆而變多
    await page.click('[data-tab="husband"]');
    await page.waitForSelector('[data-add-ready]');
    await page.click('[data-open-usd]');
    await page.waitForSelector('.portfolioSummary');
    assert.match(await page.textContent('.topbar h1'), /老公美金分析/);
    assert.equal(await page.locator('.portfolioTx').count(), 2, '老婆那筆不該跑到老公這裡');
    await page.goBack();
    await page.waitForSelector('[data-add-ready]');
  });


  await t.test('其他跟保險一樣可以用美金輸入', async () => {
    // 這兩類沒有行情可抓、金額是手打的，但可能是美金計價。選 USD 就跟現金那條一樣
    // 存原幣金額與當下匯率，之後匯率一動 refresh-tw-quotes 會跟著重算台幣。
    await page.evaluate(() => document.dispatchEvent(new Event('ks:add')));
    await page.waitForSelector('#editform');

    const hasPicker = async value => {
      await page.selectOption('#cat', value);
      await page.waitForTimeout(80);
      return page.isVisible('#currencyBox');
    };
    assert.equal(await hasPicker('other'), true, '其他要有幣別選單');
    assert.equal(await hasPicker('insurance'), true, '保險本來就有，不能弄丟');
    assert.equal(await hasPicker('real-estate'), false, '不動產沒有美金計價的問題');
    assert.equal(await hasPicker('cash-twd'), false, '現金是靠台幣／美金兩個屬性分的');

    await page.selectOption('#cat', 'other');
    await page.selectOption('#manualCurrency', 'USD');
    await page.waitForTimeout(120);
    assert.match(await page.textContent('#amountLabel'), /美元金額/);
    assert.ok(await page.isVisible('#usdFields'), '要看得到匯率與自動換算');

    await page.fill('#nm', '寶可夢卡牌');
    await page.fill('#amt', '1000');
    await page.waitForTimeout(150);
    const rate = Number(await page.inputValue('#fx'));
    assert.ok(rate > 1, '匯率要帶進來，否則存不了');
    await save();

    const row = (await db()).financial_items.find(item => item.name === '寶可夢卡牌');
    assert.equal(row.category, '其他');
    assert.equal(row.native_currency, 'USD', '要存成美金計價，不是換算完就丟掉原幣');
    assert.equal(Number(row.native_amount), 1000);
    assert.equal(Number(row.fx_rate_twd), rate);
    assert.equal(Number(row.amount_twd), Math.round(1000 * rate));

    // 重開要記得它是美金，不能又跳回台幣
    await page.click('.categoryGroup:has-text("其他") .categoryHead').catch(() => {});
    await page.waitForTimeout(200);
    const card = page.locator('.itemCard', { hasText: '寶可夢卡牌' });
    if (await card.count()) {
      await card.first().click();
      await page.waitForSelector('#editform');
      assert.equal(await page.inputValue('#manualCurrency'), 'USD', '重開要記得是美金');
      assert.equal(await page.inputValue('#amt'), '1000', '欄位要放原幣金額');
      await page.click('.backdrop', { position: { x: 5, y: 5 } });
      await page.waitForTimeout(200);
    }
  });


  assert.deepEqual(failures, [], '瀏覽器不該有錯誤');
});
