-- TEST-ONLY. Mimics the minimal Supabase pieces the schema depends on so the
-- migrations can be verified on plain PostgreSQL. Do NOT run this on Supabase.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb not null default '{}'::jsonb
);

-- Same mechanism as Supabase: claims arrive in the request.jwt.claims setting.
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;

-- Tiny assertion helpers (run as the CURRENT role, not definer).
create schema test;
grant usage on schema test to anon, authenticated;
create function test.expect_error(p_sql text, p_expected text) returns void language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    raise exception 'FAIL: expected error % but statement succeeded: %', p_expected, p_sql;
  elsif position(p_expected in v_msg) = 0 then
    raise exception 'FAIL: expected error % but got "%" for: %', p_expected, v_msg, p_sql;
  end if;
  raise notice 'PASS (blocked: %) %', p_expected, left(p_sql, 90);
end $$;
create function test.ok(p_condition boolean, p_label text) returns void language plpgsql as $$
begin
  if p_condition is not true then raise exception 'FAIL: %', p_label; end if;
  raise notice 'PASS %', p_label;
end $$;
grant execute on all functions in schema test to anon, authenticated;
