-- =============================================================================
-- Supabase's safeupdate guard refuses UPDATE and DELETE without a WHERE from the website. Plain PostgreSQL
-- allows them, so the other tests cannot see the mistake. This one reads every function's text instead.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
create function pg_temp.bare_writes(p_source text) returns setof text language sql as $f$
  select btrim(s) from regexp_split_to_table(regexp_replace(p_source, '--[^\n]*', '', 'g'), ';') s
   where s ~* '\m(update|delete\s+from)\s+(only\s+)?(public|app|storage|auth)\.' and s !~* '\mwhere\M'
$f$;
select test.ok((select count(*) from pg_temp.bare_writes('begin update public.a set b = 1; delete from public.a; end')) = 2, 'the check finds a write without WHERE');
select test.ok((select count(*) from pg_temp.bare_writes('begin update public.a set b = 1 where c; select 1 from public.a for update; end')) = 0, 'and accepts one that names its rows');
do $$ declare v text;
begin
  select string_agg(p.oid::regprocedure || ': ' || left(w, 120), E'\n') into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace cross join lateral pg_temp.bare_writes(p.prosrc) w
   where n.nspname in ('api', 'app');
  if v is not null then raise notice 'found: %', v; end if;
  perform test.ok(v is null, 'every update and delete in a function names its rows');
end $$;
