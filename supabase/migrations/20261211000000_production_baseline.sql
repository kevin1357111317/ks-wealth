-- =============================================================================
-- Production baseline (squash) — ks-wealth
--
-- Generated 2026-12-11 from the live production catalog (project gbxsnwqbjmgfikpblyot)
-- with supabase/tools/generate_baseline.sql. Schema only: no rows, no financial data.
-- Covers everything the app owns: schemas public + private, the ensure_rls event trigger,
-- realtime publication membership and the pg_cron job. Supabase-managed schemas
-- (auth, storage, realtime, vault, extension internals) are intentionally left out.
--
-- Replaces every file now in supabase/migrations_archive/ and every applied proposal up to
-- 20261104_property_ledger. Verified by applying this file to an empty Postgres and comparing
-- supabase/tools/schema_fingerprint.sql output against production: identical.
--
-- Do NOT run this against production. Production already has all of it; its history is
-- reconciled by `migration repair` (see supabase/README.md), never by re-running this file.
-- =============================================================================

set check_function_bodies = off;
set client_min_messages = warning;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists http with schema extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create schema if not exists private;
revoke all on schema private from public;

-- @@ 10 | financial_kind
create type public.financial_kind as enum ('asset', 'liability');

-- @@ 10 | member_role
create type public.member_role as enum ('owner', 'member');

-- @@ 20 | klfan_recon_coverage_id_seq
create sequence public.klfan_recon_coverage_id_seq as bigint start with 1 increment by 1 minvalue 1 maxvalue 9223372036854775807 cache 1;

-- @@ 30 | activity_log
create table public.activity_log (
  id bigint generated always as identity not null,
  household_id uuid not null,
  user_id uuid,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  payload jsonb,
  created_at timestamp with time zone default now() not null
);

