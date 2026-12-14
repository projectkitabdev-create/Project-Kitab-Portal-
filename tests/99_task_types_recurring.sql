-- =============================================================================
-- Migration 8500: task types (to-do lists) and recurring tasks. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'tt_a', 'Synthetic Dept A', 'active'), ('programmes', 'tt_b', 'Synthetic Dept B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('85008500-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'tt' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-TT-1', '85008500-0000-0000-0000-000000000001', 'Synthetic TT Manager', 'tt1@example.org', 'appointed_role', 'active', null,     'tt_a'),
  ('PK-TT-2', '85008500-0000-0000-0000-000000000002', 'Synthetic TT Member 2', 'tt2@example.org', 'regular_member', 'active', 'tier_2', 'tt_a'),
  ('PK-TT-3', '85008500-0000-0000-0000-000000000003', 'Synthetic TT Member 3', 'tt3@example.org', 'regular_member', 'active', 'tier_2', 'tt_a'),
  ('PK-TT-4', '85008500-0000-0000-0000-000000000004', 'Synthetic TT Outsider', 'tt4@example.org', 'regular_member', 'active', 'tier_2', 'tt_b');
insert into public.member_departments (member_id, department_id) values
  ('PK-TT-1', 'tt_a'), ('PK-TT-2', 'tt_a'), ('PK-TT-3', 'tt_a'), ('PK-TT-4', 'tt_b');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-TT-1', 'PK-TT-2', 'PK-TT-3', 'PK-TT-4']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-TT-1', 'department_manager', 'tt_a');

-- Monthly copies keep the day of the month, clamped to short months.
select test.ok(app.series_due('2027-01-31', 'monthly', 1) = '2027-02-28' and app.series_due('2027-01-31', 'monthly', 2) = '2027-03-31',
               'monthly copies keep the first due date''s day');
select test.ok(app.series_due('2027-01-04', 'weekly', 2) = '2027-01-18' and app.series_due('2027-01-04', 'fortnightly', 1) = '2027-01-18'
               and app.series_due('2027-01-04', 'daily', 3) = '2027-01-07', 'daily, weekly and fortnightly steps');

-- ============================================================== BLOCKED ==
select set_config('request.jwt.claims', '{"sub":"85008500-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.assign_todo_list('tt_a', array['PK-TT-3'], 'Synthetic list', array['First item', 'Second item'], null)$q$,
                         'DEPARTMENT_ACTION_NOT_AUTHORISED');
