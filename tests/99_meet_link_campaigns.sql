-- =============================================================================
-- Migration 8900: Campaigns leadership sets any department's meeting link. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mc_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mc_div', 'mc_a', 'Department A', 'active'), ('mc_div', 'mc_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('89008900-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'mc' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 3) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('89008900-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'mc' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MC-CL', 'appointed_role', null, 'mc_b'), (2, 'PK-MC-HR', 'appointed_role', null, 'mc_b'),
             (3, 'PK-MC-V1', 'regular_member', 'tier_1', 'mc_a')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id) values ('PK-MC-V1', 'mc_a');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-MC-CL', 'PK-MC-HR', 'PK-MC-V1']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MC-CL', 'campaigns_leadership', null), ('PK-MC-HR', 'hr_admin', null);

\set cl '{"sub":"89008900-0000-0000-0000-000000000001"}'
\set hr '{"sub":"89008900-0000-0000-0000-000000000002"}'
\set v1 '{"sub":"89008900-0000-0000-0000-000000000003"}'

select test.ok(exists (select 1 from public.role_groups where group_code = 'meet_link_setter_all' and role_code = 'campaigns_leadership'),
               'Campaigns leadership is in the organisation-wide meeting-link group');

-- Allowed: Campaigns leadership sets a link on a department it is not a member of, and reads it.
select set_config('request.jwt.claims', :'cl', false);
set role authenticated;
select test.ok((api.set_department_meet_link('mc_a', 'https://meet.google.com/abc-defg-hij', 'Mondays, 7 pm') ->> 'ok')::boolean,
               'Campaigns leadership sets any department''s meeting link');
select test.ok(exists (select 1 from public.department_meetings where department_id = 'mc_a'),
               'and reads it on that department''s board');
reset role;

-- The department's member reads it.
select set_config('request.jwt.claims', :'v1', false);
set role authenticated;
select test.ok((select meet_url = 'https://meet.google.com/abc-defg-hij' from public.department_meetings where department_id = 'mc_a'),
               'the department''s member sees the link Campaigns leadership set');
-- Blocked: a volunteer still may not set it.
select test.expect_error($q$select api.set_department_meet_link('mc_a', 'https://meet.google.com/xyz-abcd-efg')$q$, 'MEET_LINK_NOT_ALLOWED');
reset role;

-- Blocked: HR (an organisation lead, not in the group) may not set it.
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.expect_error($q$select api.set_department_meet_link('mc_b', 'https://meet.google.com/xyz-abcd-efg')$q$, 'MEET_LINK_NOT_ALLOWED');
reset role;
