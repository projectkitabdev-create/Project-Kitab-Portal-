-- Task tools. SYNTHETIC identities only.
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
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, due_date, assigned_by_member_id)
values ('WA-TT1', 'PK-MC-A2', 'mc_a', 'Synthetic task one', 'A synthetic task for tests.', current_date + 2, 'PK-MC-MGR');

select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error($q$select api.request_task_extension('WA-TT1', current_date + 9, 'Exams this week')$q$, 'WORK_ASSIGNMENT_NOT_FOUND');
select test.expect_error($q$select api.reassign_task('WA-TT1', 'PK-MC-A1', 'Synthetic hand over reason')$q$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select test.expect_error($q$select api.department_leave('mc_a')$q$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select test.expect_error($q$select api.member_handover('PK-MC-A2')$q$, 'HR_NOT_AUTHORISED');
select test.expect_error($q$select count(*) from public.task_extensions$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.request_task_extension('WA-TT1', current_date + 1, 'Too early a date')$q$, 'WORK_EXTENSION_DATE_INVALID');
select test.ok((api.request_task_extension('WA-TT1', current_date + 9, 'Exams this week') ->> 'ok')::boolean, 'asks for more time');
select test.expect_error($q$select api.request_task_extension('WA-TT1', current_date + 10, 'Asking again')$q$, 'WORK_EXTENSION_PENDING');
reset role;

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((api.decide_task_extension(api.task_extensions() -> 0 ->> 'requestId', true) ->> 'ok')::boolean, 'the lead approves');
select test.ok((select count(*) >= 0 from api.department_leave('mc_a')), 'the lead reads leave dates');
select test.expect_error($q$select api.reassign_task('WA-TT1', 'PK-MC-A2', 'Synthetic hand over reason')$q$, 'WORK_REASSIGN_SAME_MEMBER');
reset role;
select test.ok((select due_date = current_date + 9 from public.work_assignments where assignment_id = 'WA-TT1'), 'the due date moved');

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(jsonb_array_length(api.member_handover('PK-MC-A2') -> 'tasks') = 1, 'the HR Lead sees what they hold');
select test.ok((api.reassign_task('WA-TT1', 'PK-MC-MGR', 'Synthetic hand over reason') ->> 'ok')::boolean, 'and moves the task on');
reset role;
select test.ok((select status = 'cancelled' from public.work_assignments where assignment_id = 'WA-TT1'), 'the old copy is closed');
select test.ok(exists (select 1 from public.work_assignments where member_id = 'PK-MC-MGR' and title = 'Synthetic task one' and status = 'assigned'), 'and the new one is open');
