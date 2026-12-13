import { xirr as engineXirr } from './supabase/functions/portfolio-performance/return-math.js?v=V3.34.1';

// 同一天的現金流沒有時間跨度，不能把搜尋區間下限當作年化報酬。
export function xirr(cashflows) {
  const daily = new Map();
  for (const { date, amount } of cashflows ?? []) {
    if (date && Number.isFinite(Number(amount))) daily.set(date, (daily.get(date) ?? 0) + Number(amount));
  }
  const flows = Array.from(daily, ([date, amount]) => ({ date, amount })).filter(row => Math.abs(row.amount) > 1e-9);
  return flows.length < 2 ? null : engineXirr(flows);
}

const EPSILON = 1e-7;

export const MARKET_LABELS = Object.freeze({ 台股: '台股', 美股: '美股' });

const number = value => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function localIsoDate(date = new Date(), timeZone = 'Asia/Taipei') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

export function decodePortfolioBootstrap(payload) {
  if (!payload || !Array.isArray(payload.s) || !Array.isArray(payload.t)) return [];
  const banks = payload.d?.banks ?? [];
  const notes = payload.d?.notes ?? [];
  const kinds = payload.d?.kinds ?? [];
  const quotes = new Map((payload.q ?? []).map(row => [String(row[0] ?? '').toUpperCase(), {
    price: number(row[1]), currency: row[2], source: row[3], quotedAt: row[4], updatedAt: number(row[5]),
  }]));
  const stocks = payload.s.map(row => ({
    key: row[0], display: row[1], market: row[2], currency: row[3], symbol: row[4] || '',
    manualPrice: row[5] === null ? null : number(row[5]),
    ownerScope: row[6] || 'husband',
    quote: quotes.get(String(row[4] ?? '').toUpperCase()) ?? null,
    transactions: [],
  }));
  (payload.t ?? []).forEach(row => {
    const stock = stocks[number(row[1])];
    if (!stock) return;
    stock.transactions.push({
      id: number(row[0]), date: row[2], amount: number(row[3]), shares: number(row[4]),
      bank: banks[number(row[5])] || '', kind: kinds[number(row[6])] || 'trade',
      note: notes[number(row[7])] || '', twd: number(row[8]),
    });
  });
  return stocks;
}

export function currentShares(stock) {
  return Math.round((stock.transactions ?? []).reduce((sum, tx) => sum + number(tx.shares), 0) * 1e6) / 1e6;
}

export function effectivePrice(stock) {
  const live = number(stock.quote?.price);
  return live > 0 ? live : Math.max(0, number(stock.manualPrice));
}

// 把台幣現金流拆成「已實現」與「還壓在手上的成本」，用先進先出配對賣出。
// 賣掉的那幾股要用當初買它們的成本去算損益，不是用整體平均 —— 同一檔在不同價位
// 分批買進時兩者差很多。股息沒有對應的成本，整筆算已實現。
//
// 不變式：已實現 + 未實現 = 累計損益。未實現 = 目前市值 − 剩下的成本。
function splitRealizedBy(stock, cashField) {
  const lots = [];        // 先進先出佇列：{ qty, cost }，最舊的在前
  let realized = 0;
  const ordered = (stock.transactions ?? []).slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    // id 是匯入順序。同日先排入買單，舊庫存仍在佇列最前面。
    const side = tx => number(tx.shares) > 0 ? 0 : 1;
    return side(a) - side(b) || number(a.id) - number(b.id);
  });
  ordered.forEach(tx => {
    const cash = number(tx[cashField]);
    const qty = number(tx.shares);
    if (tx.kind === 'dividend' || Math.abs(qty) < EPSILON) {
      realized += cash;
      return;
    }
    if (qty > 0) {
      lots.push({ qty, cost: -cash });
      return;
    }
    let unsold = -qty;
    let costOut = 0;
    while (unsold > EPSILON && lots.length) {
      const lot = lots[0];
      const take = Math.min(lot.qty, unsold);
      const unit = lot.qty > EPSILON ? lot.cost / lot.qty : 0;
      costOut += unit * take;
      lot.qty -= take;
      lot.cost -= unit * take;
      unsold -= take;
      if (lot.qty <= EPSILON) lots.shift();
    }
    realized += cash - costOut;
  });
  let shares = 0;
  let cost = 0;
  lots.forEach(lot => { shares += lot.qty; cost += lot.cost; });
  if (shares <= EPSILON) return { realized: realized + cost, remainingCost: 0 };
  return { realized, remainingCost: cost };
}

