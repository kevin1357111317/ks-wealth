-- 提案：把 production 的 migration history 收斂成一筆 baseline（2026-12-11）
--
-- 狀態：**尚未執行，等屋主同意。** 只動 supabase_migrations.schema_migrations 這張帳本，
--       不碰任何 schema、不碰任何業務資料。
--
-- 背景：production history 停在 2026-09-09 的 51 筆，版號跟 repo 的 45 個檔大半對不上，
--       之後用 execute_sql 直接改的 schema（對帳覆蓋率、質押、JPY/EUR、房子帳）完全沒有紀錄。
--       repo 已把舊檔搬到 migrations_archive/，換成一支從 production catalog 生成的
--       20261211000000_production_baseline.sql（本機重建後指紋與 production 384 個物件全同）。
--       這一步讓 production 的帳本跟 repo 對上，之後 `supabase migration list` 兩邊只會看到同一筆 baseline。
--
-- 等同 CLI：
--   supabase migration repair --status reverted <舊的 51 個版本>
--   supabase migration repair --status applied 20261211000000
-- 用 SQL 寫是因為要順便備份：舊列的 statements 帶有當時的真實財務 DML，
-- 只留在 production 的備份表，不進 repo（AGENTS.md：金融數字只放 Supabase）。
begin;

create table supabase_migrations.schema_migrations_pre_baseline_20261211 as
  select * from supabase_migrations.schema_migrations;

delete from supabase_migrations.schema_migrations
where version < '20261211000000';

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261211000000', 'production_baseline', array[]::text[]);

-- 預期：備份 51 列；帳本只剩 1 列
select (select count(*) from supabase_migrations.schema_migrations_pre_baseline_20261211) as backed_up,
       (select string_agg(version || ' ' || name, ', ') from supabase_migrations.schema_migrations) as remaining;

commit;
