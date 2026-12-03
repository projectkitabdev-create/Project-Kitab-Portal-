-- =============================================================================
-- Migration 2700: practice area for the management trial (load, use, remove).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values ('multimedia', 'cw', 'Content Writing', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('93939393-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'p' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-MGR', '93939393-0000-0000-0000-000000000001', 'Synthetic Manager', 'p1@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-HR',  '93939393-0000-0000-0000-000000000002', 'Synthetic HR',      'p2@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-IO',  '93939393-0000-0000-0000-000000000003', 'Synthetic IO',      'p3@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-MBR', '93939393-0000-0000-0000-000000000004', 'Synthetic Member',  'p4@example.org', 'regular_member', 'active', 'tier_1', 'cw', now());
insert into public.member_departments (member_id, department_id) values ('PK-MGR', 'cw'), ('PK-HR', 'cw'), ('PK-IO', 'cw'), ('PK-MBR', 'cw');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-MGR', 'PK-HR', 'PK-IO', 'PK-MBR']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MGR', 'department_manager', 'cw'), ('PK-HR', 'hr_admin', null), ('PK-IO', 'integrated_operations', null);
-- one piece of real work that must survive the clean-up
insert into public.work_assignments (member_id, department_id, title, description, assigned_by_member_id)
values ('PK-MBR', 'cw', 'Real task', 'This is real work and must not be removed.', 'PK-MGR');

-- ================================================================== LOADING ==
select set_config('request.jwt.claims', '{"sub":"93939393-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select app.load_practice_data()$q$, 'permission denied');
select test.expect_error($q$select app.remove_practice_data()$q$, 'permission denied');
reset role;

select test.ok((app.load_practice_data() ->> 'leaders')::int = 3, 'the owner loads it; three leaders join');
select test.expect_error($q$select app.load_practice_data()$q$, 'PRACTICE_ALREADY_LOADED');
select test.ok((select count(*) = 2 from public.departments where department_id like 'practice_%' and name like 'Practice:%'), 'two practice departments');
select test.ok((select count(*) = 4 and bool_and(status = 'inactive' and auth_user_id is null) from public.members where member_id like 'PK-PRACTICE-%'),
               'four synthetic practice people who can never sign in');
select test.ok((select count(*) = 6 from public.role_assignments where source_request_id = 'PRACTICE' and role_code = 'department_manager'),
               'each leader manages both practice departments');
select test.ok((select count(*) = 0 from public.role_assignments where member_id = 'PK-MBR' and department_id like 'practice_%'), 'regular members are not added');
select test.ok((select count(*) = 3 from public.notifications where event_type = 'practice.welcome'), 'each leader gets a welcome note');
select test.ok((select count(*) = 3 from public.issues where department_id like 'practice_%') and (select count(*) = 1 from public.drives where department_id like 'practice_%'),
               'pretend issues and a drive');

-- ============================================================ USING IT ======
select set_config('request.jwt.claims', '{"sub":"93939393-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.review_work_submission((select submission_id from public.work_submissions s join public.work_assignments a using (assignment_id)
                 where a.department_id = 'practice_writing' and s.review_status = 'pending_review'), 'approve', 'Good draft.') ->> 'ok')::boolean,
               'a leader reviews a practice task');
select test.ok((api.accept_department_request((select request_id from public.department_requests where status = 'sent' and to_department_id = 'practice_writing'), 'PK-MGR') ->> 'ok')::boolean,
               'a leader accepts a practice request and owns it');
select test.ok((api.respond_to_issue((select issue_id from public.issues where level = 'department' and department_id = 'practice_writing'), 'Each draft has one owner from now on.') ->> 'ok')::boolean,
               'a leader answers a practice issue');
select test.ok((api.rsvp_drive((select drive_id from public.drives where department_id = 'practice_writing'), true) ->> 'ok')::boolean, 'a leader says they are going to the practice drive');
select test.ok((select count(*) = 0 from public.work_assignments where department_id = 'cw' and title <> 'Real task') , 'real work is untouched');
reset role;
select set_config('request.jwt.claims', '{"sub":"93939393-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.approve_workflow((select proposal_id from public.workflow_proposals where department_id = 'practice_writing'), 'hr') ->> 'ok')::boolean, 'HR approves the practice workflow');
reset role;
select set_config('request.jwt.claims', '{"sub":"93939393-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.approve_workflow((select proposal_id from public.workflow_proposals where department_id = 'practice_writing'), 'io') ->> 'live')::boolean, 'IO approves: it goes live in the practice department');
reset role;
select set_config('request.jwt.claims', '{"sub":"93939393-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.issues) and (select count(*) = 0 from public.department_requests), 'a regular member sees no practice issues or requests');
reset role;

-- ================================================================= REMOVING ==
select test.ok((app.remove_practice_data() ->> 'rolesRemoved')::int = 6, 'removed: the six practice roles go');
select test.ok((select count(*) = 0 from public.departments where department_id like 'practice_%') and (select count(*) = 0 from public.divisions where division_id = 'practice'),
               'the practice departments and division are gone');
select test.ok((select count(*) = 0 from public.members where member_id like 'PK-PRACTICE-%'), 'the practice people are gone');
select test.ok((select count(*) = 0 from public.workflow_templates where name like 'Practice:%'), 'the practice workflow left the catalogue');
select test.ok((select count(*) = 0 from public.notifications where event_type = 'practice.welcome' or related_record_id like 'ISS-%'), 'practice notifications are gone');
select test.ok((select count(*) = 1 from public.work_assignments) and (select count(*) = 3 from public.role_assignments where role_code <> 'regular_member'),
               'real work and real roles are kept');
select test.ok((select count(*) >= 2 from public.audit_log where event_type in ('practice.loaded', 'practice.removed')), 'loading and removal are in the audit log');
select test.ok((app.load_practice_data() ->> 'ok')::boolean, 'it can be loaded again for another session');
