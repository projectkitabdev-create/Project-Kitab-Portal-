-- =============================================================================
-- Migration 9500: department roles (Lead, Co-lead, Volunteer, Intern, Oversight) and the board roster.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('dr_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('dr_div', 'dr_a', 'Department A', 'active'), ('dr_div', 'dr_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95009500-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'dr' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 9) n;
-- 1 Council, 2 Managing Trustee, 3 HR, 4 manager of A, 5-6 volunteers (6 is in A and B), 7 intern, 8 inactive, 9 manager of B.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-DR-' || n, ('95009500-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'dr' || n || '@example.org',
       case when n in (5, 6, 7, 8) then 'regular_member' else 'appointed_role' end, case when n = 8 then 'inactive' else 'active' end,
       case when n in (5, 6, 7, 8) then 'tier_1' end, case when n = 9 then 'dr_b' else 'dr_a' end
from generate_series(1, 9) n;
insert into public.role_assignments (member_id, role_code) select 'PK-DR-' || n, 'regular_member' from generate_series(1, 9) n;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-DR-1', 'executive_council', null), ('PK-DR-2', 'managing_trustee', null), ('PK-DR-3', 'hr_admin', null),
  ('PK-DR-4', 'department_manager', 'dr_a'), ('PK-DR-9', 'department_manager', 'dr_b');
insert into public.internships (member_id, university, started_on, planned_end_on, supervisor_member_id, opened_by_member_id)
values ('PK-DR-7', 'Synthetic University', current_date, current_date + 60, 'PK-DR-4', 'PK-DR-3');

-- The trigger sorts every new link with the default rule.
insert into public.member_departments (member_id, department_id) values
  ('PK-DR-4', 'dr_a'), ('PK-DR-5', 'dr_a'), ('PK-DR-6', 'dr_a'), ('PK-DR-6', 'dr_b'), ('PK-DR-7', 'dr_a'),
  ('PK-DR-8', 'dr_a'), ('PK-DR-9', 'dr_a'), ('PK-DR-9', 'dr_b'), ('PK-DR-1', 'dr_a'), ('PK-DR-3', 'dr_b');

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"95009500-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.role_of(m text, d text) returns text language sql as $$
  select department_role from public.member_departments where member_id = m and department_id = d $$;

-- ================================================================= DEFAULTS ==
select test.ok(pg_temp.role_of('PK-DR-4', 'dr_a') = 'lead', 'department roles: a manager of the department is its Lead');
select test.ok(pg_temp.role_of('PK-DR-9', 'dr_b') = 'lead', 'department roles: a manager is Lead of their own department');
select test.ok(pg_temp.role_of('PK-DR-9', 'dr_a') = 'oversight', 'department roles: a manager linked to another department is Oversight there');
select test.ok(pg_temp.role_of('PK-DR-3', 'dr_b') = 'oversight', 'department roles: HR linked to a department outside its primary is Oversight');
select test.ok(pg_temp.role_of('PK-DR-1', 'dr_a') = 'volunteer', 'department roles: a leader in their own primary department is not hidden');
select test.ok(pg_temp.role_of('PK-DR-5', 'dr_a') = 'volunteer', 'department roles: an ordinary member is a Volunteer');
select test.ok(pg_temp.role_of('PK-DR-6', 'dr_a') = 'volunteer' and pg_temp.role_of('PK-DR-6', 'dr_b') = 'volunteer',
               'department roles: a volunteer in two departments is a Volunteer in both');
select test.ok(pg_temp.role_of('PK-DR-7', 'dr_a') = 'intern', 'department roles: a member on an open internship is an Intern');
select test.ok(app.default_department_role('PK-DR-5', 'dr_b') = 'volunteer', 'department roles: the default rule can be asked directly');
select test.ok(not exists (select 1 from public.member_departments where department_role is null), 'department roles: every link has a role');
select test.ok(not has_function_privilege('authenticated', 'app.member_departments_default_role()', 'execute'),
               'department roles: members cannot call the trigger function');