-- @@ 30 | cashflow_forecasts
create table public.cashflow_forecasts (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  month date not null,
  income_twd numeric(16,2) default 0 not null,
  debt_payment_twd numeric(16,2) default 0 not null,
  living_spending_twd numeric(16,2) default 0 not null,
  closing_balance_twd numeric(16,2) default 0 not null,
  updated_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | financial_items
create table public.financial_items (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  kind financial_kind not null,
  category text not null,
  name text not null,
  amount_twd numeric(16,2) default 0 not null,
  original_currency text default 'TWD'::text not null,
  original_amount numeric(18,4),
  fx_rate_twd numeric(18,8),
  interest_rate numeric(8,4),
  monthly_payment_twd numeric(16,2),
  notes text,
  sort_order integer default 0 not null,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  owner_scope text default 'husband'::text not null,
  symbol text,
  market text,
  quantity numeric,
  average_cost numeric,
  quote_currency text default 'TWD'::text not null,
  quote_source text default 'manual'::text not null,
  native_currency text,
  native_amount numeric,
  portfolio_stock_key text
);

-- @@ 30 | financial_scope_history
create table public.financial_scope_history (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  owner_scope text not null,
  kind text not null,
  total_twd numeric(18,2) default 0 not null,
  recorded_on date default (timezone('Asia/Taipei'::text, now()))::date not null,
  source text default 'app-auto'::text not null,
  created_at timestamp with time zone default now() not null
);

-- @@ 30 | gold_transactions
create table public.gold_transactions (
  id bigint generated always as identity not null,
  household_id uuid not null,
  owner_scope text default 'husband'::text not null,
  source_key text not null,
  trade_date date not null,
  cost_twd numeric not null,
  grams numeric not null,
  name text not null,
  valuation_premium_twd numeric default 0 not null,
  note text,
  created_at timestamp with time zone default now() not null,
  workmanship_twd numeric default 0 not null,
  include_in_performance boolean default true not null,
  still_held boolean default true not null
);

-- @@ 30 | health_checkups
create table public.health_checkups (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  owner_scope text not null,
  checkup_year smallint not null,
  checkup_date date,
  source_label text default '年度健檢'::text not null,
  created_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | health_metrics
create table public.health_metrics (
  id bigint generated always as identity not null,
  checkup_id uuid not null,
  metric_key text not null,
  label text not null,
  category text not null,
  value_numeric numeric,
  value_text text,
  unit text,
  reference_low numeric,
  reference_high numeric,
  reference_text text,
  status text default 'normal'::text not null,
  sort_order integer default 0 not null,
  note text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | household_invites
create table public.household_invites (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  code_hash text not null,
  max_uses smallint default 1 not null,
  use_count smallint default 0 not null,
  expires_at timestamp with time zone default (now() + '30 days'::interval) not null,
  created_by uuid,
  created_at timestamp with time zone default now() not null
);

-- @@ 30 | household_members
create table public.household_members (
  household_id uuid not null,
  user_id uuid not null,
  role member_role default 'member'::member_role not null,
  joined_at timestamp with time zone default now() not null
);

-- @@ 30 | household_settings
create table public.household_settings (
  household_id uuid not null,
  base_currency text default 'TWD'::text not null,
  manual_stock_leverage numeric(10,4),
  updated_by uuid,
  updated_at timestamp with time zone default now() not null,
  cashflow_start_balance_twd numeric(16,2) default 0 not null
);

-- @@ 30 | households
create table public.households (
  id uuid default gen_random_uuid() not null,
  name text not null,
  created_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | klfan_fx_daily
create table public.klfan_fx_daily (
  fx_date date not null,
  rate numeric not null
);

-- @@ 30 | klfan_quotes
create table public.klfan_quotes (
  symbol text not null,
  price numeric not null,
  currency text not null,
  change numeric,
  change_percent numeric,
  source text not null,
  quoted_at text,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | klfan_recon_coverage
create table public.klfan_recon_coverage (
  id bigint default nextval('klfan_recon_coverage_id_seq'::regclass) not null,
  household_id uuid not null,
  broker text not null,
  asset_class text not null,
  kind text default 'trade'::text not null,
  period_start date not null,
  period_end date not null,
  status text not null,
  method text,
  source_doc text,
  matched_rows integer,
  ledger_rows integer,
  open_items integer default 0 not null,
  verified_on date,
  note text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | klfan_stocks
create table public.klfan_stocks (
  key text not null,
  display text not null,
  market text not null,
  currency text not null,
  symbol text,
  manual_price numeric,
  created_at timestamp with time zone default now() not null,
  household_id uuid not null,
  owner_scope text default 'husband'::text not null
);

-- @@ 30 | klfan_transactions
create table public.klfan_transactions (
  id bigint generated always as identity not null,
  stock_key text not null,
  tx_date date not null,
  amount numeric not null,
  shares numeric default 0 not null,
  bank text default ''::text,
  kind text default 'trade'::text not null,
  note text default ''::text
);

-- @@ 30 | ks_quote_cache
create table public.ks_quote_cache (
  symbol text not null,
  price numeric not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | loan_accounts
create table public.loan_accounts (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  owner_scope text default 'husband'::text not null,
  financial_item_id uuid,
  source_key text not null,
  lender text not null,
  name text not null,
  loan_type text default 'personal'::text not null,
  original_principal_twd numeric not null,
  nominal_annual_rate numeric,
  contractual_monthly_payment_twd numeric,
  start_date date not null,
  maturity_date date,
  projected_total_repayment_twd numeric,
  effective_annual_cost numeric,
  status text default 'active'::text not null,
  closed_on date,
  source_note text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  grace_until date,
  last_payment_applied_on date,
  autopay boolean default true not null,
  interest_day_count text default 'act365'::text not null
);

-- @@ 30 | loan_events
create table public.loan_events (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  event_date date not null,
  title text not null,
  amount_twd numeric(16,2) default 0 not null,
  note text,
  sort_order integer default 0 not null,
  created_by uuid,
  created_at timestamp with time zone default now() not null,
  loan_account_id uuid
);

-- @@ 30 | loan_schedule
create table public.loan_schedule (
  id bigint generated always as identity not null,
  loan_account_id uuid not null,
  due_date date not null,
  amount_twd numeric not null,
  note text,
  created_at timestamp with time zone default now() not null,
  entry_type text default 'payment'::text not null,
  actual_date date,
  balance_after_twd numeric,
  applied_at timestamp with time zone,
  applied_principal_twd numeric,
  applied_interest_twd numeric,
  applied_balance_twd numeric
);

-- @@ 30 | net_worth_history
create table public.net_worth_history (
  id uuid default gen_random_uuid() not null,
  household_id uuid not null,
  recorded_on date not null,
  net_worth_twd numeric(16,2) not null,
  source text default 'app'::text not null,
  created_by uuid,
  created_at timestamp with time zone default now() not null
);

-- @@ 30 | profiles
create table public.profiles (
  id uuid not null,
  display_name text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | properties
create table public.properties (
  id bigint generated always as identity not null,
  household_id uuid not null,
  key text not null,
  name text not null,
  label text,
  acquired_on date,
  total_price_wan numeric,
  parking_price_wan numeric default 0 not null,
  original_price_twd numeric,
  indoor_ping numeric default 0 not null,
  awning_ping numeric default 0 not null,
  balcony_ping numeric default 0 not null,
  common_ping numeric default 0 not null,
  parking_ping numeric default 0 not null,
  has_ledger boolean default false not null,
  sort_order integer default 0 not null,
  created_at timestamp with time zone default now() not null
);

-- @@ 30 | property_expenses
create table public.property_expenses (
  id bigint generated always as identity not null,
  household_id uuid not null,
  property_id bigint not null,
  category text not null,
  expense_date date not null,
  amount_twd numeric not null,
  item text not null,
  detail text,
  payer text,
  sort_order integer default 0 not null,
  created_by uuid default auth.uid(),
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- @@ 30 | tw_stock_names
create table public.tw_stock_names (
  code text not null,
  name text not null,
  updated_at timestamp with time zone default now() not null,
  board text default 'TPE'::text not null
);

-- @@ 30 | usd_transactions
create table public.usd_transactions (
  id bigint generated always as identity not null,
  household_id uuid not null,
  trade_date date not null,
  usd_amount numeric not null,
  rate numeric not null,
  twd_amount numeric not null,
  note text,
  created_at timestamp with time zone default now() not null,
  owner_scope text default 'husband'::text not null
);

-- @@ 35 | klfan_recon_coverage_id_seq
alter sequence public.klfan_recon_coverage_id_seq owned by public.klfan_recon_coverage.id;

-- @@ 40 | activity_log.activity_log_pkey
alter table public.activity_log add constraint activity_log_pkey PRIMARY KEY (id);

-- @@ 40 | cashflow_forecasts.cashflow_forecasts_pkey
alter table public.cashflow_forecasts add constraint cashflow_forecasts_pkey PRIMARY KEY (id);

-- @@ 40 | financial_items.financial_items_pkey
alter table public.financial_items add constraint financial_items_pkey PRIMARY KEY (id);

-- @@ 40 | financial_scope_history.financial_scope_history_pkey
alter table public.financial_scope_history add constraint financial_scope_history_pkey PRIMARY KEY (id);

-- @@ 40 | gold_transactions.gold_transactions_pkey
alter table public.gold_transactions add constraint gold_transactions_pkey PRIMARY KEY (id);

-- @@ 40 | health_checkups.health_checkups_pkey
alter table public.health_checkups add constraint health_checkups_pkey PRIMARY KEY (id);

-- @@ 40 | health_metrics.health_metrics_pkey
alter table public.health_metrics add constraint health_metrics_pkey PRIMARY KEY (id);

-- @@ 40 | household_invites.household_invites_pkey
alter table public.household_invites add constraint household_invites_pkey PRIMARY KEY (id);

-- @@ 40 | household_members.household_members_pkey
alter table public.household_members add constraint household_members_pkey PRIMARY KEY (household_id, user_id);

-- @@ 40 | household_settings.household_settings_pkey
alter table public.household_settings add constraint household_settings_pkey PRIMARY KEY (household_id);

-- @@ 40 | households.households_pkey
alter table public.households add constraint households_pkey PRIMARY KEY (id);

-- @@ 40 | klfan_fx_daily.klfan_fx_daily_pkey
alter table public.klfan_fx_daily add constraint klfan_fx_daily_pkey PRIMARY KEY (fx_date);

-- @@ 40 | klfan_quotes.klfan_quotes_pkey
alter table public.klfan_quotes add constraint klfan_quotes_pkey PRIMARY KEY (symbol);

-- @@ 40 | klfan_recon_coverage.klfan_recon_coverage_pkey
alter table public.klfan_recon_coverage add constraint klfan_recon_coverage_pkey PRIMARY KEY (id);

-- @@ 40 | klfan_stocks.klfan_stocks_pkey
alter table public.klfan_stocks add constraint klfan_stocks_pkey PRIMARY KEY (key);

-- @@ 40 | klfan_transactions.klfan_transactions_pkey
alter table public.klfan_transactions add constraint klfan_transactions_pkey PRIMARY KEY (id);

-- @@ 40 | ks_quote_cache.ks_quote_cache_pkey
alter table public.ks_quote_cache add constraint ks_quote_cache_pkey PRIMARY KEY (symbol);

-- @@ 40 | loan_accounts.loan_accounts_pkey
alter table public.loan_accounts add constraint loan_accounts_pkey PRIMARY KEY (id);

-- @@ 40 | loan_events.loan_events_pkey
alter table public.loan_events add constraint loan_events_pkey PRIMARY KEY (id);

-- @@ 40 | loan_schedule.loan_schedule_pkey
alter table public.loan_schedule add constraint loan_schedule_pkey PRIMARY KEY (id);

-- @@ 40 | net_worth_history.net_worth_history_pkey
alter table public.net_worth_history add constraint net_worth_history_pkey PRIMARY KEY (id);

-- @@ 40 | profiles.profiles_pkey
alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id);

-- @@ 40 | properties.properties_pkey
alter table public.properties add constraint properties_pkey PRIMARY KEY (id);

-- @@ 40 | property_expenses.property_expenses_pkey
alter table public.property_expenses add constraint property_expenses_pkey PRIMARY KEY (id);

-- @@ 40 | tw_stock_names.tw_stock_names_pkey
alter table public.tw_stock_names add constraint tw_stock_names_pkey PRIMARY KEY (code);

-- @@ 40 | usd_transactions.usd_transactions_pkey
alter table public.usd_transactions add constraint usd_transactions_pkey PRIMARY KEY (id);

-- @@ 41 | cashflow_forecasts.cashflow_forecasts_household_id_month_key
alter table public.cashflow_forecasts add constraint cashflow_forecasts_household_id_month_key UNIQUE (household_id, month);

-- @@ 41 | financial_scope_history.financial_scope_history_household_id_owner_scope_kind_recor_key
alter table public.financial_scope_history add constraint financial_scope_history_household_id_owner_scope_kind_recor_key UNIQUE (household_id, owner_scope, kind, recorded_on);

-- @@ 41 | gold_transactions.gold_transactions_household_id_source_key_key
alter table public.gold_transactions add constraint gold_transactions_household_id_source_key_key UNIQUE (household_id, source_key);

-- @@ 41 | health_checkups.health_checkups_household_id_owner_scope_checkup_year_key
alter table public.health_checkups add constraint health_checkups_household_id_owner_scope_checkup_year_key UNIQUE (household_id, owner_scope, checkup_year);

-- @@ 41 | health_metrics.health_metrics_checkup_id_metric_key_key
alter table public.health_metrics add constraint health_metrics_checkup_id_metric_key_key UNIQUE (checkup_id, metric_key);

-- @@ 41 | household_invites.household_invites_code_hash_key
alter table public.household_invites add constraint household_invites_code_hash_key UNIQUE (code_hash);

-- @@ 41 | loan_accounts.loan_accounts_financial_item_id_key
alter table public.loan_accounts add constraint loan_accounts_financial_item_id_key UNIQUE (financial_item_id);

-- @@ 41 | loan_accounts.loan_accounts_household_id_source_key_key
alter table public.loan_accounts add constraint loan_accounts_household_id_source_key_key UNIQUE (household_id, source_key);

-- @@ 41 | net_worth_history.net_worth_history_household_id_recorded_on_key
alter table public.net_worth_history add constraint net_worth_history_household_id_recorded_on_key UNIQUE (household_id, recorded_on);

-- @@ 41 | properties.properties_household_id_key_key
alter table public.properties add constraint properties_household_id_key_key UNIQUE (household_id, key);

-- @@ 42 | financial_items.financial_items_amount_nonnegative
alter table public.financial_items add constraint financial_items_amount_nonnegative CHECK ((amount_twd >= (0)::numeric));

-- @@ 42 | financial_items.financial_items_average_cost_check
alter table public.financial_items add constraint financial_items_average_cost_check CHECK (((average_cost IS NULL) OR (average_cost >= (0)::numeric)));

-- @@ 42 | financial_items.financial_items_market_check
alter table public.financial_items add constraint financial_items_market_check CHECK (((market IS NULL) OR (market = ANY (ARRAY['TW'::text, 'US'::text, 'FX'::text, 'MANUAL'::text, 'GOLD'::text]))));

-- @@ 42 | financial_items.financial_items_native_currency_check
alter table public.financial_items add constraint financial_items_native_currency_check CHECK (((native_currency IS NULL) OR (native_currency = ANY (ARRAY['TWD'::text, 'USD'::text, 'JPY'::text, 'EUR'::text]))));

-- @@ 42 | financial_items.financial_items_owner_scope_check
alter table public.financial_items add constraint financial_items_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['husband'::text, 'wife'::text])));

-- @@ 42 | financial_items.financial_items_quantity_check
alter table public.financial_items add constraint financial_items_quantity_check CHECK (((quantity IS NULL) OR (quantity >= (0)::numeric)));

-- @@ 42 | financial_items.financial_items_quote_source_check
alter table public.financial_items add constraint financial_items_quote_source_check CHECK ((quote_source = ANY (ARRAY['manual'::text, 'fugle'::text, 'twelve_data'::text])));

-- @@ 42 | financial_scope_history.financial_scope_history_kind_check
alter table public.financial_scope_history add constraint financial_scope_history_kind_check CHECK ((kind = ANY (ARRAY['asset'::text, 'liability'::text, 'net'::text])));

-- @@ 42 | financial_scope_history.financial_scope_history_owner_scope_check
alter table public.financial_scope_history add constraint financial_scope_history_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['husband'::text, 'wife'::text])));

-- @@ 42 | financial_scope_history.financial_scope_history_total_twd_check
alter table public.financial_scope_history add constraint financial_scope_history_total_twd_check CHECK ((total_twd >= (0)::numeric));

-- @@ 42 | gold_transactions.gold_transactions_cost_twd_check
alter table public.gold_transactions add constraint gold_transactions_cost_twd_check CHECK ((cost_twd > (0)::numeric));

-- @@ 42 | gold_transactions.gold_transactions_grams_check
alter table public.gold_transactions add constraint gold_transactions_grams_check CHECK ((grams > (0)::numeric));

-- @@ 42 | gold_transactions.gold_transactions_owner_scope_check
alter table public.gold_transactions add constraint gold_transactions_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['husband'::text, 'wife'::text])));

-- @@ 42 | gold_transactions.gold_transactions_valuation_premium_twd_check
alter table public.gold_transactions add constraint gold_transactions_valuation_premium_twd_check CHECK ((valuation_premium_twd >= (0)::numeric));

-- @@ 42 | gold_transactions.gold_transactions_workmanship_twd_check
alter table public.gold_transactions add constraint gold_transactions_workmanship_twd_check CHECK ((workmanship_twd >= (0)::numeric));

-- @@ 42 | health_checkups.health_checkups_checkup_year_check
alter table public.health_checkups add constraint health_checkups_checkup_year_check CHECK (((checkup_year >= 1900) AND (checkup_year <= 2200)));

-- @@ 42 | health_checkups.health_checkups_owner_scope_check
alter table public.health_checkups add constraint health_checkups_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['husband'::text, 'wife'::text])));

-- @@ 42 | health_metrics.health_metrics_check
alter table public.health_metrics add constraint health_metrics_check CHECK (((value_numeric IS NOT NULL) OR (value_text IS NOT NULL)));

-- @@ 42 | health_metrics.health_metrics_status_check
alter table public.health_metrics add constraint health_metrics_status_check CHECK ((status = ANY (ARRAY['normal'::text, 'low'::text, 'high'::text, 'watch'::text, 'positive'::text, 'info'::text])));

