-- The small permission helpers keep their plans (PL/pgSQL) and keep their protections.
-- If this fails after you redefined a helper in SQL, write it as `language plpgsql` instead:
-- see 20270205000100_faster_permission_checks.sql.
\set ON_ERROR_STOP 1
do $$
declare v_bad text; v_n int;
begin
  select string_agg(p.proname, ', '), count(*) into v_bad, v_n
    from pg_proc p join pg_language l on l.oid = p.prolang
   where p.pronamespace = 'app'::regnamespace
     and p.proname in ('current_member_id', 'member_holds_role', 'member_in_group', 'has_capability', 'has_role', 'has_department_capability',
                       'is_org_lead', 'is_department_head', 'is_own_channel_member', 'is_channel_member', 'channel_state', 'can_read_channel',
                       'can_post_channel', 'message_json', 'member_badge')
     and (l.lanname <> 'plpgsql' or not p.prosecdef or p.provolatile <> 's'
          or not coalesce(p.proconfig::text like '%search_path=%', false));
  if v_n > 0 then raise exception 'FAIL: these helpers lost their kept plan or a protection: %', v_bad; end if;
  raise notice 'PASS: permission helpers keep their plans, SECURITY DEFINER and search_path';

  perform set_config('request.jwt.claims', '', true);
  if app.current_member_id() is not null then raise exception 'FAIL: nobody signed in, but a member was found'; end if;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000dead"}', true);
  if app.current_member_id() is not null then raise exception 'FAIL: a stranger was taken for a member'; end if;
  raise notice 'PASS: no sign-in and a stranger are both nobody';
end $$;
