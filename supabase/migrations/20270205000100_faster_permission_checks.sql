-- =============================================================================
-- Faster permission checks (1 Jan 2027). The rules do not change; only how they are run.
-- Chat, unread counts, presence and row level security call these small helpers hundreds of times a
-- page. Written in SQL, with a fixed search_path, each is planned again on every call, and the planning
-- costs far more than the lookup. PL/pgSQL keeps the plan for the connection.
-- The body of each helper is taken as it stands and wrapped in RETURN ( ... ), so nothing is retyped.
-- A later migration that redefines one of these should keep `language plpgsql`.
-- =============================================================================
do $do$
declare v record; v_head text; v_n int := 0;
begin
  for v in
    select p.oid, p.prosrc, replace(pg_catalog.pg_get_functiondef(p.oid), E'\r', '') as def
      from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang
     where p.pronamespace = 'app'::regnamespace and l.lanname = 'sql' and not p.proretset and p.prokind = 'f'
       and p.proname in (
         'member_holds_role', 'member_in_group', 'role_group_roles', 'has_capability', 'is_org_lead', 'is_department_head',
         'is_own_channel_member', 'is_channel_member', 'is_message_org_lead', 'channel_state', 'channel_label', 'channel_reason',
         'channel_default_notify', 'can_read_channel', 'can_post_channel', 'rule_allows', 'in_private_chat', 'direct_partner', 'is_blocked_pair',
         'message_json', 'member_badge', 'has_role', 'has_department_capability', 'is_hr', 'is_department_hr',
         'sub_hr', 'sub_sees', 'sub_reminds', 'sub_reminds_member', 'sub_reminded')
  loop
    v_head := split_part(v.def, 'AS $function$', 1);
    if position('LANGUAGE sql' in v_head) = 0 then raise exception 'unexpected definition of %', v.oid::regprocedure; end if;
    execute replace(v_head, 'LANGUAGE sql', 'LANGUAGE plpgsql')
         || 'AS $function$' || E'\nbegin\n  return (\n' || regexp_replace(replace(v.prosrc, E'\r', ''), ';\s*$', '') || E'\n  );\nend\n$function$';
    v_n := v_n + 1;
  end loop;
  if v_n < 30 then raise exception 'only % permission helpers were found', v_n; end if;
end $do$;

-- Who is signed in: read the token once, not once for every member row the planner decides to scan.
create or replace function app.current_member_id()
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  return (select m.member_id from public.members m where m.auth_user_id = v_uid and m.status = 'active');
end $$;
