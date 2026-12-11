-- Schema fingerprint for public/private: one row per object, md5 of its normalized definition.
-- Read-only. Run on production (Supabase MCP execute_sql / SQL editor) and on a local DB built
-- from supabase/migrations/, then diff the two outputs. Same rows = same schema.
-- Needs schema `private` and the cron/pg_publication objects to exist (run after the baseline).
with
rel as (select c.oid, c.relname, c.relkind from pg_class c where c.relnamespace = 'public'::regnamespace),
fn as (
  select p.oid, p.oid::regprocedure::text as sig from pg_proc p
  where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
),
acl as (
  select r.relname as obj, r.relkind::text as k,
         string_agg(coalesce(g.rolname, 'PUBLIC') || ':' || x.privilege_type, ',' order by coalesce(g.rolname, 'PUBLIC') || ':' || x.privilege_type) as a
  from rel r join pg_class c on c.oid = r.oid
  cross join lateral aclexplode(c.relacl) x
  left join pg_roles g on g.oid = x.grantee
  where x.grantee <> c.relowner
    and x.privilege_type <> 'MAINTAIN'  -- PG17-only privilege; excluded so a local PG16 check compares equal
  group by r.relname, r.relkind
),
items as (
  select 'enum' as kind, t.typname::text as name,
         (select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum where enumtypid = t.oid) as def
  from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'e'
  union all
  select 'table', r.relname,
         string_agg(format('%s %s%s%s%s', a.attname, format_type(a.atttypid, a.atttypmod),
                    case a.attidentity when 'a' then ' gen-always' when 'd' then ' gen-default' else '' end,
                    coalesce(' default ' || pg_get_expr(ad.adbin, ad.adrelid), ''),
                    case when a.attnotnull then ' not null' else '' end), ', ' order by a.attnum)
  from rel r join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
  where r.relkind = 'r' group by r.relname
  union all
  select 'rls', relname, relrowsecurity::text || '/' || relforcerowsecurity::text || '/' || relreplident::text
  from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
  union all
  select 'constraint', r.relname || '.' || co.conname, pg_get_constraintdef(co.oid)
  from pg_constraint co join rel r on r.oid = co.conrelid
  union all
  select 'index', r.relname, pg_get_indexdef(r.oid) from rel r where r.relkind = 'i'
  union all
  select 'sequence', r.relname,
         format('%s %s %s %s', format_type(s.seqtypid, null), s.seqstart, s.seqincrement, s.seqcache)
  from rel r join pg_sequence s on s.seqrelid = r.oid
  union all
  select 'view', r.relname, coalesce(array_to_string(c.reloptions, ','), '') || ' ' || pg_get_viewdef(r.oid)
  from rel r join pg_class c on c.oid = r.oid where r.relkind = 'v'
  union all
  select 'function', f.sig, pg_get_functiondef(f.oid) from fn f
  union all
  select 'function-acl', f.sig,
         (select string_agg(coalesce(g.rolname, 'PUBLIC') || ':' || x.privilege_type, ',' order by coalesce(g.rolname, 'PUBLIC') || ':' || x.privilege_type)
          from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
          left join pg_roles g on g.oid = x.grantee
          where p.oid = f.oid and x.grantee <> p.proowner)
  from fn f
  union all
  select 'trigger', r.relname || '.' || t.tgname, pg_get_triggerdef(t.oid)
  from pg_trigger t join rel r on r.oid = t.tgrelid where not t.tgisinternal
  union all
  select 'policy', r.relname || '.' || p.polname,
         format('%s %s to %s using (%s) check (%s)', case when p.polpermissive then 'permissive' else 'restrictive' end,
                p.polcmd,
                (select string_agg(case when ro = 0 then 'public' else ro::regrole::text end, ',' order by case when ro = 0 then 'public' else ro::regrole::text end) from unnest(p.polroles) ro),
                pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))
  from pg_policy p join rel r on r.oid = p.polrelid
  union all
  select 'acl-' || k, obj, a from acl
  union all
  select 'comment', r.relname || coalesce('.' || a.attname, ''), d.description
  from pg_description d join rel r on r.oid = d.objoid and d.classoid = 'pg_class'::regclass
  left join pg_attribute a on a.attrelid = r.oid and a.attnum = d.objsubid and d.objsubid > 0
  union all
  select 'event-trigger', evtname, evtevent || ' ' || coalesce(array_to_string(evttags, ','), '') || ' ' || evtfoid::regproc::text
  from pg_event_trigger where evtname = 'ensure_rls'
  union all
  select 'publication', pubname || ':' || tablename, '' from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public'
  union all
  select 'cron', jobname, schedule || ' ' || md5(regexp_replace(command, '\s+', ' ', 'g')) from cron.job
  union all
  select 'schema', nspname, coalesce((select string_agg(coalesce(g.rolname, 'PUBLIC') || ':' || x.privilege_type, ',' order by coalesce(g.rolname, 'PUBLIC') || ':' || x.privilege_type)
     from aclexplode(nspacl) x left join pg_roles g on g.oid = x.grantee where x.grantee <> nspowner), '')
  from pg_namespace where nspname = 'private'
)
select string_agg(kind || ' | ' || name || ' | ' || left(md5(coalesce(def, '')), 10), E'\n' order by kind, name) as fingerprint from items;
