-- =============================================================================
-- Migration 9110: Meet the team, the Campaigns team group.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mtc_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('mtc_div', 'mtc_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('91109110-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'mtc' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 7) n;
-- 1 Council, 2 Managing Trustee, 3 HR, 4-5 ordinary members, 6 inactive member, 7 department manager.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-MTC-' || n, ('91109110-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'mtc' || n || '@example.org',
       case when n in (4, 5, 6) then 'regular_member' else 'appointed_role' end, case when n = 6 then 'inactive' else 'active' end,
       case when n in (4, 5, 6) then 'tier_1' end, 'mtc_a'
from generate_series(1, 7) n;
insert into public.role_assignments (member_id, role_code) select 'PK-MTC-' || n, 'regular_member' from generate_series(1, 7) n;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MTC-1', 'executive_council', null), ('PK-MTC-2', 'managing_trustee', null), ('PK-MTC-3', 'hr_admin', null),
  ('PK-MTC-7', 'department_manager', 'mtc_a');

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"91109110-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.seat(p_title text) returns text language sql as $$
  select seat_id from public.team_seats where title = p_title $$;

-- ============================================================ CAMPAIGNS ==
select pg_temp.as_member(3); set role authenticated;
select api.team_add_seat('leads', 'Design lead', 'PK-MTC-5');
select test.ok((api.team_add_seat('campaigns', 'Campaigns lead', 'PK-MTC-4') ->> 'ok')::boolean,
               'meet the team: HR adds a seat to the Campaigns team');
select api.team_add_seat('council', 'Chair', 'PK-MTC-1');
select test.ok((select array_agg(s ->> 'group') from jsonb_array_elements(api.meet_team() -> 'seats') s)
                 = array['council', 'campaigns', 'leads'],
               'meet the team: the Campaigns team comes after the Council and before the department leads');
select test.ok(exists (select 1 from public.team_changes where group_code = 'campaigns' and kind = 'add'),
               'meet the team: the Campaigns add is in the change log');
select test.expect_error($q$select api.team_add_seat('campaign', 'Campaigns lead', 'PK-MTC-5')$q$, 'TEAM_GROUP_INVALID');
select api.team_reorder('campaigns', array[pg_temp.seat('Campaigns lead')]);
reset role;
select test.expect_error($q$insert into public.team_seats (group_code, title) values ('nowhere', 'Bad seat')$q$, 'team_seats_group_code_check');

-- ========================================================== NOT A MANAGER ==
select pg_temp.as_member(4); set role authenticated;
select test.expect_error($q$select api.team_add_seat('campaigns', 'Campaigns lead', 'PK-MTC-4')$q$, 'TEAM_NOT_A_MANAGER');
reset role;