-- @@ 42 | household_invites.household_invites_check
alter table public.household_invites add constraint household_invites_check CHECK ((use_count <= max_uses));

-- @@ 42 | household_invites.household_invites_max_uses_check
alter table public.household_invites add constraint household_invites_max_uses_check CHECK (((max_uses >= 1) AND (max_uses <= 10)));

-- @@ 42 | household_invites.household_invites_use_count_check
alter table public.household_invites add constraint household_invites_use_count_check CHECK ((use_count >= 0));

-- @@ 42 | klfan_recon_coverage.klfan_recon_coverage_kind_check
alter table public.klfan_recon_coverage add constraint klfan_recon_coverage_kind_check CHECK ((kind = ANY (ARRAY['trade'::text, 'dividend'::text, 'all'::text])));

-- @@ 42 | klfan_recon_coverage.klfan_recon_coverage_period
alter table public.klfan_recon_coverage add constraint klfan_recon_coverage_period CHECK ((period_end >= period_start));

-- @@ 42 | klfan_recon_coverage.klfan_recon_coverage_status_check
alter table public.klfan_recon_coverage add constraint klfan_recon_coverage_status_check CHECK ((status = ANY (ARRAY['verified'::text, 'partial'::text, 'unverified'::text])));

-- @@ 42 | klfan_stocks.klfan_stocks_currency_check
alter table public.klfan_stocks add constraint klfan_stocks_currency_check CHECK ((currency = ANY (ARRAY['TWD'::text, 'USD'::text])));

-- @@ 42 | klfan_stocks.klfan_stocks_market_check
alter table public.klfan_stocks add constraint klfan_stocks_market_check CHECK ((market = ANY (ARRAY['台股'::text, '美股'::text])));

-- @@ 42 | klfan_stocks.klfan_stocks_owner_scope_check
alter table public.klfan_stocks add constraint klfan_stocks_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['husband'::text, 'wife'::text])));

-- @@ 42 | klfan_transactions.klfan_transactions_kind_check
alter table public.klfan_transactions add constraint klfan_transactions_kind_check CHECK ((kind = ANY (ARRAY['trade'::text, 'dividend'::text])));

-- @@ 42 | loan_accounts.loan_accounts_contractual_monthly_payment_twd_check
alter table public.loan_accounts add constraint loan_accounts_contractual_monthly_payment_twd_check CHECK (((contractual_monthly_payment_twd IS NULL) OR (contractual_monthly_payment_twd >= (0)::numeric)));

-- @@ 42 | loan_accounts.loan_accounts_interest_day_count_check
alter table public.loan_accounts add constraint loan_accounts_interest_day_count_check CHECK ((interest_day_count = ANY (ARRAY['act365'::text, 'month12'::text])));

-- @@ 42 | loan_accounts.loan_accounts_loan_type_check
alter table public.loan_accounts add constraint loan_accounts_loan_type_check CHECK ((loan_type = ANY (ARRAY['personal'::text, 'topup'::text, 'mortgage'::text, 'pledge'::text])));

-- @@ 42 | loan_accounts.loan_accounts_nominal_annual_rate_check
alter table public.loan_accounts add constraint loan_accounts_nominal_annual_rate_check CHECK (((nominal_annual_rate IS NULL) OR (nominal_annual_rate >= (0)::numeric)));

-- @@ 42 | loan_accounts.loan_accounts_original_principal_twd_check
alter table public.loan_accounts add constraint loan_accounts_original_principal_twd_check CHECK ((original_principal_twd >= (0)::numeric));

-- @@ 42 | loan_accounts.loan_accounts_owner_scope_check
alter table public.loan_accounts add constraint loan_accounts_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['husband'::text, 'wife'::text])));

-- @@ 42 | loan_accounts.loan_accounts_projected_total_repayment_twd_check
alter table public.loan_accounts add constraint loan_accounts_projected_total_repayment_twd_check CHECK (((projected_total_repayment_twd IS NULL) OR (projected_total_repayment_twd >= (0)::numeric)));

-- @@ 42 | loan_accounts.loan_accounts_status_check
alter table public.loan_accounts add constraint loan_accounts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'closed'::text])));

-- @@ 42 | loan_schedule.loan_schedule_entry_type_check
alter table public.loan_schedule add constraint loan_schedule_entry_type_check CHECK ((entry_type = ANY (ARRAY['disbursement'::text, 'fee'::text, 'payment'::text, 'adjustment'::text])));

-- @@ 42 | properties.properties_awning_ping_check
alter table public.properties add constraint properties_awning_ping_check CHECK ((awning_ping >= (0)::numeric));

-- @@ 42 | properties.properties_balcony_ping_check
alter table public.properties add constraint properties_balcony_ping_check CHECK ((balcony_ping >= (0)::numeric));

-- @@ 42 | properties.properties_common_ping_check
alter table public.properties add constraint properties_common_ping_check CHECK ((common_ping >= (0)::numeric));

-- @@ 42 | properties.properties_indoor_ping_check
alter table public.properties add constraint properties_indoor_ping_check CHECK ((indoor_ping >= (0)::numeric));

-- @@ 42 | properties.properties_original_price_twd_check
alter table public.properties add constraint properties_original_price_twd_check CHECK (((original_price_twd IS NULL) OR (original_price_twd >= (0)::numeric)));

-- @@ 42 | properties.properties_parking_ping_check
alter table public.properties add constraint properties_parking_ping_check CHECK ((parking_ping >= (0)::numeric));

-- @@ 42 | properties.properties_parking_price_wan_check
alter table public.properties add constraint properties_parking_price_wan_check CHECK ((parking_price_wan >= (0)::numeric));

-- @@ 42 | properties.properties_total_price_wan_check
alter table public.properties add constraint properties_total_price_wan_check CHECK (((total_price_wan IS NULL) OR (total_price_wan >= (0)::numeric)));

-- @@ 42 | property_expenses.property_expenses_category_check
alter table public.property_expenses add constraint property_expenses_category_check CHECK ((length(btrim(category)) > 0));

-- @@ 42 | property_expenses.property_expenses_item_check
alter table public.property_expenses add constraint property_expenses_item_check CHECK ((length(btrim(item)) > 0));

-- @@ 42 | tw_stock_names.tw_stock_names_board_check
alter table public.tw_stock_names add constraint tw_stock_names_board_check CHECK ((board = ANY (ARRAY['TPE'::text, 'TWO'::text])));

-- @@ 42 | usd_transactions.usd_transactions_direction
alter table public.usd_transactions add constraint usd_transactions_direction CHECK ((sign(usd_amount) = (- sign(twd_amount))));

-- @@ 42 | usd_transactions.usd_transactions_owner_scope_check
alter table public.usd_transactions add constraint usd_transactions_owner_scope_check CHECK ((owner_scope = ANY (ARRAY['husband'::text, 'wife'::text])));

-- @@ 42 | usd_transactions.usd_transactions_rate_check
alter table public.usd_transactions add constraint usd_transactions_rate_check CHECK ((rate > (0)::numeric));

-- @@ 42 | usd_transactions.usd_transactions_twd_amount_check
alter table public.usd_transactions add constraint usd_transactions_twd_amount_check CHECK ((twd_amount <> (0)::numeric));

-- @@ 42 | usd_transactions.usd_transactions_usd_amount_check
alter table public.usd_transactions add constraint usd_transactions_usd_amount_check CHECK ((usd_amount <> (0)::numeric));

-- @@ 50 | activity_log_household_created_idx
CREATE INDEX activity_log_household_created_idx ON public.activity_log USING btree (household_id, created_at DESC);

-- @@ 50 | financial_items_household_category_idx
CREATE INDEX financial_items_household_category_idx ON public.financial_items USING btree (household_id, category);

-- @@ 50 | financial_items_household_kind_idx
CREATE INDEX financial_items_household_kind_idx ON public.financial_items USING btree (household_id, kind);

-- @@ 50 | financial_items_portfolio_stock_key_idx
CREATE INDEX financial_items_portfolio_stock_key_idx ON public.financial_items USING btree (portfolio_stock_key) WHERE (portfolio_stock_key IS NOT NULL);

-- @@ 50 | financial_items_portfolio_stock_unique
CREATE UNIQUE INDEX financial_items_portfolio_stock_unique ON public.financial_items USING btree (household_id, portfolio_stock_key) WHERE (portfolio_stock_key IS NOT NULL);

-- @@ 50 | financial_scope_history_lookup_idx
CREATE INDEX financial_scope_history_lookup_idx ON public.financial_scope_history USING btree (household_id, owner_scope, kind, recorded_on);

-- @@ 50 | gold_transactions_household_owner_date_idx
CREATE INDEX gold_transactions_household_owner_date_idx ON public.gold_transactions USING btree (household_id, owner_scope, trade_date, id);

-- @@ 50 | health_checkups_created_by_idx
CREATE INDEX health_checkups_created_by_idx ON public.health_checkups USING btree (created_by);

-- @@ 50 | health_checkups_household_owner_year_idx
CREATE INDEX health_checkups_household_owner_year_idx ON public.health_checkups USING btree (household_id, owner_scope, checkup_year DESC);

-- @@ 50 | health_metrics_checkup_sort_idx
CREATE INDEX health_metrics_checkup_sort_idx ON public.health_metrics USING btree (checkup_id, sort_order, metric_key);

-- @@ 50 | household_members_user_id_idx
CREATE INDEX household_members_user_id_idx ON public.household_members USING btree (user_id);

-- @@ 50 | klfan_recon_coverage_lookup
CREATE INDEX klfan_recon_coverage_lookup ON public.klfan_recon_coverage USING btree (household_id, broker, asset_class, period_start);

-- @@ 50 | klfan_stocks_household_idx
CREATE INDEX klfan_stocks_household_idx ON public.klfan_stocks USING btree (household_id);

-- @@ 50 | klfan_transactions_stock_date_idx
CREATE INDEX klfan_transactions_stock_date_idx ON public.klfan_transactions USING btree (stock_key, tx_date DESC, id DESC);

-- @@ 50 | klfan_tx_date_idx
CREATE INDEX klfan_tx_date_idx ON public.klfan_transactions USING btree (tx_date);