export function splitRealized(stock) {
  const { realized, remainingCost } = splitRealizedBy(stock, 'twd');
  return { realizedTwd: realized, remainingCostTwd: remainingCost };
}

export function firstTradeDate(stock) {
  return (stock.transactions ?? []).reduce(
    (earliest, tx) => (!earliest || tx.date < earliest ? tx.date : earliest), null);
}

// 出清後投資期間的結束點是最後一次買賣，不是今天 —— 錢已經拿回來了。
// 股息不算：賣光之後才入帳的配息只是尾款，不該把期間往後拉（XIRR 仍然吃它的日期）。
export function lastTradeDate(stock) {
  return (stock.transactions ?? []).reduce(
    (latest, tx) => (tx.kind !== 'dividend' && (!latest || tx.date > latest) ? tx.date : latest), null);
}

export function holdingYears(stock, today = localIsoDate()) {
  const first = firstTradeDate(stock);
  if (!first) return null;
  // 還握著就算到今天；已經出清就停在最後一次買賣那天。
  const closed = currentShares(stock) <= EPSILON;
  const end = closed ? (lastTradeDate(stock) ?? today) : today;
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000;
  return days > 0 ? days / 365 : 0;
}

export function calculateStockMetrics(stock, fxRate, today = localIsoDate()) {
  const shares = currentShares(stock);
  const price = effectivePrice(stock);
  const currentValueNative = shares > EPSILON ? shares * price : 0;
  const currentValueTwd = stock.currency === 'USD' ? currentValueNative * number(fxRate) : currentValueNative;
  const cashflows = (stock.transactions ?? []).map(tx => ({ date: tx.date, amount: number(tx.twd) }));
  const nativeCashflows = (stock.transactions ?? []).map(tx => ({ date: tx.date, amount: number(tx.amount) }));
  const netInvestedTwd = -cashflows.reduce((sum, flow) => sum + flow.amount, 0);
  const netInvestedNative = -nativeCashflows.reduce((sum, flow) => sum + flow.amount, 0);
  const purchaseCostTwd = (stock.transactions ?? [])
    .filter(tx => tx.kind !== 'dividend' && number(tx.shares) > EPSILON)
    .reduce((sum, tx) => sum + Math.max(0, -number(tx.twd)), 0);
  const purchaseCostNative = (stock.transactions ?? [])
    .filter(tx => tx.kind !== 'dividend' && number(tx.shares) > EPSILON)
    .reduce((sum, tx) => sum + Math.max(0, -number(tx.amount)), 0);
  const dividendsTwd = (stock.transactions ?? []).filter(tx => tx.kind === 'dividend')
    .reduce((sum, tx) => sum + number(tx.twd), 0);
  const dividendsNative = (stock.transactions ?? []).filter(tx => tx.kind === 'dividend')
    .reduce((sum, tx) => sum + number(tx.amount), 0);
  if (currentValueTwd > 0) cashflows.push({ date: today, amount: currentValueTwd });
  if (currentValueNative > 0) nativeCashflows.push({ date: today, amount: currentValueNative });
  const { realizedTwd, remainingCostTwd } = splitRealized(stock);
  const { realized: realizedNative, remainingCost: remainingCostNative } = splitRealizedBy(stock, 'amount');
  const profitTwd = currentValueTwd - netInvestedTwd;
  const profitNative = currentValueNative - netInvestedNative;
  // 淨投入仍是畫面上的現金流口徑。部位全部出清後，賣出收入可能讓淨投入
  // 變成 0 或負數；這時不能讓報酬率消失，改以歷史買進成本當分母。
  // 出清虧損時淨投入就是虧損額，仍要用買入成本。持有中維持原定義。
  const returnBaseTwd = shares > EPSILON && netInvestedTwd > EPSILON ? netInvestedTwd : purchaseCostTwd;
  const returnBaseNative = shares > EPSILON && netInvestedNative > EPSILON ? netInvestedNative : purchaseCostNative;
  const stockProfitTwd = stock.currency === 'USD' ? profitNative * number(fxRate) : profitNative;
  const localTwd = values => Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key.replace(/Native$/, 'LocalTwd'), stock.currency === 'USD' ? value * number(fxRate) : value]));
  return {
    ...stock, shares, price, currentValueNative, currentValueTwd,
    netInvestedTwd, netInvestedNative, purchaseCostTwd, purchaseCostNative,
    dividendsTwd, dividendsNative,
    profitTwd, profitNative, stockProfitTwd, fxImpactTwd: profitTwd - stockProfitTwd,
    // 美股明細的台幣顯示：美金數字 × 今日匯率（本幣口徑，跟 stockProfitTwd 同一套）。
    ...localTwd({ realizedNative, unrealizedNative: currentValueNative - remainingCostNative, dividendsNative }),
    realizedTwd, realizedNative,
    unrealizedTwd: currentValueTwd - remainingCostTwd,
    unrealizedNative: currentValueNative - remainingCostNative,
    remainingCostTwd, remainingCostNative,
    firstTradeDate: firstTradeDate(stock),
    lastTradeDate: lastTradeDate(stock),
    holdingYears: holdingYears(stock, today),
    returnRate: returnBaseTwd > EPSILON ? profitTwd / returnBaseTwd : null,
    nativeReturnRate: returnBaseNative > EPSILON ? profitNative / returnBaseNative : null,
    xirr: xirr(cashflows),
    nativeXirr: xirr(nativeCashflows),
  };
}

