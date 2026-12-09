-- =============================================================================
-- Migration 6200: api.my_needs ("Needs you" on the rail and on Today).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('nd_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('nd_div', 'nd_a', 'Department A', 'active'), ('nd_div', 'nd_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('62006200-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'n' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 5) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('62006200-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'n' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-ND-T1', 'regular_member', 'tier_1', 'nd_a'), (2, 'PK-ND-T3', 'regular_member', 'tier_3', 'nd_a'),
             (3, 'PK-ND-MGR', 'appointed_role', null, 'nd_a'), (4, 'PK-ND-HR', 'appointed_role', null, 'nd_b'),
             (5, 'PK-ND-OUT', 'regular_member', 'tier_2', 'nd_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-ND-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-ND-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-ND-MGR', 'department_manager', 'nd_a'), ('PK-ND-HR', 'hr_admin', null);

\set t1  '{"sub":"62006200-0000-0000-0000-000000000001"}'
\set t3  '{"sub":"62006200-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"62006200-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"62006200-0000-0000-0000-000000000004"}'
\set out '{"sub":"62006200-0000-0000-0000-000000000005"}'

-- Nothing waiting yet.
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((select api.my_needs()) = '[]'::jsonb, 'a manager with nothing waiting gets an empty list');
-- Work: the manager assigns, the volunteer hands it in.
select api.create_work_assignment('nd_a', 'PK-ND-T1', 'Prepare reading list', 'Prepare the reading list for next week.', current_date + 7);
reset role;

select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select api.start_my_work((select assignment_id from public.work_assignments where member_id = 'PK-ND-T1'));
select api.submit_my_work((select assignment_id from public.work_assignments where member_id = 'PK-ND-T1'), 'List attached.', 'https://docs.example.org/list');
reset role;

-- A leave request, a request to department A, and a drive the manager runs tomorrow with no briefing.
insert into public.leaves (member_id, kind, starts_on, ends_on, reason)
values ('PK-ND-T1', 'exams', current_date + 10, current_date + 12, 'Semester exams that week.');
insert into public.department_requests (from_department_id, to_department_id, kind, title, brief, needed_by, requested_by_member_id, reply_due_at)
values ('nd_b', 'nd_a', 'copy', 'Captions please', 'Three captions for the weekend drive posts.', current_date + 7, 'PK-ND-OUT', now() + interval '1 day');
insert into public.drives (department_id, title, location, starts_at, ends_at, poc_member_id, created_by_member_id)
values ('nd_a', 'Story hour', 'Synthetic library', now() + interval '1 day', now() + interval '1 day 2 hours', 'PK-ND-MGR', 'PK-ND-MGR');

-- The manager: one review, one request, one drive to brief; no leave (not HR).
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
create temp table mgr_needs as select e from jsonb_array_elements(api.my_needs()) e;
select test.ok((select (e ->> 'count')::int from mgr_needs where e ->> 'key' = 'reviews') = 1, 'the manager sees one submission to review');
select test.ok((select (e ->> 'count')::int from mgr_needs where e ->> 'key' = 'requests') = 1, 'the head of the receiving department sees the request');
select test.ok((select (e ->> 'count')::int from mgr_needs where e ->> 'key' = 'drives') = 1, 'the POC sees the unbriefed drive');
select test.ok(not exists (select 1 from mgr_needs where e ->> 'key' = 'leave'), 'leave decisions are HR''s, not the manager''s');
select test.ok((select bool_and(e ?& array['key', 'count', 'oldestAt'] and (select count(*) from jsonb_object_keys(e)) = 3) from mgr_needs),
                   'each entry carries only a key, a count and a time: no titles or names');
reset role;

-- HR: the leave; not the review or the request.
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select (e ->> 'count')::int from jsonb_array_elements(api.my_needs()) e where e ->> 'key' = 'leave') = 1, 'HR sees the leave to decide');
select test.ok(not exists (select 1 from jsonb_array_elements(api.my_needs()) e where e ->> 'key' in ('reviews', 'requests', 'drives')),
                   'HR does not see department A''s review, request or drive');
reset role;

-- The volunteer who handed in the work and asked for leave: nothing of their own shows as waiting on them.
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok((select api.my_needs()) = '[]'::jsonb, 'a volunteer never sees their own submission or leave as waiting on them');
reset role;

-- A Tier 3 member of the same department and a member of another department: nothing.
select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select test.ok((select api.my_needs()) = '[]'::jsonb, 'a Tier 3 member without review rights sees nothing');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select api.my_needs()) = '[]'::jsonb, 'the requester''s own request is not waiting on them');
reset role;

-- Once acted on, it leaves the list: the drive is briefed.
update public.drives set briefed_at = now(), briefed_by_member_id = 'PK-ND-MGR' where title = 'Story hour';
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok(not exists (select 1 from jsonb_array_elements(api.my_needs()) e where e ->> 'key' = 'drives'), 'a briefed drive leaves the list');
reset role;

-- A Council member (council votes, policy reviews, KPI approvals): every branch runs and returns a list.
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
values ('62006200-0000-0000-0000-000000000006', 'n6@example.org', now(), '{"provider":"google"}');
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, primary_department_id)
values ('PK-ND-EC', '62006200-0000-0000-0000-000000000006', 'Synthetic PK-ND-EC', 'n6@example.org', 'appointed_role', 'active', 'nd_b');
insert into public.member_departments (member_id, department_id) values ('PK-ND-EC', 'nd_b');
insert into public.role_assignments (member_id, role_code) values ('PK-ND-EC', 'regular_member'), ('PK-ND-EC', 'executive_council');
select set_config('request.jwt.claims', '{"sub":"62006200-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok(jsonb_typeof(api.my_needs()) = 'array', 'a Council member gets a list (council, report and onboarding branches run)');
reset role;

-- Signed out: the function is not granted to anon.
select test.ok(not has_function_privilege('anon', 'api.my_needs()', 'execute'), 'anon cannot call api.my_needs');