-- @@ 50 | klfan_tx_stock_idx
CREATE INDEX klfan_tx_stock_idx ON public.klfan_transactions USING btree (stock_key);

-- @@ 50 | loan_accounts_created_by_idx
CREATE INDEX loan_accounts_created_by_idx ON public.loan_accounts USING btree (created_by);

-- @@ 50 | loan_accounts_household_idx
CREATE INDEX loan_accounts_household_idx ON public.loan_accounts USING btree (household_id);

-- @@ 50 | loan_accounts_owner_status_idx
CREATE INDEX loan_accounts_owner_status_idx ON public.loan_accounts USING btree (household_id, owner_scope, status);

-- @@ 50 | loan_accounts_updated_by_idx
CREATE INDEX loan_accounts_updated_by_idx ON public.loan_accounts USING btree (updated_by);

-- @@ 50 | loan_events_account_idx
CREATE INDEX loan_events_account_idx ON public.loan_events USING btree (loan_account_id);

-- @@ 50 | loan_events_household_idx
CREATE INDEX loan_events_household_idx ON public.loan_events USING btree (household_id);

-- @@ 50 | loan_schedule_account_date_idx
CREATE INDEX loan_schedule_account_date_idx ON public.loan_schedule USING btree (loan_account_id, due_date, id);

-- @@ 50 | loan_schedule_pending_idx
CREATE INDEX loan_schedule_pending_idx ON public.loan_schedule USING btree (loan_account_id, due_date) WHERE (applied_at IS NULL);

-- @@ 50 | property_expenses_household_property_idx
CREATE INDEX property_expenses_household_property_idx ON public.property_expenses USING btree (household_id, property_id, expense_date, id);

-- @@ 50 | tw_stock_names_name_idx
CREATE INDEX tw_stock_names_name_idx ON public.tw_stock_names USING btree (name);

-- @@ 50 | usd_transactions_household_date_idx
CREATE INDEX usd_transactions_household_date_idx ON public.usd_transactions USING btree (household_id, trade_date, id);

-- @@ 50 | usd_transactions_household_owner_idx
CREATE INDEX usd_transactions_household_owner_idx ON public.usd_transactions USING btree (household_id, owner_scope, trade_date, id);

-- @@ 55 | activity_log.activity_log_household_id_fkey
alter table public.activity_log add constraint activity_log_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | activity_log.activity_log_user_id_fkey
alter table public.activity_log add constraint activity_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | cashflow_forecasts.cashflow_forecasts_household_id_fkey
alter table public.cashflow_forecasts add constraint cashflow_forecasts_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | cashflow_forecasts.cashflow_forecasts_updated_by_fkey
alter table public.cashflow_forecasts add constraint cashflow_forecasts_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | financial_items.financial_items_created_by_fkey
alter table public.financial_items add constraint financial_items_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | financial_items.financial_items_household_id_fkey
alter table public.financial_items add constraint financial_items_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | financial_items.financial_items_portfolio_stock_key_fkey
alter table public.financial_items add constraint financial_items_portfolio_stock_key_fkey FOREIGN KEY (portfolio_stock_key) REFERENCES klfan_stocks(key) ON UPDATE CASCADE ON DELETE SET NULL;

-- @@ 55 | financial_items.financial_items_updated_by_fkey
alter table public.financial_items add constraint financial_items_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | financial_scope_history.financial_scope_history_household_id_fkey
alter table public.financial_scope_history add constraint financial_scope_history_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | gold_transactions.gold_transactions_household_id_fkey
alter table public.gold_transactions add constraint gold_transactions_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | health_checkups.health_checkups_created_by_fkey
alter table public.health_checkups add constraint health_checkups_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);

-- @@ 55 | health_checkups.health_checkups_household_id_fkey
alter table public.health_checkups add constraint health_checkups_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | health_metrics.health_metrics_checkup_id_fkey
alter table public.health_metrics add constraint health_metrics_checkup_id_fkey FOREIGN KEY (checkup_id) REFERENCES health_checkups(id) ON DELETE CASCADE;

-- @@ 55 | household_invites.household_invites_created_by_fkey
alter table public.household_invites add constraint household_invites_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | household_invites.household_invites_household_id_fkey
alter table public.household_invites add constraint household_invites_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | household_members.household_members_household_id_fkey
alter table public.household_members add constraint household_members_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | household_members.household_members_user_id_fkey
alter table public.household_members add constraint household_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- @@ 55 | household_settings.household_settings_household_id_fkey
alter table public.household_settings add constraint household_settings_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | household_settings.household_settings_updated_by_fkey
alter table public.household_settings add constraint household_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | households.households_created_by_fkey
alter table public.households add constraint households_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | klfan_recon_coverage.klfan_recon_coverage_household_id_fkey
alter table public.klfan_recon_coverage add constraint klfan_recon_coverage_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | klfan_stocks.klfan_stocks_household_id_fkey
alter table public.klfan_stocks add constraint klfan_stocks_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | klfan_transactions.klfan_transactions_stock_key_fkey
alter table public.klfan_transactions add constraint klfan_transactions_stock_key_fkey FOREIGN KEY (stock_key) REFERENCES klfan_stocks(key) ON DELETE CASCADE;

-- @@ 55 | loan_accounts.loan_accounts_created_by_fkey
alter table public.loan_accounts add constraint loan_accounts_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | loan_accounts.loan_accounts_financial_item_id_fkey
alter table public.loan_accounts add constraint loan_accounts_financial_item_id_fkey FOREIGN KEY (financial_item_id) REFERENCES financial_items(id) ON DELETE SET NULL;

-- @@ 55 | loan_accounts.loan_accounts_household_id_fkey
alter table public.loan_accounts add constraint loan_accounts_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | loan_accounts.loan_accounts_updated_by_fkey
alter table public.loan_accounts add constraint loan_accounts_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | loan_events.loan_events_created_by_fkey
alter table public.loan_events add constraint loan_events_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | loan_events.loan_events_household_id_fkey
alter table public.loan_events add constraint loan_events_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | loan_events.loan_events_loan_account_id_fkey
alter table public.loan_events add constraint loan_events_loan_account_id_fkey FOREIGN KEY (loan_account_id) REFERENCES loan_accounts(id) ON DELETE SET NULL;

-- @@ 55 | loan_schedule.loan_schedule_loan_account_id_fkey
alter table public.loan_schedule add constraint loan_schedule_loan_account_id_fkey FOREIGN KEY (loan_account_id) REFERENCES loan_accounts(id) ON DELETE CASCADE;

-- @@ 55 | net_worth_history.net_worth_history_created_by_fkey
alter table public.net_worth_history add constraint net_worth_history_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

-- @@ 55 | net_worth_history.net_worth_history_household_id_fkey
alter table public.net_worth_history add constraint net_worth_history_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | profiles.profiles_id_fkey
alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- @@ 55 | properties.properties_household_id_fkey
alter table public.properties add constraint properties_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | property_expenses.property_expenses_household_id_fkey
alter table public.property_expenses add constraint property_expenses_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 55 | property_expenses.property_expenses_property_id_fkey
alter table public.property_expenses add constraint property_expenses_property_id_fkey FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE;

-- @@ 55 | usd_transactions.usd_transactions_household_id_fkey
alter table public.usd_transactions add constraint usd_transactions_household_id_fkey FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE CASCADE;

-- @@ 60 | apply_due_loan_payments()
CREATE OR REPLACE FUNCTION public.apply_due_loan_payments()
 RETURNS TABLE(loan_account_id uuid, loan_name text, due_date date, principal_twd numeric, interest_twd numeric, balance_twd numeric)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  today date := (now() at time zone 'Asia/Taipei')::date;
  acct record;
  pay_row record;
  bal numeric;
  prev date;
  days integer;
  interest numeric;
  principal numeric;
begin
  for acct in
    select la.id, la.name, la.start_date, la.maturity_date, la.grace_until,
           la.interest_day_count as day_count,
           coalesce(fi.interest_rate, la.nominal_annual_rate, 0)::numeric as rate,
           fi.id as item_id,
           fi.amount_twd::numeric as balance,
           coalesce(la.last_payment_applied_on, la.start_date) as last_due
    from public.loan_accounts la
    join public.financial_items fi on fi.id = la.financial_item_id
    where la.status = 'active'
      and la.autopay
      and fi.kind = 'liability'
    order by la.id
  loop
    perform 1 from public.loan_accounts where id = acct.id for update;

    bal := acct.balance;
    prev := acct.last_due;

    for pay_row in
      select s.id, s.due_date as on_date, abs(s.amount_twd)::numeric as pay
      from public.loan_schedule s
      where s.loan_account_id = acct.id
        and s.entry_type = 'payment'
        and s.due_date <= today
        and s.applied_at is null
      order by s.due_date, s.id
    loop
      update public.loan_schedule
      set applied_at = now()
      where id = pay_row.id
        and applied_at is null;
      if not found then
        continue;
      end if;

      days := greatest(0, pay_row.on_date - prev);
      interest := greatest(0, case acct.day_count
        when 'month12' then round(bal * acct.rate / 100 / 12)
        else round(bal * acct.rate / 100 * days / 365.0)
      end);

      if acct.grace_until is not null and pay_row.on_date <= acct.grace_until then
        principal := 0;
      else
        principal := greatest(0, round(pay_row.pay - interest));
      end if;

      principal := least(principal, bal);
      bal := bal - principal;

      update public.loan_schedule
      set applied_principal_twd = principal,
          applied_interest_twd = interest,
          applied_balance_twd = bal
      where id = pay_row.id;

      prev := greatest(prev, pay_row.on_date);
      loan_account_id := acct.id;
      loan_name := acct.name;
      due_date := pay_row.on_date;
      principal_twd := principal;
      interest_twd := interest;
      balance_twd := bal;
      return next;
    end loop;

    if prev <> acct.last_due then
      update public.financial_items
      set amount_twd = bal,
          updated_at = now()
      where id = acct.item_id;

      update public.loan_accounts
      set last_payment_applied_on = prev,
          updated_at = now()
      where id = acct.id;
    end if;

    if bal <= 0
       and not exists (
         select 1
         from public.loan_schedule s
         where s.loan_account_id = acct.id
           and s.entry_type = 'payment'
           and s.applied_at is null
       ) then
      update public.financial_items
      set amount_twd = 0,
          updated_at = now()
      where id = acct.item_id;

      update public.loan_accounts
      set status = 'closed',
          closed_on = coalesce(prev, acct.maturity_date, today),
          autopay = false,
          last_payment_applied_on = coalesce(prev, acct.last_due),
          updated_at = now()
      where id = acct.id
        and status = 'active';
    end if;
  end loop;
