-- =============================================================================
-- Migration 3000: contribution and credit. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'cd', 'Curriculum Development', 'active'), ('programmes', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('88888888-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'm1@example.org'), (3, 'm2@example.org'), (4, 'out@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-MGR', '88888888-0000-0000-0000-000000000001', 'Synthetic CD Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'cd'),
  ('PK-M1',  '88888888-0000-0000-0000-000000000002', 'Synthetic Member 1',   'm1@example.org',  'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-M2',  '88888888-0000-0000-0000-000000000003', 'Synthetic Member 2',   'm2@example.org',  'regular_member', 'active', 'tier_2', 'gd');
insert into public.member_departments (member_id, department_id) values ('PK-MGR', 'cd'), ('PK-M1', 'cd'), ('PK-M2', 'gd');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-MGR', 'PK-M1', 'PK-M2']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MGR', 'department_manager', 'cd');

-- ======================================================= CREDITED APPROVAL ==
-- The manager assigns three tasks; the member submits all three.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.create_work_assignment('cd', 'PK-M1', 'Fractions module', 'Fractions with roti and coins.', null) ->> 'assignmentId') as wa1 \gset
select (api.create_work_assignment('cd', 'PK-M1', 'Reading list', 'A reading list for the new library.', null) ->> 'assignmentId') as wa2 \gset
select (api.create_work_assignment('cd', 'PK-M1', 'Story cards', 'Twelve story cards for the reading circle.', null) ->> 'assignmentId') as wa3 \gset
reset role;
select ref as ref1 from public.work_assignments where assignment_id = :'wa1' \gset
select ref as ref3 from public.work_assignments where assignment_id = :'wa3' \gset

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.start_my_work(:'wa1'); select api.submit_my_work(:'wa1', 'Module attached.', 'https://docs.example.org/fractions');
select api.start_my_work(:'wa2'); select api.submit_my_work(:'wa2', 'List attached.', 'https://docs.example.org/list');
select api.start_my_work(:'wa3'); select api.submit_my_work(:'wa3', 'Cards attached.', 'https://docs.example.org/cards');
reset role;
select submission_id as sub1 from public.work_submissions where assignment_id = :'wa1' \gset
set role authenticated;
-- The review rules are unchanged: the member cannot approve their own work.
select test.expect_error(format($q$select api.review_work_submission(%L, 'approve', '')$q$, :'sub1'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;

-- Someone from another department cannot review it either.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.review_work_submission(%L, 'approve', '')$q$, :'sub1'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format($q$select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = %L), 'request_changes', 'no')$q$, :'wa3'),
                         'REVIEW_NOTE_REQUIRED');
select test.ok((api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'wa1'), 'approve', 'Thank you, the roti example is lovely.') ->> 'status') = 'approved',
               'the manager approves with a thank-you note');
select test.ok((api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'wa2'), 'approve', '') ->> 'status') = 'approved',
               'the manager approves without a note');
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'wa3'), 'request_changes', 'Add two more cards.');
reset role;

select test.ok((select title = :'ref1' || ' approved: Fractions module'
                       and body = 'Synthetic CD Manager approved your work: “Thank you, the roti example is lovely.”'
                       and priority = 'normal' and action_view = 'work' and related_record_id = :'wa1'
                from public.notifications where event_type = 'work.approved' and related_record_id = :'wa1'),
               'the approval notice names the task and the reviewer, and carries the thank-you');
select test.ok((select body = 'Synthetic CD Manager approved your work.'
                from public.notifications where event_type = 'work.approved' and related_record_id = :'wa2'),
               'without a note the notice still credits the reviewer by name');
select test.ok((select title = :'ref3' || ': changes requested' and priority = 'high' and event_type = 'work.changes_requested'
                from public.notifications where event_type = 'work.changes_requested' and related_record_id = :'wa3'),
               'a request for changes is a high-priority notice with the task reference');
