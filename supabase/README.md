# Supabase production safety

## 現況（2026-12-11）：repo 已改成單一 baseline，production 帳本待收斂

`migrations/` 現在只有一支 `20261211000000_production_baseline.sql`，是直接從 production 的
catalog 生成的完整 schema（public + private、RLS／policy、grant、trigger、function、view、
`ensure_rls` event trigger、realtime publication、pg_cron job），**不含任何資料列**。
在空的 Postgres 上套用後，`tools/schema_fingerprint.sql` 跟 production 384 個物件逐一相同。

舊的 45 個檔與 `RECONCILIATION_NOTES.md` 搬到 `migrations_archive/` 只留作歷史參考 ——
它們按順序重跑本來就會失敗（缺 klfan 那一串、`rls_auto_enable` 順序錯），而且部分含真實財務 DML，
**不要再拿來重建或重跑**。`proposals/` 裡 20260912～20261104 已套用的提案也都收進 baseline 了。

**還沒做的一步**：production 的 `supabase_migrations.schema_migrations` 仍是舊的 51 筆。
要等屋主同意後執行 `proposals/20261211_repair_migration_history.sql`（備份舊帳本 → 只留 baseline 一筆）。
在那之前 **`supabase db push` 仍然禁止**。

### 之後改 schema 的流程（帳本收斂之後）

1. 新檔放 `migrations/`，版號大於 `20261211000000`；不要再用 `execute_sql` 直接改 production schema。
2. 推之前 `supabase migration list` 確認 local／remote 只差這次的新檔。
3. 不確定 production 有沒有被手動改過，就跑 `tools/schema_fingerprint.sql`（production）與
   `tools/verify_baseline.sh`（本機），兩邊 `LC_ALL=C sort` 後 diff；有差就先補 migration 再推。
4. 要重新生成 baseline：在 production 跑 `tools/generate_baseline.sql`，依 `(ord, name)` 串接 `stmt`。

### 這支 baseline 的已知眉角

- `refresh_klfan_quotes()`、`klfan_twse_names()` 內含舊式 anon JWT（角色 anon，跟前端公開的
  publishable key 同等級，不是 service_role）。照 production 原樣保留，baseline 才會跟線上一致。
- `MAINTAIN` 是 PG17 才有的權限；本機用 PG16 驗證時 `verify_baseline.sh` 會自動拿掉，指紋也不比它。

## 2026-09 的紀錄

Production migration history 與這個目錄尚未完成 reconciliation。**禁止直接執行
`supabase db push`**；部分舊檔包含真實財務 DML，重跑可能建立重複貸款或私帳資料。

2026-09-16 已只讀確認 production history 沒有 `20260908180000`、`20260908230000` 或
`20260908231000`；原本撞號的潤隆增貸私帳檔已依實際提交順序改為 `20260908231000`。
這只整理 repository 歷史，沒有對 production 執行 migration 或 repair。

任何 schema 變更先放在 `proposals/`，並在操作前以 `supabase migration list` 對照
Production `supabase_migrations.schema_migrations`。只有在版本與 statements 全部核對完成後，
才能由單一協作者執行 migration repair／部署。

## Edge Function 部署

Edge Function 跟 migration 是兩件不同的事：`supabase functions deploy <name>` 不會動到 schema，
不受上面 `db push` 禁令的限制 —— 但它**也不會被 Vercel 自動帶上去**。`supabase/functions/` 的異動
合併進 `main` 之後要自己部署，再回頭比對線上原始碼與畫面數字。

2026-09-18 有一次只部署了前端：畫面版號、圖表日期格式都換成新版，但 `portfolio-performance`
還跑舊程式，累積 TWR 停在錯誤的 205%。流程與驗收步驟寫在 `CLAUDE.md` 的「Edge Function 要自己部署」。

目前的 function：`portfolio-performance`（TWR／XIRR）、`daily-wealth-snapshot`、`refresh-tw-quotes`。
