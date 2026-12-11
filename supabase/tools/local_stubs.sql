-- Minimal stand-ins for Supabase-managed objects, local verification only.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role supabase_admin; create role authenticator noinherit;
  end if; end $$;
create schema extensions; create schema auth; create schema vault;
create extension pgcrypto with schema extensions;
create extension "uuid-ossp" with schema extensions;
alter database postgres set search_path = "$user", public, extensions;
set search_path = "$user", public, extensions;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_setting('request.jwt.claim.role', true) $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
grant usage on schema auth, extensions to anon, authenticated, service_role;
create view vault.decrypted_secrets as select ''::text as name, ''::text as decrypted_secret;
-- pg_net / http / pg_cron stand-ins (prod versions: pg_net 0.20.4, http 1.6, pg_cron 1.6.4)
create schema net;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;
create type extensions.http_response as (status integer, content_type varchar, headers jsonb, content varchar);
create function extensions.http_get(uri varchar) returns extensions.http_response language sql as $$ select null::extensions.http_response $$;
create schema cron;
create table cron.job (jobid bigserial primary key, schedule text, command text, jobname text unique, active boolean default true);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
  insert into cron.job(jobname, schedule, command) values ($1,$2,$3)
  on conflict (jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid $$;
create function cron.unschedule(job_name text) returns boolean language sql as $$ delete from cron.job where jobname=$1 returning true $$;
create publication supabase_realtime;