select test.expect_error($q$select api.create_task_series('tt_a', array['PK-TT-3'], 'task', 'Weekly synthetic report', 'Send the weekly synthetic report.', null, 'weekly', app.ist_today())$q$,
                         'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"85008500-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.assign_todo_list('tt_a', array['PK-TT-2'], 'Synthetic list', array['Only item'], null)$q$, 'TODO_ITEMS_INVALID');
select test.expect_error($q$select api.assign_todo_list('tt_a', array['PK-TT-2'], 'Synthetic list', array['First item', 'ab'], null)$q$, 'TODO_ITEM_INVALID');
select test.expect_error($q$select api.assign_todo_list('tt_a', array['PK-TT-4'], 'Synthetic list', array['First item', 'Second item'], null)$q$,
                         'WORK_MEMBER_OUT_OF_DEPARTMENT');
select test.expect_error($q$select api.create_task_series('tt_a', array['PK-TT-2'], 'task', 'Weekly synthetic report', 'Send the weekly synthetic report.', null, 'yearly', app.ist_today())$q$,
                         'TASK_FREQUENCY_INVALID');
select test.expect_error($q$select api.create_task_series('tt_a', array['PK-TT-2'], 'task', 'Weekly synthetic report', 'Send the weekly synthetic report.', null, 'weekly', app.ist_today() - 1)$q$,
                         'TASK_SERIES_START_INVALID');
select test.expect_error($q$select api.create_task_series('tt_a', array['PK-TT-2'], 'task', 'Weekly synthetic report', 'Send the weekly synthetic report.', null, 'weekly', app.ist_today() + 7, app.ist_today())$q$,
                         'TASK_SERIES_END_INVALID');
select test.expect_error($q$select api.create_task_series('tt_a', array['PK-TT-2'], 'list', 'Weekly synthetic report', 'Send the weekly synthetic report.', null, 'weekly', app.ist_today())$q$,
                         'TASK_TYPE_INVALID');
select test.ok((select count(*) = 0 from public.work_assignments) and (select count(*) = 0 from public.task_series), 'nothing is left behind by a refused call');

-- ============================================================== TO-DO LIST ==
select (api.assign_todo_list('tt_a', array['PK-TT-2', 'PK-TT-3'], 'Synthetic stall set-up',
                             array['Book the table', 'Print the posters', 'Pack the books'], app.ist_today() + 3) ->> 'listRef') as list_ref \gset
reset role;
select test.ok((select count(*) = 6 from public.work_assignments where list_ref = :'list_ref' and task_type = 'todo_item'
                and list_title = 'Synthetic stall set-up' and due_date = app.ist_today() + 3), 'each item becomes its own task for each member');
select test.ok((select array_agg(title order by list_position) from public.work_assignments where list_ref = :'list_ref' and member_id = 'PK-TT-2')
               = array['Book the table', 'Print the posters', 'Pack the books'], 'items keep their order');
select test.ok((select count(*) = 2 from public.notifications where event_type = 'work.assignment_received' and title = 'New to-do list')
               and (select count(*) = 2 from public.notifications where event_type = 'work.assignment_received'),
               'each member gets one notification for the whole list');
select test.ok(exists (select 1 from public.audit_log where event_type = 'work.todo_assigned' and target_id = :'list_ref'), 'the list is audited');
select set_config('request.jwt.claims', '{"sub":"85008500-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) = 3 from public.work_assignments), 'a member reads only their own items');
-- An item is handed in on its own.
select api.submit_my_work((select assignment_id from public.work_assignments where list_position = 1), 'Table booked.', null);
select test.ok((select count(*) = 1 from public.work_assignments where status = 'submitted'), 'one item is handed in without the others');
reset role;

-- ============================================================== SERIES ==
select set_config('request.jwt.claims', '{"sub":"85008500-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.create_task_series('tt_a', array['PK-TT-2'], 'task', 'Weekly synthetic report', 'Send the weekly synthetic report.',
                               null, 'weekly', app.ist_today()) ->> 'seriesId') as weekly \gset
select (api.create_task_series('tt_a', array['PK-TT-2', 'PK-TT-3'], 'todo', 'Daily synthetic checks', null,
                               array['Check the inbox', 'Check the shelf'], 'daily', app.ist_today(), app.ist_today() + 1) ->> 'seriesId') as daily \gset
reset role;
select test.ok((select count(*) = 1 from public.work_assignments where series_id = :'weekly' and due_date = app.ist_today()),
               'the first copy is issued at once');
select test.ok((select count(*) = 4 from public.work_assignments where series_id = :'daily' and task_type = 'todo_item'),
               'a repeating to-do list issues every item to every member');
select test.ok((select issued_count = 1 and next_due = app.ist_today() + 7 and status = 'active' from public.task_series where series_id = :'weekly'),
               'the series knows its next due date');

-- Visibility: the members and the department see the series; an outsider does not.
select set_config('request.jwt.claims', '{"sub":"85008500-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select array_agg(series_id) from public.task_series) = array[:'daily'], 'a member sees only the series they are in');
reset role;
select set_config('request.jwt.claims', '{"sub":"85008500-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.task_series), 'an outsider sees no series');
select test.expect_error(format('select api.stop_task_series(%L, %L)', :'weekly', 'Not needed now.'), 'TASK_SERIES_NOT_FOUND');
reset role;

-- The job issues nothing on the first copy's due date.
select test.ok(app.issue_due_task_series() = 0, 'nothing more is issued on the first copy''s due date');

-- A day later (the dates moved back by one): the daily list's second copy is issued, and the
-- list ends, because its end date is reached.
update public.task_series set first_due = first_due - 1, next_due = next_due - 1, ends_on = ends_on - 1 where series_id = :'daily';
select test.ok(app.issue_due_task_series() = 1, 'the job issues the copy that has come due');
-- (Both copies are dated today here, because the test moved the series back rather than the clock.)
select test.ok((select count(*) = 8 from public.work_assignments where series_id = :'daily' and due_date = app.ist_today()),
               'the new copy is due today, for every item and member');
select test.ok((select status = 'ended' and issued_count = 2 from public.task_series where series_id = :'daily'), 'the series ends at its end date');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-TT-3' and title = 'New to-do list'
                       and related_record_id in (select assignment_id from public.work_assignments where series_id = :'daily' and due_date = app.ist_today())),
               'members are told about the new copy');
select test.ok(app.issue_due_task_series() = 0, 'running the job again issues nothing twice');

-- Missed weeks: copies whose due date has passed are skipped, not issued late.
update public.task_series set first_due = first_due - 15, next_due = next_due - 15 where series_id = :'weekly';
select test.ok(app.issue_due_task_series() = 1, 'one copy is issued after missed weeks');
select test.ok((select due_date = app.ist_today() + 6 from public.work_assignments where series_id = :'weekly' order by assigned_at desc limit 1),
               'it is the next copy still to come');
select test.ok((select issued_count = 4 and next_due = app.ist_today() + 13 from public.task_series where series_id = :'weekly'),
               'skipped copies are counted');

-- A member leaves the department: the series stops and the creator is told.
delete from public.member_departments where member_id = 'PK-TT-2' and department_id = 'tt_a';
update public.task_series set first_due = first_due - 7, next_due = next_due - 7 where series_id = :'weekly';
select test.ok(app.issue_due_task_series() = 0, 'a copy that breaks the rules is not issued');
select test.ok((select status = 'stopped' and stop_reason like '%WORK_MEMBER_OUT_OF_DEPARTMENT%' from public.task_series where series_id = :'weekly'),
               'the series stops with the reason');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-TT-1' and event_type = 'work.series_stopped'),
               'the creator is told');
