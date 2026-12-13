import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const src = readFileSync(new URL('../app-v3.js', import.meta.url),'utf8');
test('私帳讀取失敗前就上鎖，不得繼續建立標的', async () => {
  const body = src.slice(src.indexOf('const saveLedgerStock ='), src.indexOf('form.onsubmit',src.indexOf('const saveLedgerStock =')));
  const ctx = { saving:false, saveButton:{}, ensureLedger:async()=>false };
  const save = runInNewContext(body+'\nsaveLedgerStock',ctx);
  const result = assert.rejects(save({}), /私帳/);
  assert.equal(ctx.saving,true);
  assert.equal(ctx.saveButton.disabled,true);
  await result;
});
test('年度及累計圖表僅可沿用相同交易的快取', () => {
  const tx = {id:1, date:'2025-02-02', amount:-100, shares:1};
  const ctx = { ledgerSeen:true, portfolioStocks:[{key:'A',transactions:[tx]}], session:{user:{id:'a'}},
    PERFORMANCE_ENGINE_VERSION:'v', localStorage:{setItem(k,v){this[k]=v},getItem(k){return this[k]}} };
  const api = runInNewContext(src.slice(src.indexOf('const YEARLY_CACHE_PREFIX'),src.indexOf('function yearlyOnLocalBasis'))+
    src.slice(src.indexOf('function ledgerSignature('),src.indexOf('function invalidatePortfolioPerformance('))+
    '\n({readYearlyCache,readProfitTrendCache,writeYearlyCache})', ctx);
  api.writeYearlyCache('husband',[1],[2]);
  assert.equal(api.readYearlyCache('husband')[0],1);
  assert.equal(api.readProfitTrendCache('husband')[0],2);
  tx.amount=-90;
  assert.equal(api.readYearlyCache('husband'),null);
  assert.equal(api.readProfitTrendCache('husband'),null);
});
