-- =============================================================================
-- Migration 0900: Integrated Operations snapshot and System Health report.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- ---------------------------------------------------------------- fixtures --
insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'dept_a', 'Department A', 'active'), ('programmes', 'dept_b', 'Department B', 'active'),
  ('programmes', 'dept_old', 'Old Department', 'inactive');

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('55555555-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'io@example.org'), (2, 'ec@example.org'), (3, 'm1@example.org'), (4, 'hr@example.org'),
             (5, 'mt@example.org'), (6, 'm2@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-IO', '55555555-0000-0000-0000-000000000001', 'Synthetic IO',      'io@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-EC', '55555555-0000-0000-0000-000000000002', 'Synthetic Council', 'ec@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-M1', '55555555-0000-0000-0000-000000000003', 'Synthetic Member',  'm1@example.org', 'regular_member', 'active', 'tier_1', 'dept_a'),
  ('PK-HR', '55555555-0000-0000-0000-000000000004', 'Synthetic HR',      'hr@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-MT', '55555555-0000-0000-0000-000000000005', 'Synthetic Trustee', 'mt@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-M2', '55555555-0000-0000-0000-000000000006', 'Synthetic Member 2','m2@example.org', 'regular_member', 'active', 'tier_1', 'dept_b');
insert into public.member_departments (member_id, department_id)
select m, 'dept_a' from unnest(array['PK-IO', 'PK-EC', 'PK-M1', 'PK-HR', 'PK-MT']) m;
insert into public.member_departments (member_id, department_id) values ('PK-M2', 'dept_b');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member'
  from unnest(array['PK-IO', 'PK-EC', 'PK-M1', 'PK-HR', 'PK-MT', 'PK-M2']) m;
insert into public.role_assignments (member_id, role_code) values
  ('PK-IO', 'integrated_operations'), ('PK-EC', 'executive_council'), ('PK-HR', 'hr_admin'), ('PK-MT', 'managing_trustee');

-- ======================================================== OPERATIONS: ACCESS ==
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.integrated_operations_snapshot(30)$q$, 'INTEGRATED_OPERATIONS_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.integrated_operations_snapshot(30)$q$, 'INTEGRATED_OPERATIONS_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select s -> 'signals' -> 0 ->> 'title' = 'No work activity recorded yet' and (s -> 'summary' ->> 'totalTracked')::int = 0
                  from (select api.integrated_operations_snapshot(30) s) x), 'with no work, the snapshot says so');
select test.ok((api.integrated_operations_snapshot(7) ->> 'windowDays')::int = 30, 'an unsupported window falls back to 30 days');
reset role;

-- ------------------------------------------------------------- work data --
-- dept_a: 3 submitted (review queue), 1 overdue high-priority, 1 approved on time 5 days ago,
--         1 approved 100 days ago (outside 30 days). dept_b: 1 assigned. dept_old: 1 in progress.
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, priority, status, due_date, assigned_by_member_id, updated_at) values
  ('WA-1', 'PK-M1', 'dept_a', 'Submitted one', 'Synthetic work item.', 'normal', 'submitted', app.ist_today() + 5, 'PK-IO', now()),
  ('WA-2', 'PK-M1', 'dept_a', 'Submitted two', 'Synthetic work item.', 'normal', 'submitted', app.ist_today() + 5, 'PK-IO', now()),
  ('WA-3', 'PK-M1', 'dept_a', 'Submitted three', 'Synthetic work item.', 'normal', 'submitted', null, 'PK-IO', now()),
  ('WA-4', 'PK-M1', 'dept_a', 'Overdue urgent', 'Synthetic work item.', 'urgent', 'in_progress', app.ist_today() - 2, 'PK-IO', now()),
  ('WA-5', 'PK-M1', 'dept_a', 'Done on time', 'Synthetic work item.', 'normal', 'approved', app.ist_today() - 2, 'PK-IO', now() - interval '5 days'),
  ('WA-6', 'PK-M1', 'dept_a', 'Done long ago', 'Synthetic work item.', 'normal', 'approved', null, 'PK-IO', now() - interval '100 days'),
  ('WA-7', 'PK-M2', 'dept_b', 'Just assigned', 'Synthetic work item.', 'high', 'assigned', app.ist_today(), 'PK-IO', now()),
  ('WA-8', 'PK-M1', 'dept_old', 'Old department work', 'Synthetic work item.', 'normal', 'in_progress', null, 'PK-IO', now());
insert into public.work_submissions (assignment_id, member_id, department_id, revision_number, note, review_status, reviewed_by_member_id, reviewed_at) values
  ('WA-5', 'PK-M1', 'dept_a', 1, 'Finished.', 'approved', 'PK-IO', now() - interval '5 days'),
  ('WA-6', 'PK-M1', 'dept_a', 1, 'Finished.', 'approved', 'PK-IO', now() - interval '100 days');

select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.integrated_operations_snapshot(30) as snap \gset
reset role;
select test.ok((:'snap'::jsonb -> 'summary') @> '{"activeItems": 6, "awaitingReview": 3, "overdue": 1, "highPriority": 2, "completedInWindow": 1, "onTimeCompleted": 1, "totalTracked": 7, "unassignedDepartment": 1}',
               'Council sees the 30-day summary: 6 open, 3 awaiting review, 1 overdue, 2 high priority, 1 done on time');
select test.ok((:'snap'::jsonb -> 'summary' ->> 'deliveryRate')::int = 14, 'delivery rate = done in window / tracked (1 of 7 → 14%)');
select test.ok((:'snap'::jsonb -> 'departments' -> 0 ->> 'id') = 'dept_a' and jsonb_array_length(:'snap'::jsonb -> 'departments') = 2,
               'only active departments are listed, most urgent first');
