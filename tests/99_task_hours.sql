-- Volunteering hours on a task. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mc_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mc_div', 'mc_a', 'Department A', 'active'), ('mc_div', 'mc_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MC-A1', 'regular_member', 'tier_1', 'mc_a'), (2, 'PK-MC-A2', 'regular_member', 'tier_2', 'mc_a'),
             (3, 'PK-MC-MGR', 'appointed_role', null, 'mc_a'), (4, 'PK-MC-HR', 'appointed_role', null, 'mc_b'),
             (5, 'PK-MC-B1', 'regular_member', 'tier_2', 'mc_b'), (6, 'PK-MC-MGB', 'appointed_role', null, 'mc_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MC-MGR', 'department_manager', 'mc_a'), ('PK-MC-HR', 'hr_admin', null), ('PK-MC-MGB', 'department_manager', 'mc_b');

\set a1  '{"sub":"95049504-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95049504-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95049504-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95049504-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95049504-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95049504-0000-0000-0000-000000000006"}'

-- A1 runs the department (lead); A2 is a tier 1 volunteer; B1 is outside it.
update public.members set tier = 'tier_1' where member_id = 'PK-MC-A2';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MC-A1', 'department_director', 'mc_a')
  on conflict do nothing;
update public.member_departments set department_role = 'lead' where member_id = 'PK-MC-A1' and department_id = 'mc_a';
update public.member_departments set department_role = 'volunteer' where member_id = 'PK-MC-A2' and department_id = 'mc_a';

reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select (api.assign_department_task('mc_a', 'PK-MC-A2', 'Synthetic hours task', 'A synthetic task with hours', null, 'normal', '{}'::jsonb) ->> 'assignmentId') as t \gset
select test.ok((api.set_task_hours(:'t', 3) ->> 'ok')::boolean, 'the manager sets hours on an existing task');
select test.expect_error(format($q$select api.set_task_hours(%L, 500)$q$, :'t'), 'TASK_HOURS_INVALID');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error(format($q$select api.set_task_hours(%L, 9)$q$, :'t'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select api.submit_my_work(:'t', 'Synthetic result for review', null);
reset role;
select test.ok(not exists (select 1 from public.volunteering_entries where member_id = 'PK-MC-A2'), 'nothing is credited before sign-off');
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'t'), 'approve', '');
select test.expect_error(format($q$select api.set_task_hours(%L, 5)$q$, :'t'), 'TASK_HOURS_CLOSED');
reset role;
select test.ok((select approved_hours = 3 and status = 'approved' and reviewer_member_id = 'PK-MC-MGR' from public.volunteering_entries
                 where member_id = 'PK-MC-A2' and unique_reference = :'t'), 'sign-off credits the hours');
