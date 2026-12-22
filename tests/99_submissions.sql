-- Submissions board. SYNTHETIC identities only.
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
-- A1 directs department A, MGR manages it; A2 volunteers in it; B1 is outside; HR is the HR Lead.
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, due_date, assigned_by_member_id)
values ('WA-SUB1', 'PK-MC-A2', 'mc_a', 'Synthetic task one', 'A synthetic task for tests.', current_date - 1, 'PK-MC-MGR');

select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.submissions_board()$q$, 'SUBMISSIONS_NOT_ALLOWED');
select test.expect_error($q$select api.remind_submission('task', 'WA-SUB1')$q$, 'SUBMISSION_REMIND_NOT_ALLOWED');
select test.expect_error($q$select count(*) from public.submission_reminders$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error($q$select api.remind_submission('task', 'WA-SUB1')$q$, 'SUBMISSION_REMIND_NOT_ALLOWED');
reset role;

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((select (x ->> 'overdue')::boolean and (x ->> 'canRemind')::boolean from jsonb_array_elements(api.submissions_board() -> 'tasks') x
                 where x ->> 'ref' = 'WA-SUB1'), 'the manager sees the overdue task and may remind');
select test.ok(not exists (select 1 from jsonb_array_elements(api.submissions_board() -> 'induction') x where x ->> 'ref' = 'PK-MC-B1'),
               'and nothing from another department');
select test.ok((api.remind_submission('task', 'WA-SUB1') ->> 'ok')::boolean, 'reminds');
select test.expect_error($q$select api.remind_submission('task', 'WA-SUB1')$q$, 'SUBMISSION_REMINDED_RECENTLY');
select test.ok((api.remind_submission('induction', 'PK-MC-A2') ->> 'ok')::boolean, 'reminds about induction');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-MC-A2' and event_type = 'submission.reminder'), 'the member is told');

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(exists (select 1 from jsonb_array_elements(api.submissions_board() -> 'tasks') x where x ->> 'ref' = 'WA-SUB1'), 'the HR Lead sees every department');
select test.ok(exists (select 1 from jsonb_array_elements(api.submissions_board() -> 'induction') x where x ->> 'ref' = 'PK-MC-B1'), 'including induction elsewhere');
select test.ok((api.remind_submission('induction', 'PK-MC-B1') ->> 'ok')::boolean, 'and may remind them');
reset role;