select test.ok((:'snap'::jsonb -> 'departments' -> 0) @> '{"activeItems": 4, "awaitingReview": 3, "overdue": 1, "completedInWindow": 1, "totalTracked": 5, "deliveryRate": 20}',
               'per-department counts for Department A');
select test.ok((select array_agg(e ->> 'title' order by n) from jsonb_array_elements(:'snap'::jsonb -> 'signals') with ordinality t(e, n))
               = array['Overdue work needs attention', 'Submission review queue', 'Workload concentration'], 'signals: overdue, review queue, workload concentration');
select test.ok((:'snap'::jsonb -> 'signals' -> 0 ->> 'severity') = 'attention', 'fewer than 6 overdue items is "attention", not "high"');
select test.ok(position('Department A currently holds 67%' in (:'snap'::jsonb -> 'signals' -> 2 ->> 'description')) = 1, 'concentration uses the old wording and percentage');
select test.ok(:'snap'::text not like '%PK-M1%' and :'snap'::text not like '%Synthetic work item%', 'no member IDs or task text leave the snapshot');

select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.integrated_operations_snapshot(0) -> 'summary' ->> 'completedInWindow')::int = 2, 'all-time window counts the old completion too');
select test.ok((api.integrated_operations_snapshot(365) -> 'summary' ->> 'completedInWindow')::int = 2, '365-day window includes 100 days ago');
reset role;

-- ====================================================== SYSTEM HEALTH: ACCESS ==
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.system_integrity_report()$q$, 'EXEC_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.system_integrity_report()$q$, 'EXEC_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.system_integrity_report() -> 'report' ->> 'status') = 'healthy', 'consistent records report healthy');
reset role;

-- ------------------------------------------------------- introduce problems --
update auth.users set email = 'someone-else@example.org' where id = '55555555-0000-0000-0000-000000000006';   -- AUTH_EMAIL_MISMATCH (M2)
update public.role_assignments set revoked_at = now(), revoked_by_member_id = 'PK-EC'
 where member_id = 'PK-M1' and role_code = 'regular_member';                                              -- MEMBER_ROLES_MISSING (M1)
update public.role_assignments set revoked_at = now(), revoked_by_member_id = 'PK-EC'
 where member_id = 'PK-HR' and role_code = 'hr_admin';                                                    -- APPOINTED_MEMBER_WITHOUT_ROLE (HR)
update public.members set primary_department_id = 'dept_b' where member_id = 'PK-IO';                     -- PRIMARY_DEPARTMENT_NOT_ASSIGNED (IO)
delete from public.member_departments where member_id = 'PK-M2';                                          -- REGULAR_MEMBER_WITHOUT_DEPARTMENT (M2)
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-M2', 'department_manager', 'dept_old'); -- ROLE_ON_INACTIVE_DEPARTMENT + REGULAR_MEMBER_HOLDS_APPOINTED_ROLE (M2)
insert into public.members (member_id, display_name, email_lower, member_type, status, linked_at) values
  ('PK-GONE', 'Synthetic Leaver', 'gone@example.org', 'regular_member', 'inactive', now() - interval '30 days');                       -- LINKED_MEMBER_MISSING_UID
insert into public.members (member_id, display_name, email_lower, member_type, status) values
  ('PK-LATE', 'Synthetic Invitee', 'late@example.org', 'regular_member', 'invited');
insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id, reason, expires_at, created_by_member_id)
values ('PK-LATE', 'late@example.org', 'Synthetic Invitee', 'tier_1', '{dept_a}', 'dept_a', 'Synthetic invitation for tests', now() - interval '1 day', 'PK-EC'); -- INVITATION_EXPIRED_UNCLAIMED

select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.system_integrity_report() as rep \gset
reset role;
select test.ok((:'rep'::jsonb -> 'report' ->> 'status') = 'attention_required', 'the Managing Trustee can run the report; it flags the problems');
select test.ok((select array_agg(e ->> 'code' order by e ->> 'code') from jsonb_array_elements(:'rep'::jsonb -> 'report' -> 'issues') e)
               = array['APPOINTED_MEMBER_WITHOUT_ROLE', 'AUTH_EMAIL_MISMATCH', 'INVITATION_EXPIRED_UNCLAIMED', 'LINKED_MEMBER_MISSING_UID',
                       'MEMBER_ROLES_MISSING', 'PRIMARY_DEPARTMENT_NOT_ASSIGNED', 'REGULAR_MEMBER_HOLDS_APPOINTED_ROLE',
                       'REGULAR_MEMBER_WITHOUT_DEPARTMENT', 'ROLE_ON_INACTIVE_DEPARTMENT'], 'every planted problem is found, and nothing else');
select test.ok((:'rep'::jsonb -> 'report' -> 'summary') @> '{"issueCategories": 9, "issueCount": 10, "criticalCount": 3}', 'counts: 9 kinds, 10 problems (Member 2 also lost their primary department), 3 critical');
select test.ok((select e -> 'sampleMemberIds' = '["PK-M2"]'::jsonb from jsonb_array_elements(:'rep'::jsonb -> 'report' -> 'issues') e
                 where e ->> 'code' = 'AUTH_EMAIL_MISMATCH'), 'samples name the member, not the email');
select test.ok(:'rep'::text not like '%@example.org%', 'no email addresses leave the report');
select test.ok((select count(*) from public.members) = 8, 'the report changed nothing');

\echo ALL TESTS PASSED
