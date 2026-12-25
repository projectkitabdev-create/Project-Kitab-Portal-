-- Messages keep their line breaks. app.clean_text turns every control character,
-- newlines included, into a space, so Shift+Enter in the composer was lost on send.
create or replace function app.clean_message(p_value text, p_min int, p_max int, p_code text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text;
begin
  v := replace(coalesce(p_value, ''), E'\r\n', E'\n');
  v := regexp_replace(v, '[\x00-\x09\x0b-\x1f\x7f]', ' ', 'g');
  v := btrim(regexp_replace(v, '\n([ ]*\n){2,}', E'\n\n', 'g'), E' \n');
  if length(v) < p_min or length(v) > p_max then
    raise exception using errcode = 'P0001', message = p_code;
  end if;
  return v;
end $$;

revoke all on function app.clean_message(text, int, int, text) from public;

-- Point every function that stores a message body at it. Only that one call changes.
do $$
declare f record; n int := 0;
begin
  for f in
    select p.oid, pg_catalog.pg_get_functiondef(p.oid) as def
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'api'
      and position('app.clean_text(p_body, 1, 4000, ''MESSAGE_REQUIRED'')' in p.prosrc) > 0
  loop
    execute replace(f.def, 'app.clean_text(p_body, 1, 4000, ''MESSAGE_REQUIRED'')',
                           'app.clean_message(p_body, 1, 4000, ''MESSAGE_REQUIRED'')');
    n := n + 1;
  end loop;
  if n < 4 then raise exception 'expected at least 4 message functions, found %', n; end if;
end $$;