end
$function$
;

-- @@ 60 | capture_financial_scope_history()
CREATE OR REPLACE FUNCTION public.capture_financial_scope_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  snapshot_date date := (timezone('Asia/Taipei', now()))::date;
begin
  if tg_op = 'DELETE'
     or (tg_op = 'UPDATE' and (old.owner_scope, old.kind) is distinct from (new.owner_scope, new.kind)) then
    insert into public.financial_scope_history
      (household_id, owner_scope, kind, total_twd, recorded_on, source)
    select old.household_id, old.owner_scope, old.kind, coalesce(sum(fi.amount_twd), 0),
           snapshot_date, 'app-auto'
    from public.financial_items fi
    where fi.household_id = old.household_id
      and fi.owner_scope = old.owner_scope
      and fi.kind::text = old.kind::text
    on conflict (household_id, owner_scope, kind, recorded_on)
    do update set total_twd = excluded.total_twd, source = excluded.source;
  end if;

  if tg_op <> 'DELETE' then
    insert into public.financial_scope_history
      (household_id, owner_scope, kind, total_twd, recorded_on, source)
    select new.household_id, new.owner_scope, new.kind::text, coalesce(sum(fi.amount_twd), 0),
           snapshot_date, 'app-auto'
    from public.financial_items fi
    where fi.household_id = new.household_id
      and fi.owner_scope = new.owner_scope
      and fi.kind::text = new.kind::text
    on conflict (household_id, owner_scope, kind, recorded_on)
    do update set total_twd = excluded.total_twd, source = excluded.source;
  end if;

  return coalesce(new, old);
end;
$function$
;

-- @@ 60 | create_household_invite(uuid)
CREATE OR REPLACE FUNCTION public.create_household_invite(target_household uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  raw_code text;
begin
  if uid is null then raise exception 'authentication required'; end if;
  if not exists (
    select 1 from public.household_members hm
    where hm.household_id = target_household and hm.user_id = uid and hm.role = 'owner'
  ) then
    raise exception 'owner access required';
  end if;

  raw_code := 'KS-' || encode(gen_random_bytes(18), 'hex');
  insert into public.household_invites(household_id, code_hash, max_uses, use_count, expires_at, created_by)
  values (target_household, encode(digest(raw_code, 'sha256'), 'hex'), 1, 0, now() + interval '30 days', uid);
  return raw_code;
end;
$function$
;

-- @@ 60 | join_household_by_code(text)
CREATE OR REPLACE FUNCTION public.join_household_by_code(raw_code text)
 RETURNS TABLE(household_id uuid, member_role member_role)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  inv public.household_invites%rowtype;
  assigned_role public.member_role;
begin
  if uid is null then raise exception 'authentication required'; end if;
  if raw_code is null or length(trim(raw_code)) < 12 then raise exception 'invalid invite code'; end if;

  select * into inv
  from public.household_invites
  where code_hash = encode(extensions.digest(trim(raw_code), 'sha256'), 'hex')
    and expires_at > now()
    and use_count < max_uses
  for update;

  if not found then raise exception 'invite code invalid or expired'; end if;

  select hm.role into assigned_role
  from public.household_members hm
  where hm.household_id = inv.household_id and hm.user_id = uid;

  if assigned_role is not null then
    return query select inv.household_id, assigned_role;
    return;
  end if;

  if exists (
    select 1 from public.household_members hm
    where hm.household_id = inv.household_id
  ) then
    assigned_role := 'member';
  else
    assigned_role := 'owner';
  end if;

  insert into public.household_members(household_id, user_id, role)
  values (inv.household_id, uid, assigned_role);

  if assigned_role = 'owner' then
    update public.households
    set created_by = coalesce(created_by, uid), updated_at = now()
    where id = inv.household_id;
  end if;

  update public.household_invites
  set use_count = use_count + 1
  where id = inv.id;

  return query select inv.household_id, assigned_role;
end;
$function$
;

-- @@ 60 | klfan_bootstrap()
CREATE OR REPLACE FUNCTION public.klfan_bootstrap()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
with keys as (
  select key, (row_number() over (order by key)) - 1 as i from klfan_stocks
),
base as (
  select t.id, t.stock_key, t.tx_date, t.amount, t.shares,
         coalesce(t.bank,'') as bank, t.kind, coalesce(t.note,'') as note,
         round(case when s.currency = 'USD' then t.amount * coalesce(
           (select f.rate from klfan_fx_daily f where f.fx_date <= t.tx_date order by f.fx_date desc limit 1),
           (select f2.rate from klfan_fx_daily f2 order by f2.fx_date desc limit 1))
         else t.amount end, 4) as tw
  from klfan_transactions t join klfan_stocks s on s.key = t.stock_key
),
banks as (select bank, (row_number() over (order by bank)) - 1 as i from (select distinct bank from base) x),
notes as (select note, (row_number() over (order by note)) - 1 as i from (select distinct note from base) y),
kinds as (select kind, (row_number() over (order by kind)) - 1 as i from (select distinct kind from base) z)
select jsonb_build_object(
  's', (select coalesce(jsonb_agg(jsonb_build_array(key, display, market, currency, symbol, manual_price, owner_scope) order by key), '[]'::jsonb) from klfan_stocks),
  'q', (select coalesce(jsonb_agg(jsonb_build_array(symbol, price, currency, source, quoted_at,
          extract(epoch from updated_at) * 1000) order by symbol), '[]'::jsonb) from klfan_quotes),
  't', (select coalesce(jsonb_agg(jsonb_build_array(
          b.id, k.i, b.tx_date::text, round(b.amount, 4), trim_scale(round(b.shares, 6)),
          bk.i, kd.i, nt.i, trim_scale(b.tw)) order by b.id), '[]'::jsonb)
        from base b
        join keys  k  on k.key   = b.stock_key
        join banks bk on bk.bank = b.bank
        join notes nt on nt.note = b.note
        join kinds kd on kd.kind = b.kind),
  'd', jsonb_build_object(
        'banks', (select coalesce(jsonb_agg(bank order by i), '[]'::jsonb) from banks),
        'notes', (select coalesce(jsonb_agg(note order by i), '[]'::jsonb) from notes),
        'kinds', (select coalesce(jsonb_agg(kind order by i), '[]'::jsonb) from kinds)),
  'n', (select count(*) from base)
);
$function$
;

-- @@ 60 | klfan_twse_names()
CREATE OR REPLACE FUNCTION public.klfan_twse_names()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  resp extensions.http_response;
  anon_key text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdieHNud3Fiam1nZmlrcGJseW90Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc3MTczMzEsImV4cCI6MjEwMzI5MzMzMX0.bLBUY_-MkHt8Z2Wd9HIPXLk4Tok-ncIFJBMnhlMpV1w';
begin
  -- ISIN 總表是幾百 KB 的 Big5 HTML，預設 5 秒不夠。
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '120');

  select * into resp from extensions.http((
    'POST',
    'https://gbxsnwqbjmgfikpblyot.supabase.co/functions/v1/refresh-klfan-quotes',
    array[extensions.http_header('Authorization', 'Bearer ' || anon_key)],
    'application/json',
    '{"mode":"twse-names"}'
  )::extensions.http_request);

  if resp.status <> 200 then
    return jsonb_build_object('error', 'edge_function_' || resp.status,
                              'detail', left(coalesce(resp.content, ''), 500));
  end if;
  return resp.content::jsonb;
exception when others then
  return jsonb_build_object('error', 'names_failed', 'detail', sqlerrm);
end;
$function$
;

-- @@ 60 | private.audit_row_change()
CREATE OR REPLACE FUNCTION private.audit_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid;
  hid uuid;
  eid uuid;
  details jsonb;
begin
  uid := auth.uid();
  if uid is null then return coalesce(new, old); end if;
  hid := coalesce(new.household_id, old.household_id);
  eid := coalesce(new.id, old.id);
  details := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.activity_log(household_id, user_id, entity_type, entity_id, action, payload)
  values (hid, uid, tg_table_name, eid, lower(tg_op), details);
  return coalesce(new, old);
end;
$function$
;

-- @@ 60 | private.refresh_net_worth_history()
CREATE OR REPLACE FUNCTION private.refresh_net_worth_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  hid uuid;
  current_net numeric(16,2);
  local_day date;
begin
  hid := coalesce(new.household_id, old.household_id);
  local_day := (now() at time zone 'Asia/Taipei')::date;

  select coalesce(sum(case when kind = 'asset' then amount_twd else -amount_twd end), 0)
    into current_net
  from public.financial_items
  where household_id = hid;

  insert into public.net_worth_history(household_id, recorded_on, net_worth_twd, source, created_by)
  values (hid, local_day, current_net, 'app-auto', auth.uid())
  on conflict (household_id, recorded_on)
  do update set net_worth_twd = excluded.net_worth_twd, source = excluded.source;

  return coalesce(new, old);
end;
$function$
;

-- @@ 60 | refresh_klfan_quotes()
CREATE OR REPLACE FUNCTION public.refresh_klfan_quotes()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  resp extensions.http_response;
  anon_key text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdieHNud3Fiam1nZmlrcGJseW90Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc3MTczMzEsImV4cCI6MjEwMzI5MzMzMX0.bLBUY_-MkHt8Z2Wd9HIPXLk4Tok-ncIFJBMnhlMpV1w';
  body jsonb;