-- ==================================================================== SET ====
set role authenticated;
select pg_temp.as_member(5);
select test.expect_error($q$select api.set_department_role('PK-DR-6', 'dr_a', 'lead')$q$, 'DEPARTMENT_ROLE_NOT_AUTHORISED');
select pg_temp.as_member(4);
select test.expect_error($q$select api.set_department_role('PK-DR-5', 'dr_a', 'co_lead')$q$, 'DEPARTMENT_ROLE_NOT_AUTHORISED');
select pg_temp.as_member(3);
select test.expect_error($q$select api.set_department_role('PK-DR-5', 'dr_a', 'boss')$q$, 'DEPARTMENT_ROLE_INVALID');
select test.expect_error($q$select api.set_department_role('PK-DR-5', 'dr_b', 'volunteer')$q$, 'DEPARTMENT_ROLE_NOT_IN_DEPARTMENT');
select test.expect_error($q$select api.set_department_role('PK-DR-8', 'dr_a', 'lead')$q$, 'DEPARTMENT_ROLE_NOT_IN_DEPARTMENT');
select test.expect_error($q$select api.set_department_role('PK-DR-3', 'dr_b', 'lead')$q$, 'DEPARTMENT_ROLE_SELF');
select test.ok((api.set_department_role('PK-DR-5', 'dr_a', 'co_lead') ->> 'previous') = 'volunteer', 'department roles: HR makes a volunteer Co-lead');
select test.ok((api.set_department_role('PK-DR-5', 'dr_a', 'co_lead') ->> 'unchanged') = 'true', 'department roles: setting the same role changes nothing');
select pg_temp.as_member(1);
select test.ok((api.set_department_role('PK-DR-6', 'dr_b', 'lead') ->> 'role') = 'lead', 'department roles: the Council sets a role');
select pg_temp.as_member(2);
select test.ok((api.set_department_role('PK-DR-9', 'dr_a', 'volunteer') ->> 'previous') = 'oversight', 'department roles: the Trustee shows an overseer on the board');
reset role;
select test.ok(pg_temp.role_of('PK-DR-6', 'dr_a') = 'volunteer', 'department roles: a role is per department, the other link is untouched');
select test.ok((select role_set_by_member_id from public.member_departments where member_id = 'PK-DR-5' and department_id = 'dr_a') = 'PK-DR-3',
               'department roles: who set the role is kept');
select test.ok(exists (select 1 from public.audit_log where event_type = 'hr.department_role_set' and target_member_id = 'PK-DR-5'),
               'department roles: the change is audited');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-DR-6' and event_type = 'hr.department_role_set'),
               'department roles: the member is told');
select test.ok(not app.member_has_capability('PK-DR-5', 'work.assign.department'), 'department roles: Co-lead gives no manager powers');

-- ================================================================= ROSTER ===
set role authenticated;
select pg_temp.as_member(4);
select test.ok((select array_agg(member_id) from api.department_roster('dr_a')) = array['PK-DR-4', 'PK-DR-5', 'PK-DR-1', 'PK-DR-6', 'PK-DR-7', 'PK-DR-9'],
               'department roles: the board lists Lead, then Co-lead, then everyone else by name');
select test.ok((select department_role from api.department_roster('dr_a') where member_id = 'PK-DR-7') = 'intern',
               'department roles: the roster carries each role');
select test.ok(not exists (select 1 from api.department_roster('dr_a') where member_id = 'PK-DR-8'), 'department roles: inactive members stay off the board');
select pg_temp.as_member(9);
select test.ok(not exists (select 1 from api.department_roster('dr_b') where member_id = 'PK-DR-3'),
               'department roles: Oversight links are hidden from the board');
select test.ok(exists (select 1 from api.department_roster('dr_b') where member_id = 'PK-DR-6' and department_role = 'lead'),
               'department roles: a volunteer can lead a second department');
select pg_temp.as_member(5);
select test.expect_error($q$select * from api.department_roster('dr_b')$q$, 'DEPARTMENT_OUT_OF_SCOPE');
reset role;