select test.ok((select count(*) from public.audit_log where event_type = 'work.approved' and target_member_id = 'PK-M1') = 2,
               'both approvals are still audited');

-- A long note is cut to fit the notice, not refused.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.create_work_assignment('cd', 'PK-M1', repeat('Long title ', 11), 'A task with a very long title.', null) ->> 'assignmentId') as wa4 \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.start_my_work(:'wa4'); select api.submit_my_work(:'wa4', 'Done.', null);
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'wa4'), 'approve', repeat('Thank you. ', 60)) ->> 'status') = 'approved',
               'a long title and a long thank-you still approve');
reset role;
select test.ok((select length(title) <= 120 and length(body) <= 320 from public.notifications where event_type = 'work.approved' and related_record_id = :'wa4'),
               'the notice is cut to fit');

-- ============================================================ CONTRIBUTION ==
-- Volunteering hours: approved this month, adjusted last month, rejected and pending ones that do not count.
insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
  activity_completed_at, calculated_hours, max_awarded_hours, approved_hours, output_description, status, review_route, late_band,
  review_due_at, reviewer_member_id, reviewed_at, review_decision)
values
  ('PK-M1', 'cd', 'test', 'a1', 'Module writing', 'v1', current_date, now(), 3, 3, 3, 'Wrote a synthetic module.', 'approved', 'department_manager', 'on_time', now(), 'PK-MGR', now(), 'approve'),
  ('PK-M1', 'cd', 'test', 'a2', 'Module review', 'v1', (date_trunc('month', current_date) - interval '10 days')::date, now(), 4, 4, 2,
   'Reviewed a synthetic module.', 'adjusted', 'department_manager', 'on_time', now(), 'PK-MGR', now(), 'adjust'),
  ('PK-M1', 'cd', 'test', 'a3', 'Rejected work', 'v1', current_date, now(), 5, 5, 0, 'A claim that was turned down.', 'rejected', 'department_manager', 'on_time', now(), 'PK-MGR', now(), 'reject');
insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
  activity_completed_at, calculated_hours, max_awarded_hours, output_description, review_route, late_band, review_due_at)
values ('PK-M1', 'cd', 'test', 'a4', 'Pending work', 'v1', current_date, now(), 6, 6, 'A claim still waiting for review.', 'department_manager', 'on_time', now() + interval '3 days');

-- Drives: one counted this month, one that did not count.
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, created_by_member_id, status, closed_at)
values ('DRV-A', 'cd', 'Library drive', 'Synthetic school', date_trunc('month', now()) + interval '1 hour', date_trunc('month', now()) + interval '4 hours', 'PK-MGR', 'PK-MGR', 'completed', now()),
       ('DRV-B', 'cd', 'Book sorting', 'Synthetic school', date_trunc('month', now()) + interval '90 minutes', date_trunc('month', now()) + interval '5 hours', 'PK-MGR', 'PK-MGR', 'completed', now());
insert into public.drive_attendance (drive_id, member_id, arrived_at, left_at, recorded_by_member_id, hours, outcome) values
  ('DRV-A', 'PK-M1', date_trunc('month', now()) + interval '1 hour', date_trunc('month', now()) + interval '4 hours', 'PK-MGR', 3, 'counted'),
  ('DRV-B', 'PK-M1', date_trunc('month', now()) + interval '2 hours', date_trunc('month', now()) + interval '5 hours', 'PK-MGR', 0, 'late_not_counted');

-- A milestone reached, a certificate asked for, and a voided one that does not show.
insert into public.volunteering_milestone_events (member_id, level, source, announcement_text) values ('PK-M1', 1, 'live', 'Synthetic Member 1 reached level 1.');
insert into public.volunteering_certificate_requests (member_id, level, certificate_title, required_signatory, dispatch_due_at, status)
values ('PK-M1', 1, 'Certificate of Participation', 'Department Director', now() + interval '7 days', 'requested'),
       ('PK-M1', 1, 'Certificate of Participation', 'Department Director', now() + interval '7 days', 'voided');

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.my_contribution() as c \gset
reset role;
select test.ok((:'c'::jsonb -> 'totals') = '{"tasks": 3, "hours": 5.00, "drives": 1, "milestones": 1, "certificates": 0}'::jsonb,
               'totals: 3 approved tasks, 5 approved hours, 1 counted drive, 1 milestone, no certificate sent yet');