begin
  -- 逐檔打 Fugle，預設 5 秒不夠。
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '50');

  select * into resp from extensions.http((
    'POST',
    'https://gbxsnwqbjmgfikpblyot.supabase.co/functions/v1/refresh-klfan-quotes',
    array[extensions.http_header('Authorization', 'Bearer ' || anon_key)],
    'application/json',
    '{}'
  )::extensions.http_request);

  if resp.status <> 200 then
    return jsonb_build_object(
      'error', 'edge_function_' || resp.status,
      'detail', left(coalesce(resp.content, ''), 500)
    );
  end if;

  body := resp.content::jsonb;

  -- 把抓完的報價一併帶回，前端就不必再發一次查詢。
  return body || jsonb_build_object('quotes', (
    select coalesce(jsonb_agg(jsonb_build_array(symbol, price, currency, source, quoted_at,
             extract(epoch from updated_at) * 1000) order by symbol), '[]'::jsonb)
    from klfan_quotes));
exception when others then
  return jsonb_build_object('error', 'refresh_failed', 'detail', sqlerrm);
end;
$function$
;

-- @@ 60 | refresh_tw_stock_names()
CREATE OR REPLACE FUNCTION public.refresh_tw_stock_names()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  listed jsonb;
  otc    jsonb;
  written integer;
begin
  select content::jsonb into listed
  from extensions.http_get('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');

  insert into public.tw_stock_names (code, name, board, updated_at)
  select r->>'Code', r->>'Name', 'TPE', now()
  from jsonb_array_elements(listed) r
  where coalesce(r->>'Code', '') <> '' and coalesce(r->>'Name', '') <> ''
  on conflict (code) do update
    set name = excluded.name, board = excluded.board, updated_at = excluded.updated_at;
  get diagnostics written = row_count;

  select content::jsonb into otc
  from extensions.http_get('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');

  insert into public.tw_stock_names (code, name, board, updated_at)
  select r->>'SecuritiesCompanyCode', r->>'CompanyName', 'TWO', now()
  from jsonb_array_elements(otc) r
  where coalesce(r->>'SecuritiesCompanyCode', '') <> '' and coalesce(r->>'CompanyName', '') <> ''
  on conflict (code) do update
    set name = excluded.name, board = excluded.board, updated_at = excluded.updated_at;

  return written + (select count(*) from jsonb_array_elements(otc));
end;
$function$
;

-- @@ 60 | rls_auto_enable()
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
;

-- @@ 60 | sync_klfan_after_fx()
CREATE OR REPLACE FUNCTION public.sync_klfan_after_fx()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare stock_key text;
begin
  for stock_key in select key from public.klfan_stocks where currency = 'USD'
  loop perform public.sync_klfan_financial_item(stock_key); end loop;
  return new;
end;
$function$
;

-- @@ 60 | sync_klfan_after_quote()
CREATE OR REPLACE FUNCTION public.sync_klfan_after_quote()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare stock_key text;
begin
  for stock_key in select key from public.klfan_stocks where upper(symbol) = upper(new.symbol)
  loop perform public.sync_klfan_financial_item(stock_key); end loop;
  return new;
end;
$function$
;

-- @@ 60 | sync_klfan_after_transaction()
CREATE OR REPLACE FUNCTION public.sync_klfan_after_transaction()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.sync_klfan_financial_item(coalesce(new.stock_key, old.stock_key));
  if tg_op = 'UPDATE' and old.stock_key is distinct from new.stock_key then
    perform public.sync_klfan_financial_item(old.stock_key);
  end if;
  return coalesce(new, old);
end;
$function$
;

-- @@ 60 | sync_klfan_financial_item(text)
CREATE OR REPLACE FUNCTION public.sync_klfan_financial_item(target_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  stock_row public.klfan_stocks%rowtype;
  share_total numeric;
  quote_price numeric;
  usd_rate numeric;
  value_twd numeric;
  bare_symbol text;
  market_code text;
begin
  select * into stock_row from public.klfan_stocks where key = target_key;
  if not found then return; end if;
  select coalesce(sum(shares), 0) into share_total
    from public.klfan_transactions where stock_key = target_key;
  select coalesce(q.price, stock_row.manual_price, 0) into quote_price
    from (select 1) seed
    left join public.klfan_quotes q on upper(q.symbol) = upper(stock_row.symbol)
    limit 1;
  select coalesce((select rate from public.klfan_fx_daily order by fx_date desc limit 1), 0)
    into usd_rate;
  value_twd := greatest(0, share_total) * greatest(0, quote_price)
    * case when stock_row.currency = 'USD' then usd_rate else 1 end;
  bare_symbol := regexp_replace(upper(coalesce(stock_row.symbol, stock_row.key)), '^[A-Z0-9]+:', '');
  market_code := case when stock_row.market = '美股' then 'US' else 'TW' end;

  if abs(share_total) > 0.0000001 or exists (
    select 1 from public.financial_items where portfolio_stock_key = target_key
  ) then
    insert into public.financial_items (
      household_id, owner_scope, kind, category, name, amount_twd,
      symbol, market, quantity, quote_currency, quote_source, fx_rate_twd,
      portfolio_stock_key, created_by, updated_by, updated_at
    ) values (
      stock_row.household_id, stock_row.owner_scope, 'asset',
      case when market_code = 'US' then '美股' else '台股' end,
      stock_row.display, value_twd, bare_symbol, market_code, greatest(0, share_total),
      stock_row.currency, case when market_code = 'US' then 'twelve_data' else 'fugle' end,
      case when market_code = 'US' then usd_rate else 1 end,
      target_key, auth.uid(), auth.uid(), now()
    )
    on conflict (household_id, portfolio_stock_key) where portfolio_stock_key is not null
    do update set
      owner_scope = excluded.owner_scope, category = excluded.category, name = excluded.name,
      amount_twd = excluded.amount_twd, symbol = excluded.symbol, market = excluded.market,
      quantity = excluded.quantity, quote_currency = excluded.quote_currency,
      quote_source = excluded.quote_source, fx_rate_twd = excluded.fx_rate_twd,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  end if;
end;
$function$
;

-- @@ 65 | klfan_live_symbols
create view public.klfan_live_symbols with (security_invoker=true) as
 SELECT s.symbol
   FROM klfan_stocks s
     JOIN klfan_transactions t ON t.stock_key = s.key
  WHERE COALESCE(s.symbol, ''::text) <> ''::text
  GROUP BY s.symbol
 HAVING sum(t.shares) > 0.000001;

-- @@ 70 | cashflow_forecasts.audit_cashflow_forecasts
CREATE TRIGGER audit_cashflow_forecasts AFTER INSERT OR DELETE OR UPDATE ON cashflow_forecasts FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- @@ 70 | financial_items.audit_financial_items
CREATE TRIGGER audit_financial_items AFTER INSERT OR DELETE OR UPDATE ON financial_items FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- @@ 70 | klfan_fx_daily.klfan_fx_sync_financial
CREATE TRIGGER klfan_fx_sync_financial AFTER INSERT OR UPDATE OF rate ON klfan_fx_daily FOR EACH ROW EXECUTE FUNCTION sync_klfan_after_fx();

-- @@ 70 | klfan_quotes.klfan_quotes_sync_financial
CREATE TRIGGER klfan_quotes_sync_financial AFTER INSERT OR UPDATE OF price ON klfan_quotes FOR EACH ROW EXECUTE FUNCTION sync_klfan_after_quote();

-- @@ 70 | klfan_transactions.klfan_transactions_sync_financial
CREATE TRIGGER klfan_transactions_sync_financial AFTER INSERT OR DELETE OR UPDATE ON klfan_transactions FOR EACH ROW EXECUTE FUNCTION sync_klfan_after_transaction();

-- @@ 75 | activity_log
alter table public.activity_log enable row level security;

-- @@ 75 | cashflow_forecasts
alter table public.cashflow_forecasts enable row level security;

-- @@ 75 | financial_items
alter table public.financial_items enable row level security;

-- @@ 75 | financial_scope_history
alter table public.financial_scope_history enable row level security;

-- @@ 75 | gold_transactions
alter table public.gold_transactions enable row level security;

-- @@ 75 | health_checkups
alter table public.health_checkups enable row level security;

-- @@ 75 | health_metrics
alter table public.health_metrics enable row level security;

-- @@ 75 | household_invites
alter table public.household_invites enable row level security;

-- @@ 75 | household_members
alter table public.household_members enable row level security;

-- @@ 75 | household_settings
alter table public.household_settings enable row level security;

-- @@ 75 | households
alter table public.households enable row level security;

-- @@ 75 | klfan_fx_daily
alter table public.klfan_fx_daily enable row level security;

-- @@ 75 | klfan_quotes
alter table public.klfan_quotes enable row level security;

-- @@ 75 | klfan_recon_coverage
alter table public.klfan_recon_coverage enable row level security;

-- @@ 75 | klfan_stocks
alter table public.klfan_stocks enable row level security;

-- @@ 75 | klfan_transactions
alter table public.klfan_transactions enable row level security;

-- @@ 75 | ks_quote_cache
alter table public.ks_quote_cache enable row level security;

-- @@ 75 | loan_accounts
alter table public.loan_accounts enable row level security;

-- @@ 75 | loan_events
alter table public.loan_events enable row level security;

-- @@ 75 | loan_schedule
alter table public.loan_schedule enable row level security;

-- @@ 75 | net_worth_history
alter table public.net_worth_history enable row level security;

-- @@ 75 | profiles
alter table public.profiles enable row level security;

-- @@ 75 | properties
alter table public.properties enable row level security;

-- @@ 75 | property_expenses
alter table public.property_expenses enable row level security;

-- @@ 75 | tw_stock_names
alter table public.tw_stock_names enable row level security;

-- @@ 75 | usd_transactions
alter table public.usd_transactions enable row level security;

-- @@ 76 | activity_log.activity_member_select
create policy activity_member_select on public.activity_log as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = activity_log.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | cashflow_forecasts.cashflow_member_all
create policy cashflow_member_all on public.cashflow_forecasts as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = cashflow_forecasts.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = cashflow_forecasts.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | financial_items.financial_items_member_delete
create policy financial_items_member_delete on public.financial_items as permissive for delete to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = financial_items.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | financial_items.financial_items_member_insert
create policy financial_items_member_insert on public.financial_items as permissive for insert to authenticated
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = financial_items.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | financial_items.financial_items_member_select
create policy financial_items_member_select on public.financial_items as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = financial_items.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | financial_items.financial_items_member_update
create policy financial_items_member_update on public.financial_items as permissive for update to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = financial_items.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = financial_items.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | financial_scope_history.financial_scope_history_member_insert
create policy financial_scope_history_member_insert on public.financial_scope_history as permissive for insert to authenticated
  with check ((household_id IN ( SELECT hm.household_id
   FROM household_members hm
  WHERE (hm.user_id = ( SELECT auth.uid() AS uid)))));

-- @@ 76 | financial_scope_history.financial_scope_history_member_select
create policy financial_scope_history_member_select on public.financial_scope_history as permissive for select to authenticated
  using ((household_id IN ( SELECT hm.household_id
   FROM household_members hm
  WHERE (hm.user_id = ( SELECT auth.uid() AS uid)))));

-- @@ 76 | financial_scope_history.financial_scope_history_member_update
create policy financial_scope_history_member_update on public.financial_scope_history as permissive for update to authenticated
  using ((household_id IN ( SELECT hm.household_id
   FROM household_members hm
  WHERE (hm.user_id = ( SELECT auth.uid() AS uid)))))
  with check ((household_id IN ( SELECT hm.household_id
   FROM household_members hm
  WHERE (hm.user_id = ( SELECT auth.uid() AS uid)))));

-- @@ 76 | gold_transactions.gold_transactions_member_all
create policy gold_transactions_member_all on public.gold_transactions as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = gold_transactions.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = gold_transactions.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | health_checkups.health_checkups_select_household_member
create policy health_checkups_select_household_member on public.health_checkups as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = health_checkups.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | health_metrics.health_metrics_select_household_member
create policy health_metrics_select_household_member on public.health_metrics as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM (health_checkups hc
     JOIN household_members hm ON ((hm.household_id = hc.household_id)))
  WHERE ((hc.id = health_metrics.checkup_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | household_invites.invites_owner_all
create policy invites_owner_all on public.household_invites as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = household_invites.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid)) AND (hm.role = 'owner'::member_role)))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = household_invites.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid)) AND (hm.role = 'owner'::member_role)))));

