-- =============================================================================
-- Migration 20261221000100: meetings and typed minutes. SYNTHETIC identities only.
-- =============================================================================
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
-- A1 directs department A, MGR manages it; A2 is a volunteer in it; B1 is outside; HR is an org lead.

select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.schedule_meeting('mc_a', 'Weekly', '', now() + interval '1 day', 60, '', null, array['PK-MC-A1'])$q$, 'MEETING_NOT_ALLOWED');
select test.expect_error($q$select api.meeting_people()$q$, 'MEETING_NOT_ALLOWED');
select test.expect_error($q$select * from public.meetings$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error($q$select api.schedule_meeting('mc_b', 'Other dept', '', now() + interval '1 day', 60, '', null, array['PK-MC-A1'])$q$, 'MEETING_NOT_ALLOWED');
select test.expect_error($q$select api.schedule_meeting('mc_a', 'Bad link', '', now() + interval '1 day', 60, '', 'https://example.org/x', array['PK-MC-A1'])$q$, 'MEETING_INVALID');
select test.expect_error($q$select api.schedule_meeting('mc_a', 'Alone', '', now() + interval '1 day', 60, '', null, array[]::text[])$q$, 'MEETING_INVITEES_INVALID');
select api.schedule_meeting('mc_a', 'Weekly check-in', 'Books for Saturday', now() + interval '1 day', 60, 'Library',
                            'https://meet.google.com/abc-defg-hij', array['PK-MC-A2']) ->> 'meetingId' as mt \gset
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-MC-A2' and module = 'meetings'), 'invitees are told');

-- Invitees read; others do not; only the runners write.
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok((api.meeting(:'mt') ->> 'canRun')::boolean is false and jsonb_array_length(api.my_meetings() -> 'meetings') = 1, 'an invitee reads it');
select test.expect_error(format('select api.save_minutes(%L, %L)', :'mt', 'Mine'), 'MEETING_NOT_FOUND');
select test.expect_error(format('select api.cancel_meeting(%L)', :'mt'), 'MEETING_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error(format('select api.meeting(%L)', :'mt'), 'MEETING_NOT_FOUND');
select test.ok(jsonb_array_length(api.my_meetings() -> 'meetings') = 0, 'not invited, not listed');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(api.meeting(:'mt') ->> 'title' = 'Weekly check-in', 'an org lead reads it');
reset role;

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error(format('select api.save_minutes(%L, %L)', :'mt', ''), 'MINUTES_INVALID');
select api.save_minutes(:'mt', 'We agreed the list.', array['Take 40 books', ' '], array['PK-MC-A2', 'PK-MC-MGR']);
select test.ok(api.meeting(:'mt') ->> 'status' = 'minuted' and jsonb_array_length(api.meeting(:'mt') -> 'decisions') = 1, 'minutes and decisions saved');
select api.add_meeting_action(:'mt', 'Pack the books', 'PK-MC-A2', current_date + 3, 'mc_a') ->> 'assignmentId' as wa \gset
select api.add_meeting_action(:'mt', 'Ask the librarian', 'PK-MC-MGR');
select test.expect_error(format('select api.add_meeting_action(%L, %L, %L)', :'mt', 'Not invited', 'PK-MC-B1'), 'MEETING_ACTION_INVALID');
select test.ok(jsonb_array_length(api.meeting(:'mt') -> 'actions') = 2, 'both actions listed');
select test.expect_error(format('select api.cancel_meeting(%L)', :'mt'), 'MEETING_NOT_OPEN');
reset role;
select test.ok(exists (select 1 from public.work_assignments where assignment_id = :'wa' and member_id = 'PK-MC-A2'), 'the action became a Work task');

-- The calendar feed carries it for the invitee.
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.reset_calendar_feed() ->> 'token' as tok \gset
reset role;
set role anon;
select test.ok(position('Weekly check-in' in api.calendar_feed(:'tok')) > 0, 'the meeting is in the calendar feed');
reset role;