select test.ok(jsonb_array_length(:'c'::jsonb -> 'months') = 12, 'twelve months, month by month');
select test.ok((:'c'::jsonb -> 'months' -> 11 ->> 'month') = to_char(current_date, 'YYYY-MM')
               and (:'c'::jsonb -> 'months' -> 0 ->> 'month') = to_char(current_date - interval '11 months', 'YYYY-MM'), 'oldest first, this month last');
select test.ok((:'c'::jsonb -> 'months' -> 11) = jsonb_build_object('month', to_char(current_date, 'YYYY-MM'), 'tasks', 3, 'hours', 3.00, 'drives', 1),
               'this month: 3 tasks, 3 hours (rejected and pending not counted), 1 drive (late one not counted)');
select test.ok((:'c'::jsonb -> 'months' -> 10 ->> 'hours')::numeric = 2, 'last month: the adjusted 2 hours');
select test.ok((:'c'::jsonb -> 'milestones' -> 0 ->> 'level')::int = 1 and jsonb_array_length(:'c'::jsonb -> 'milestones') = 1, 'the milestone reached');
select test.ok((:'c'::jsonb -> 'nextMilestone' ->> 'level')::int = 2 and (:'c'::jsonb -> 'nextMilestone' ->> 'hours')::numeric = 20, 'the next milestone is level 2 at 20 hours');
select test.ok(jsonb_array_length(:'c'::jsonb -> 'certificates') = 1 and (:'c'::jsonb -> 'certificates' -> 0 ->> 'status') = 'requested',
               'certificates asked for are listed; voided ones are not');
select test.ok(jsonb_array_length(:'c'::jsonb -> 'credits') = 3, 'every approval is credited');
select test.ok(exists (select 1 from jsonb_array_elements(:'c'::jsonb -> 'credits') x
                       where x ->> 'ref' = :'ref1' and x ->> 'reviewer' = 'Synthetic CD Manager' and x ->> 'note' = 'Thank you, the roti example is lovely.'),
               'a credit names the task, the reviewer and the thank-you');
select test.ok(not exists (select 1 from jsonb_array_elements(:'c'::jsonb -> 'credits') x where x ->> 'ref' = :'ref3'),
               'work sent back for changes is not credited');

-- Only ever your own record.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.my_contribution() as c2 \gset
reset role;
select test.ok((:'c2'::jsonb -> 'totals') = '{"tasks": 0, "hours": 0, "drives": 0, "milestones": 0, "certificates": 0}'::jsonb
               and jsonb_array_length(:'c2'::jsonb -> 'credits') = 0 and jsonb_array_length(:'c2'::jsonb -> 'certificates') = 0,
               'another member sees only their own (empty) record');
select test.ok(not exists (select 1 from jsonb_array_elements(:'c2'::jsonb -> 'months') m
                           where (m ->> 'tasks')::int + (m ->> 'hours')::numeric + (m ->> 'drives')::int > 0), 'their months are all zero');
select test.ok((:'c2'::jsonb -> 'nextMilestone' ->> 'level')::int = 1, 'their next milestone is the first');

-- The manager's own record does not include the work they approved.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.my_contribution() -> 'totals' ->> 'tasks')::int = 0, 'approving work does not count as doing it');
reset role;

-- Blocked: a Google account without a membership, and anonymous callers.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.my_contribution()$q$, 'NOT_AN_ACTIVE_MEMBER');
reset role;
set role anon;
select test.expect_error($q$select api.my_contribution()$q$, 'permission denied');
reset role;