-- @@ 76 | household_members.members_insert_owner_self
create policy members_insert_owner_self on public.household_members as permissive for insert to authenticated
  with check (((( SELECT auth.uid() AS uid) = user_id) AND (role = 'owner'::member_role) AND (EXISTS ( SELECT 1
   FROM households h
  WHERE ((h.id = household_members.household_id) AND (h.created_by = ( SELECT auth.uid() AS uid)))))));

-- @@ 76 | household_members.members_select_self
create policy members_select_self on public.household_members as permissive for select to authenticated
  using ((( SELECT auth.uid() AS uid) = user_id));

-- @@ 76 | household_settings.settings_member_all
create policy settings_member_all on public.household_settings as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = household_settings.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = household_settings.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | households.households_insert_creator
create policy households_insert_creator on public.households as permissive for insert to authenticated
  with check ((created_by = ( SELECT auth.uid() AS uid)));

-- @@ 76 | households.households_select_member
create policy households_select_member on public.households as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = households.id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | households.households_update_owner
create policy households_update_owner on public.households as permissive for update to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = households.id) AND (hm.user_id = ( SELECT auth.uid() AS uid)) AND (hm.role = 'owner'::member_role)))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = households.id) AND (hm.user_id = ( SELECT auth.uid() AS uid)) AND (hm.role = 'owner'::member_role)))));

-- @@ 76 | klfan_fx_daily.klfan_fx_authenticated_read
create policy klfan_fx_authenticated_read on public.klfan_fx_daily as permissive for select to authenticated
  using (true);

-- @@ 76 | klfan_quotes.klfan_quotes_authenticated_read
create policy klfan_quotes_authenticated_read on public.klfan_quotes as permissive for select to authenticated
  using (true);