export function calculatePortfolio(stocks, fxRate, today = localIsoDate()) {
  const positions = (stocks ?? []).map(stock => calculateStockMetrics(stock, fxRate, today));
  const summarize = rows => {
    const nativeCurrency = rows.length > 0 && rows.every(row => row.currency === rows[0].currency)
      ? rows[0].currency : null;
    const totals = rows.reduce((result, row) => ({
      currentValueTwd: result.currentValueTwd + row.currentValueTwd,
      netInvestedTwd: result.netInvestedTwd + row.netInvestedTwd,
      purchaseCostTwd: result.purchaseCostTwd + row.purchaseCostTwd,
      purchaseCostNative: result.purchaseCostNative + row.purchaseCostNative,
      dividendsTwd: result.dividendsTwd + row.dividendsTwd,
      stockProfitTwd: result.stockProfitTwd + row.stockProfitTwd,
      fxImpactTwd: result.fxImpactTwd + row.fxImpactTwd,
      realizedTwd: result.realizedTwd + row.realizedTwd,
      unrealizedTwd: result.unrealizedTwd + row.unrealizedTwd,
      transactions: result.transactions + row.transactions.length,
      holdings: result.holdings + (row.shares > EPSILON ? 1 : 0),
    }), { currentValueTwd: 0, netInvestedTwd: 0, purchaseCostTwd: 0, purchaseCostNative: 0, dividendsTwd: 0, stockProfitTwd: 0, fxImpactTwd: 0, realizedTwd: 0, unrealizedTwd: 0, transactions: 0, holdings: 0 });
    const cashflows = rows.flatMap(row => row.transactions.map(tx => ({ date: tx.date, amount: number(tx.twd) })));
    const nativeCashflows = nativeCurrency
      ? rows.flatMap(row => row.transactions.map(tx => ({ date: tx.date, amount: number(tx.amount) })))
      : [];
    const currentValueNative = nativeCurrency
      ? rows.reduce((sum, row) => sum + row.currentValueNative, 0) : null;
    const netInvestedNative = nativeCurrency
      ? rows.reduce((sum, row) => sum + row.netInvestedNative, 0) : null;
    const dividendsNative = nativeCurrency
      ? rows.reduce((sum, row) => sum + row.dividendsNative, 0) : null;
    const profitNative = nativeCurrency ? currentValueNative - netInvestedNative : null;
    const returnBaseTwd = totals.holdings > 0 && totals.netInvestedTwd > EPSILON
      ? totals.netInvestedTwd : totals.purchaseCostTwd;
    const returnBaseNative = nativeCurrency
      ? (totals.holdings > 0 && netInvestedNative > EPSILON ? netInvestedNative : totals.purchaseCostNative)
      : null;
    if (totals.currentValueTwd > 0) cashflows.push({ date: today, amount: totals.currentValueTwd });
    if (nativeCurrency && currentValueNative > 0) nativeCashflows.push({ date: today, amount: currentValueNative });
    // 「本幣口徑」（屋主 2026-11-19）：美股用美金算損益，再整筆乘「今天」的匯率換成台幣；
    // 匯率的賺賠只在美金分析算一次，不再攤進每一筆美股交易。台股本來就是台幣，兩種口徑一樣。
    // 舊的 profitTwd／xirr（每筆照交易當天匯率換算、含匯差）保留不動，給其他地方沿用。
    const scaleOf = row => row.currency === 'USD' ? number(fxRate) : 1;
    const netInvestedLocalTwd = rows.reduce((sum, row) => sum + row.netInvestedNative * scaleOf(row), 0);
    const purchaseCostLocalTwd = rows.reduce((sum, row) => sum + row.purchaseCostNative * scaleOf(row), 0);
    const profitLocalTwd = totals.currentValueTwd - netInvestedLocalTwd;
    const returnBaseLocal = totals.holdings > 0 && netInvestedLocalTwd > EPSILON ? netInvestedLocalTwd : purchaseCostLocalTwd;
    const localCashflows = rows.flatMap(row => row.transactions.map(tx => ({ date: tx.date, amount: number(tx.amount) * scaleOf(row) })));
    if (totals.currentValueTwd > 0) localCashflows.push({ date: today, amount: totals.currentValueTwd });
    return {
      netInvestedLocalTwd, profitLocalTwd,
      returnRateLocal: returnBaseLocal > EPSILON ? profitLocalTwd / returnBaseLocal : null,
      xirrLocal: xirr(localCashflows),
      ...totals, nativeCurrency, currentValueNative, netInvestedNative, dividendsNative, profitNative,
      profitTwd: totals.currentValueTwd - totals.netInvestedTwd,
      nativeReturnRate: nativeCurrency && returnBaseNative > EPSILON ? profitNative / returnBaseNative : null,
      returnRate: returnBaseTwd > EPSILON ? (totals.currentValueTwd - totals.netInvestedTwd) / returnBaseTwd : null,
      xirr: xirr(cashflows),
      nativeXirr: nativeCurrency ? xirr(nativeCashflows) : null,
    };
  };
  return {
    positions,
    // 分析口徑依結算幣別分組：AMSC 雖在美國市場交易，但私帳以 TWD 結算，歸到台股頁計算。
    tw: summarize(positions.filter(row => row.currency === 'TWD')),
    us: summarize(positions.filter(row => row.currency === 'USD')),
    all: summarize(positions),
  };
}