select test.ok(coalesce(current_setting('request.jwt.claims', true), '') in ('', '{"sub":"85008500-0000-0000-0000-000000000004"}'),
               'the job does not leave a creator''s identity behind');
insert into public.member_departments (member_id, department_id) values ('PK-TT-2', 'tt_a');

-- Stopping by hand.
select set_config('request.jwt.claims', '{"sub":"85008500-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.create_task_series('tt_a', array['PK-TT-2'], 'task', 'Monthly synthetic count', 'Count the synthetic shelf.',
                               null, 'monthly', app.ist_today()) ->> 'seriesId') as monthly \gset
select test.expect_error(format('select api.stop_task_series(%L, %L)', :'monthly', 'no'), 'TASK_SERIES_REASON_REQUIRED');
select test.ok((api.stop_task_series(:'monthly', 'Not needed any more.') ->> 'status') = 'stopped', 'the manager stops a series');
select test.expect_error(format('select api.stop_task_series(%L, %L)', :'monthly', 'Not needed any more.'), 'TASK_SERIES_NOT_ACTIVE');
reset role;
update public.task_series set first_due = first_due - 40, next_due = next_due - 40 where series_id = :'monthly';
select test.ok(app.issue_due_task_series() = 0 and (select count(*) = 1 from public.work_assignments where series_id = :'monthly'),
               'a stopped series issues nothing; the copy already issued stays');

-- The job and the internal helper are not callable by members.
set role authenticated;
select test.expect_error('select app.issue_due_task_series()', 'permission denied');
reset role;