-- @@ 76 | klfan_recon_coverage.klfan_recon_coverage_member_delete
create policy klfan_recon_coverage_member_delete on public.klfan_recon_coverage as permissive for delete to public
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_recon_coverage.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_recon_coverage.klfan_recon_coverage_member_insert
create policy klfan_recon_coverage_member_insert on public.klfan_recon_coverage as permissive for insert to public
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_recon_coverage.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_recon_coverage.klfan_recon_coverage_member_select
create policy klfan_recon_coverage_member_select on public.klfan_recon_coverage as permissive for select to public
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_recon_coverage.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_recon_coverage.klfan_recon_coverage_member_update
create policy klfan_recon_coverage_member_update on public.klfan_recon_coverage as permissive for update to public
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_recon_coverage.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_recon_coverage.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_stocks.klfan_stocks_member_delete
create policy klfan_stocks_member_delete on public.klfan_stocks as permissive for delete to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_stocks.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_stocks.klfan_stocks_member_insert
create policy klfan_stocks_member_insert on public.klfan_stocks as permissive for insert to authenticated
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_stocks.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_stocks.klfan_stocks_member_select
create policy klfan_stocks_member_select on public.klfan_stocks as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_stocks.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_stocks.klfan_stocks_member_update
create policy klfan_stocks_member_update on public.klfan_stocks as permissive for update to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_stocks.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = klfan_stocks.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_transactions.klfan_transactions_member_delete
create policy klfan_transactions_member_delete on public.klfan_transactions as permissive for delete to authenticated
  using ((EXISTS ( SELECT 1
   FROM (klfan_stocks s
     JOIN household_members hm ON ((hm.household_id = s.household_id)))
  WHERE ((s.key = klfan_transactions.stock_key) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_transactions.klfan_transactions_member_insert
create policy klfan_transactions_member_insert on public.klfan_transactions as permissive for insert to authenticated
  with check ((EXISTS ( SELECT 1
   FROM (klfan_stocks s
     JOIN household_members hm ON ((hm.household_id = s.household_id)))
  WHERE ((s.key = klfan_transactions.stock_key) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_transactions.klfan_transactions_member_select
create policy klfan_transactions_member_select on public.klfan_transactions as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM (klfan_stocks s
     JOIN household_members hm ON ((hm.household_id = s.household_id)))
  WHERE ((s.key = klfan_transactions.stock_key) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | klfan_transactions.klfan_transactions_member_update
create policy klfan_transactions_member_update on public.klfan_transactions as permissive for update to authenticated
  using ((EXISTS ( SELECT 1
   FROM (klfan_stocks s
     JOIN household_members hm ON ((hm.household_id = s.household_id)))
  WHERE ((s.key = klfan_transactions.stock_key) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM (klfan_stocks s
     JOIN household_members hm ON ((hm.household_id = s.household_id)))
  WHERE ((s.key = klfan_transactions.stock_key) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | loan_accounts.loan_accounts_member_all
create policy loan_accounts_member_all on public.loan_accounts as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = loan_accounts.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = loan_accounts.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | loan_events.loan_events_member_all
create policy loan_events_member_all on public.loan_events as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = loan_events.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = loan_events.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | loan_schedule.loan_schedule_member_all
create policy loan_schedule_member_all on public.loan_schedule as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM (loan_accounts la
     JOIN household_members hm ON ((hm.household_id = la.household_id)))
  WHERE ((la.id = loan_schedule.loan_account_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM (loan_accounts la
     JOIN household_members hm ON ((hm.household_id = la.household_id)))
  WHERE ((la.id = loan_schedule.loan_account_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | net_worth_history.history_member_all
create policy history_member_all on public.net_worth_history as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = net_worth_history.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = net_worth_history.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | profiles.profiles_insert_self
create policy profiles_insert_self on public.profiles as permissive for insert to authenticated
  with check ((( SELECT auth.uid() AS uid) = id));

-- @@ 76 | profiles.profiles_select_self
create policy profiles_select_self on public.profiles as permissive for select to authenticated
  using ((( SELECT auth.uid() AS uid) = id));

-- @@ 76 | profiles.profiles_update_self
create policy profiles_update_self on public.profiles as permissive for update to authenticated
  using ((( SELECT auth.uid() AS uid) = id))
  with check ((( SELECT auth.uid() AS uid) = id));

-- @@ 76 | properties.properties_member_all
create policy properties_member_all on public.properties as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = properties.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = properties.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 76 | property_expenses.property_expenses_member_all
create policy property_expenses_member_all on public.property_expenses as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = property_expenses.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check (((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = property_expenses.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))) AND (EXISTS ( SELECT 1
   FROM properties p
  WHERE ((p.id = property_expenses.property_id) AND (p.household_id = property_expenses.household_id))))));

-- @@ 76 | tw_stock_names.tw_stock_names_read
create policy tw_stock_names_read on public.tw_stock_names as permissive for select to authenticated
  using (true);

-- @@ 76 | usd_transactions.usd_transactions_member_all
create policy usd_transactions_member_all on public.usd_transactions as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = usd_transactions.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))))
  with check ((EXISTS ( SELECT 1
   FROM household_members hm
  WHERE ((hm.household_id = usd_transactions.household_id) AND (hm.user_id = ( SELECT auth.uid() AS uid))))));

-- @@ 80 | activity_log
revoke all on table public.activity_log from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.activity_log to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.activity_log to service_role;

-- @@ 80 | activity_log_id_seq
revoke all on sequence public.activity_log_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.activity_log_id_seq to anon; grant select, update, usage on sequence public.activity_log_id_seq to authenticated; grant select, update, usage on sequence public.activity_log_id_seq to service_role;

-- @@ 80 | cashflow_forecasts
revoke all on table public.cashflow_forecasts from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.cashflow_forecasts to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.cashflow_forecasts to service_role;

-- @@ 80 | financial_items
revoke all on table public.financial_items from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.financial_items to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.financial_items to service_role;

-- @@ 80 | financial_scope_history
revoke all on table public.financial_scope_history from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.financial_scope_history to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.financial_scope_history to service_role;

-- @@ 80 | gold_transactions
revoke all on table public.gold_transactions from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.gold_transactions to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.gold_transactions to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.gold_transactions to service_role;

-- @@ 80 | gold_transactions_id_seq
revoke all on sequence public.gold_transactions_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.gold_transactions_id_seq to anon; grant select, update, usage on sequence public.gold_transactions_id_seq to authenticated; grant select, update, usage on sequence public.gold_transactions_id_seq to service_role;

-- @@ 80 | health_checkups
revoke all on table public.health_checkups from public, anon, authenticated, service_role; grant select on table public.health_checkups to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.health_checkups to service_role;

-- @@ 80 | health_metrics
revoke all on table public.health_metrics from public, anon, authenticated, service_role; grant select on table public.health_metrics to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.health_metrics to service_role;

-- @@ 80 | health_metrics_id_seq
revoke all on sequence public.health_metrics_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.health_metrics_id_seq to service_role;

-- @@ 80 | household_invites
revoke all on table public.household_invites from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.household_invites to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.household_invites to service_role;

-- @@ 80 | household_members
revoke all on table public.household_members from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.household_members to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.household_members to service_role;

-- @@ 80 | household_settings
revoke all on table public.household_settings from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.household_settings to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.household_settings to service_role;

-- @@ 80 | households
revoke all on table public.households from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.households to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.households to service_role;

-- @@ 80 | klfan_fx_daily
revoke all on table public.klfan_fx_daily from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_fx_daily to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_fx_daily to service_role;

-- @@ 80 | klfan_live_symbols
revoke all on table public.klfan_live_symbols from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_live_symbols to service_role;

-- @@ 80 | klfan_quotes
revoke all on table public.klfan_quotes from public, anon, authenticated, service_role; grant select on table public.klfan_quotes to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_quotes to service_role;

-- @@ 80 | klfan_recon_coverage
revoke all on table public.klfan_recon_coverage from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_recon_coverage to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_recon_coverage to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_recon_coverage to service_role;

-- @@ 80 | klfan_recon_coverage_id_seq
revoke all on sequence public.klfan_recon_coverage_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.klfan_recon_coverage_id_seq to anon; grant select, update, usage on sequence public.klfan_recon_coverage_id_seq to authenticated; grant select, update, usage on sequence public.klfan_recon_coverage_id_seq to service_role;

-- @@ 80 | klfan_stocks
revoke all on table public.klfan_stocks from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_stocks to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_stocks to service_role;

-- @@ 80 | klfan_transactions
revoke all on table public.klfan_transactions from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_transactions to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.klfan_transactions to service_role;

-- @@ 80 | klfan_transactions_id_seq
revoke all on sequence public.klfan_transactions_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.klfan_transactions_id_seq to anon; grant select, update, usage on sequence public.klfan_transactions_id_seq to authenticated; grant select, update, usage on sequence public.klfan_transactions_id_seq to service_role;

-- @@ 80 | ks_quote_cache
revoke all on table public.ks_quote_cache from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.ks_quote_cache to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.ks_quote_cache to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.ks_quote_cache to service_role;

-- @@ 80 | loan_accounts
revoke all on table public.loan_accounts from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_accounts to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_accounts to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_accounts to service_role;

-- @@ 80 | loan_events
revoke all on table public.loan_events from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_events to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_events to service_role;

-- @@ 80 | loan_schedule
revoke all on table public.loan_schedule from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_schedule to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_schedule to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.loan_schedule to service_role;

-- @@ 80 | loan_schedule_id_seq
revoke all on sequence public.loan_schedule_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.loan_schedule_id_seq to anon; grant select, update, usage on sequence public.loan_schedule_id_seq to authenticated; grant select, update, usage on sequence public.loan_schedule_id_seq to service_role;

-- @@ 80 | net_worth_history
revoke all on table public.net_worth_history from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.net_worth_history to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.net_worth_history to service_role;

-- @@ 80 | profiles
revoke all on table public.profiles from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.profiles to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.profiles to service_role;

-- @@ 80 | properties
revoke all on table public.properties from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.properties to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.properties to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.properties to service_role;

-- @@ 80 | properties_id_seq
revoke all on sequence public.properties_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.properties_id_seq to anon; grant select, update, usage on sequence public.properties_id_seq to authenticated; grant select, update, usage on sequence public.properties_id_seq to service_role;

-- @@ 80 | property_expenses
revoke all on table public.property_expenses from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.property_expenses to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.property_expenses to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.property_expenses to service_role;

-- @@ 80 | property_expenses_id_seq
revoke all on sequence public.property_expenses_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.property_expenses_id_seq to anon; grant select, update, usage on sequence public.property_expenses_id_seq to authenticated; grant select, update, usage on sequence public.property_expenses_id_seq to service_role;

-- @@ 80 | tw_stock_names
revoke all on table public.tw_stock_names from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.tw_stock_names to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.tw_stock_names to service_role;

-- @@ 80 | usd_transactions
revoke all on table public.usd_transactions from public, anon, authenticated, service_role; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.usd_transactions to anon; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.usd_transactions to authenticated; grant delete, insert, maintain, references, select, trigger, truncate, update on table public.usd_transactions to service_role;

-- @@ 80 | usd_transactions_id_seq
revoke all on sequence public.usd_transactions_id_seq from public, anon, authenticated, service_role; grant select, update, usage on sequence public.usd_transactions_id_seq to anon; grant select, update, usage on sequence public.usd_transactions_id_seq to authenticated; grant select, update, usage on sequence public.usd_transactions_id_seq to service_role;

-- @@ 81 | apply_due_loan_payments()
revoke all on function public.apply_due_loan_payments() from public, anon, authenticated, service_role; grant execute on function public.apply_due_loan_payments() to anon; grant execute on function public.apply_due_loan_payments() to authenticated; grant execute on function public.apply_due_loan_payments() to service_role; grant execute on function public.apply_due_loan_payments() to public;

-- @@ 81 | capture_financial_scope_history()
revoke all on function public.capture_financial_scope_history() from public, anon, authenticated, service_role; grant execute on function public.capture_financial_scope_history() to service_role;

-- @@ 81 | create_household_invite(uuid)
revoke all on function public.create_household_invite(uuid) from public, anon, authenticated, service_role; grant execute on function public.create_household_invite(uuid) to service_role;

-- @@ 81 | join_household_by_code(text)
revoke all on function public.join_household_by_code(text) from public, anon, authenticated, service_role; grant execute on function public.join_household_by_code(text) to authenticated; grant execute on function public.join_household_by_code(text) to service_role;

-- @@ 81 | klfan_bootstrap()
revoke all on function public.klfan_bootstrap() from public, anon, authenticated, service_role; grant execute on function public.klfan_bootstrap() to authenticated; grant execute on function public.klfan_bootstrap() to service_role;

-- @@ 81 | klfan_twse_names()
revoke all on function public.klfan_twse_names() from public, anon, authenticated, service_role; grant execute on function public.klfan_twse_names() to service_role;

-- @@ 81 | private.audit_row_change()
revoke all on function private.audit_row_change() from public, anon, authenticated, service_role;

-- @@ 81 | private.refresh_net_worth_history()
revoke all on function private.refresh_net_worth_history() from public, anon, authenticated, service_role;

-- @@ 81 | refresh_klfan_quotes()
revoke all on function public.refresh_klfan_quotes() from public, anon, authenticated, service_role; grant execute on function public.refresh_klfan_quotes() to service_role;

-- @@ 81 | refresh_tw_stock_names()
revoke all on function public.refresh_tw_stock_names() from public, anon, authenticated, service_role; grant execute on function public.refresh_tw_stock_names() to service_role;

-- @@ 81 | rls_auto_enable()
revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role; grant execute on function public.rls_auto_enable() to service_role;

-- @@ 81 | sync_klfan_after_fx()
revoke all on function public.sync_klfan_after_fx() from public, anon, authenticated, service_role; grant execute on function public.sync_klfan_after_fx() to service_role;

-- @@ 81 | sync_klfan_after_quote()
revoke all on function public.sync_klfan_after_quote() from public, anon, authenticated, service_role; grant execute on function public.sync_klfan_after_quote() to service_role;

-- @@ 81 | sync_klfan_after_transaction()
revoke all on function public.sync_klfan_after_transaction() from public, anon, authenticated, service_role; grant execute on function public.sync_klfan_after_transaction() to service_role;

-- @@ 81 | sync_klfan_financial_item(text)
revoke all on function public.sync_klfan_financial_item(text) from public, anon, authenticated, service_role; grant execute on function public.sync_klfan_financial_item(text) to service_role;

-- @@ 85 | gold_transactions.still_held
comment on column public.gold_transactions.still_held is '是否仍持有。false 代表已送出／轉讓，只留買進紀錄，不計入部位也不計入年化。';

-- @@ 85 | klfan_recon_coverage
comment on table public.klfan_recon_coverage is '私帳對帳覆蓋率：哪一段（券商×資產類別×期間）用哪份文件驗過、強度如何。規則見 CLAUDE.md「私帳對帳」。覆蓋率分母是配對得上的筆數（matched_rows），不是落在區間內的筆數。';

-- @@ 85 | klfan_recon_coverage.matched_rows
comment on column public.klfan_recon_coverage.matched_rows is '逐筆雙向配對成功的筆數。status=verified 時應等於 ledger_rows。';

-- @@ 85 | klfan_recon_coverage.method
comment on column public.klfan_recon_coverage.method is '驗證方法：per_fill_statement（逐筆對帳單）／bank_net_settlement（銀行每日淨額回推）／broker_app_csv（券商 App 匯出）／none';

-- @@ 85 | klfan_recon_coverage.open_items
comment on column public.klfan_recon_coverage.open_items is '該區段仍未結案的個案數；細節寫在對應 klfan_transactions.note。';

-- @@ 90 | ensure_rls
create event trigger ensure_rls on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') execute function rls_auto_enable();

-- @@ 92 | cashflow_forecasts
alter publication supabase_realtime add table public.cashflow_forecasts;

-- @@ 92 | financial_items
alter publication supabase_realtime add table public.financial_items;

-- @@ 92 | loan_accounts
alter publication supabase_realtime add table public.loan_accounts;

-- @@ 92 | loan_events
alter publication supabase_realtime add table public.loan_events;

-- @@ 92 | net_worth_history
alter publication supabase_realtime add table public.net_worth_history;

-- @@ 95 | daily-wealth-snapshot-06-taipei
select cron.schedule('daily-wealth-snapshot-06-taipei', '0 22 * * *', $cron$
  select net.http_post(
    url := 'https://gbxsnwqbjmgfikpblyot.supabase.co/functions/v1/daily-wealth-snapshot',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'daily_snapshot_cron_secret_v1'
      )
    ),
    body := jsonb_build_object('scheduled_at', now()),
    timeout_milliseconds := 120000
  );
  $cron$);