// currency='DISPLAY'（全部分頁）：照卡片上實際顯示的數字排 —— 美股卡片顯示 USD 損益與原幣 XIRR，
// 台股卡片顯示 TWD。損益跨幣別要比大小，所以美股的 USD 損益乘上目前匯率 fxRate 再比。
// 以前全部分頁一律用台幣損益（含匯率影響）排，AVGO 賺 10,480 美元，但 2025 年台幣大升值，
// 換算台幣反而是 −8,770，於是排在一排虧損的美股中間，畫面看起來亂排（2026-11-12）。
export function sortPortfolioPositions(rows, { criterion = 'marketValue', direction = 'desc', currency = 'TWD', fxRate = 1 } = {}) {
  const usd = stock => currency === 'USD' || (currency === 'DISPLAY' && stock.currency === 'USD');
  const valueOf = stock => {
    if (criterion === 'profit') {
      if (!usd(stock)) return stock.profitTwd;
      if (currency !== 'DISPLAY') return stock.profitNative;
      const native = Number(stock.profitNative);
      return Number.isFinite(native) ? native * (Number(fxRate) > 0 ? Number(fxRate) : 1) : null;
    }
    if (criterion === 'xirr') return usd(stock) ? stock.nativeXirr : stock.xirr;
    return stock.currentValueTwd;
  };
  const sign = direction === 'asc' ? 1 : -1;
  return [...(rows ?? [])].sort((a, b) => {
    const aRaw = valueOf(a);
    const bRaw = valueOf(b);
    const aValue = Number(aRaw);
    const bValue = Number(bRaw);
    const aValid = aRaw !== null && aRaw !== undefined && Number.isFinite(aValue);
    const bValid = bRaw !== null && bRaw !== undefined && Number.isFinite(bValue);
    if (aValid !== bValid) return aValid ? -1 : 1;
    if (aValid && aValue !== bValue) return (aValue - bValue) * sign;
    return String(a.display ?? '').localeCompare(String(b.display ?? ''), 'zh-Hant');
  });
}
