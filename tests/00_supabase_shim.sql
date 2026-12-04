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

-- Supabase Storage: the bucket and object tables the member-photo policies use, and the
-- folder helper. Files themselves are not modelled; an object row stands for an upload.
create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text not null, owner uuid default auth.uid(), created_at timestamptz default now(),
  metadata jsonb, unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to anon, authenticated;
grant select, insert, delete on storage.objects to authenticated;
grant execute on function storage.foldername(text) to anon, authenticated;
