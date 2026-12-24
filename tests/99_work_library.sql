-- Work library. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('lb_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('lb_div', 'lb_a', 'Department A', 'active'), ('lb_div', 'lb_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95060000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@lib.example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95060000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@lib.example.org',
       t, 'active', tier, d
from (values (1, 'PK-LB-A1', 'regular_member', 'tier_1', 'lb_a'), (2, 'PK-LB-A2', 'regular_member', 'tier_2', 'lb_a'),
             (3, 'PK-LB-MGR', 'appointed_role', null, 'lb_a'), (4, 'PK-LB-HR', 'appointed_role', null, 'lb_b'),
             (5, 'PK-LB-B1', 'regular_member', 'tier_2', 'lb_b'), (6, 'PK-LB-MGB', 'appointed_role', null, 'lb_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-LB-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-LB-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-LB-MGR', 'department_manager', 'lb_a'), ('PK-LB-HR', 'hr_admin', null), ('PK-LB-MGB', 'department_manager', 'lb_b');

\set a1  '{"sub":"95060000-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95060000-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95060000-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95060000-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95060000-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95060000-0000-0000-0000-000000000006"}'

-- A1 runs the department (lead); A2 is a tier 1 volunteer; B1 is outside it.
update public.members set tier = 'tier_1' where member_id = 'PK-LB-A2';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-LB-A1', 'department_director', 'lb_a')
  on conflict do nothing;
update public.member_departments set department_role = 'lead' where member_id = 'PK-LB-A1' and department_id = 'lb_a';
update public.member_departments set department_role = 'volunteer' where member_id = 'PK-LB-A2' and department_id = 'lb_a';

reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select (api.assign_department_task('lb_a', 'PK-LB-A2', 'Synthetic lesson plan', 'A synthetic task for the library', null, 'normal', '{}'::jsonb) ->> 'assignmentId') as t \gset
select set_config('request.jwt.claims', :'a2', false);
select api.submit_my_work(:'t', 'Synthetic lesson for review', 'https://drive.example.org/lesson');

select set_config('request.jwt.claims', :'mgr', false);
select test.expect_error(format($q$select api.add_to_library(%L, 'lesson_plan', '5-7', '{}')$q$, :'t'), 'LIBRARY_NEEDS_APPROVED_WORK');
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'t'), 'approve', '');
select test.ok(api.work_library() = '[]'::jsonb, 'approved work is not shared until someone adds it');

-- Only a reviewer for that department decides.
select set_config('request.jwt.claims', :'a2', false);
select test.expect_error(format($q$select api.add_to_library(%L, 'lesson_plan', '', '{}')$q$, :'t'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select set_config('request.jwt.claims', :'mgb', false);
select test.expect_error(format($q$select api.add_to_library(%L, 'lesson_plan', '', '{}')$q$, :'t'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');

select set_config('request.jwt.claims', :'mgr', false);
select test.expect_error(format($q$select api.add_to_library(%L, 'poem', '', '{}')$q$, :'t'), 'LIBRARY_DETAILS_INVALID');
select test.ok((api.add_to_library(:'t', 'lesson_plan', '5-7', array['Phonics', ' phonics ', '']) ->> 'ok')::boolean, 'the manager adds it');

-- Every member reads it, including one from another department; only reviewers may edit.
select set_config('request.jwt.claims', :'b1', false);
select test.ok((select jsonb_array_length(l) = 1 and l -> 0 ->> 'link' = 'https://drive.example.org/lesson'
                       and l -> 0 -> 'tags' = '["phonics"]'::jsonb and not (l -> 0 ->> 'canEdit')::boolean
                  from api.work_library() l), 'another department reads it');
select test.expect_error(format($q$select api.remove_from_library(%L)$q$, :'t'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select test.expect_error('select * from public.work_library', 'permission denied');

-- Someone who is not a member gets nothing.
select set_config('request.jwt.claims', '{"sub":"95060000-0000-0000-0000-000000000099"}', false);
select test.expect_error('select api.work_library()', 'NOT_AN_ACTIVE_MEMBER');

select set_config('request.jwt.claims', :'mgr', false);
select api.remove_from_library(:'t');
select test.ok(api.work_library() = '[]'::jsonb, 'the manager removes it');
reset role;

-- The backfill shares approved work that has a file.
\i supabase/migrations/20270106000200_work_library_backfill.sql
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.ok(exists (select 1 from jsonb_array_elements(api.work_library()) x where x ->> 'title' = 'Synthetic lesson plan'), 'the backfill adds finished work with a file');
reset role;
