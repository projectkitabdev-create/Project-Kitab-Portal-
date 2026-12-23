-- =============================================================================
-- Migration 6500: the event timeline. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programs_education', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('65006500-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'u' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('65006500-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'u' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-EV-MGR', 'appointed_role', 'volunteer_management'), (2, 'PK-EV-POC', 'regular_member', 'volunteer_management'),
             (3, 'PK-EV-V1', 'regular_member', 'volunteer_management'), (4, 'PK-EV-V2', 'regular_member', 'volunteer_management'),
             (5, 'PK-EV-V3', 'regular_member', 'volunteer_management'), (6, 'PK-EV-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-EV-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-EV-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-EV-MGR', 'department_manager', 'volunteer_management');
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-EV-MGR');

\set mgr '{"sub":"65006500-0000-0000-0000-000000000001"}'
\set poc '{"sub":"65006500-0000-0000-0000-000000000002"}'
\set v1  '{"sub":"65006500-0000-0000-0000-000000000003"}'
\set v3  '{"sub":"65006500-0000-0000-0000-000000000005"}'
\set out '{"sub":"65006500-0000-0000-0000-000000000006"}'

\set v2  '{"sub":"65006500-0000-0000-0000-000000000004"}'

-- An event ten days away run by the POC, and an ordinary drive.
select test.ready_site('Community library', 'CP', 'PK-EV-POC') as site \gset
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select (api.create_drive('volunteer_management', 'event', 'Volfest', 'City auditorium', date_trunc('hour', now()) + interval '10 days',
        date_trunc('hour', now()) + interval '10 days 6 hours', 'The big day.', null, 'PK-EV-POC') ->> 'driveId') as e1 \gset
select (api.create_drive('volunteer_management', 'drive', 'Story hour', 'Community library', date_trunc('hour', now()) + interval '10 days',
        date_trunc('hour', now()) + interval '10 days 2 hours', 'Reading.', null, 'PK-EV-POC', :'site') ->> 'driveId') as d1 \gset
reset role;
select set_config('request.jwt.claims', :'v1', false); set role authenticated; select api.rsvp_drive(:'e1', true); reset role;

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format('select api.call_event_volunteers(%L)', :'e1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format('select api.set_event_list_locked(%L, true)', :'e1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.ok(not (api.my_needs() @> '[{"key":"events"}]'), 'someone outside the event has no event stages waiting');
reset role;
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.expect_error(format('select api.call_event_volunteers(%L)', :'d1'), 'EVENT_ONLY');
select test.expect_error(format('select api.set_event_list_locked(%L, true)', :'d1'), 'EVENT_ONLY');
reset role;
select test.ok(not has_function_privilege('anon', 'api.call_event_volunteers(text)', 'execute'), 'anon cannot call for volunteers');
select test.ok(not has_function_privilege('anon', 'api.set_event_list_locked(text, boolean)', 'execute'), 'anon cannot lock a list');
select test.ok(not has_function_privilege('anon', 'api.promote_event_standby(text, text)', 'execute'), 'anon cannot move someone off standby');

-- ================================================================ NEEDS YOU ==
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((select (e->>'count')::int = 3 from jsonb_array_elements(api.my_needs()) e where e->>'key' = 'events'),
               'ten days out, the call (late), roles and the lock are waiting on the POC');
reset role;

-- ================================================================ ALLOWED: the call ==
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((api.call_event_volunteers(:'e1') ->> 'told')::int = 4, 'the call reaches every active member except the POC and V1, who is going');
select test.expect_error(format('select api.call_event_volunteers(%L)', :'e1'), 'EVENT_ALREADY_CALLED');
reset role;
select test.ok((select count(*) = 4 from public.notifications where event_type = 'drive.volunteers_wanted'), 'four notices went out');
select test.ok(not exists (select 1 from public.notifications where event_type = 'drive.volunteers_wanted' and recipient_member_id in ('PK-EV-POC', 'PK-EV-V1')),
               'not to the POC or to someone already going');
select test.ok(exists (select 1 from public.audit_log where event_type = 'event.volunteers_called'), 'the call is audited');

-- ================================================================ ALLOWED: the lock and standby ==
update public.drives set capacity = 1 where drive_id = :'e1';
select set_config('request.jwt.claims', :'v2', false);
set role authenticated;
select test.ok((api.rsvp_drive(:'e1', true) ->> 'standby')::boolean, 'a full event takes a waitlist before the lock');
select api.rsvp_drive(:'e1', false);
reset role;
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((api.set_event_list_locked(:'e1', true) ->> 'locked')::boolean, 'the POC locks the list');
select test.ok((select (e->>'count')::int = 1 from jsonb_array_elements(api.my_needs()) e where e->>'key' = 'events'),
               'after the call and the lock, only roles are waiting');
reset role;
select set_config('request.jwt.claims', :'v2', false);
set role authenticated;
select test.ok((api.rsvp_drive(:'e1', true) ->> 'standby')::boolean, 'after the lock a sign-up joins on standby, even when full');
reset role;
select test.ok(exists (select 1 from public.notifications where event_type = 'drive.standby_joined' and recipient_member_id = 'PK-EV-POC'), 'the POC is told');
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((select r.standby from api.drive_register(:'e1') r where r.member_id = 'PK-EV-V2'), 'the register shows standby');
select test.expect_error(format('select api.promote_event_standby(%L, %L)', :'e1', 'PK-EV-V2'), 'DRIVE_FULL');
select test.expect_error(format('select api.promote_event_standby(%L, %L)', :'e1', 'PK-EV-V1'), 'EVENT_NOT_ON_STANDBY');
reset role;
update public.drives set capacity = 2 where drive_id = :'e1';
select set_config('request.jwt.claims', :'v3', false);
set role authenticated;
select test.expect_error(format('select api.promote_event_standby(%L, %L)', :'e1', 'PK-EV-V2'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((api.promote_event_standby(:'e1', 'PK-EV-V2') ->> 'ok')::boolean, 'the POC moves V2 onto the list once there is a place');
reset role;
select test.ok(not (select standby from public.drive_rsvps where drive_id = :'e1' and member_id = 'PK-EV-V2'), 'V2 is no longer on standby');

-- ================================================================ Unlocking ==
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok(not (api.set_event_list_locked(:'e1', false) ->> 'locked')::boolean, 'a manager can unlock ten days out');
select api.set_event_list_locked(:'e1', true);
reset role;
update public.drives set starts_at = now() + interval '1 day', ends_at = now() + interval '1 day 4 hours' where drive_id = :'e1';
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error(format('select api.set_event_list_locked(%L, false)', :'e1'), 'EVENT_UNLOCK_TOO_LATE');
reset role;

-- ================================================================ Standby at closing ==
-- V3 joins on standby and never comes: closing does not mark them a no-show; V1 (on the list) is.
select set_config('request.jwt.claims', :'v3', false); set role authenticated; select api.rsvp_drive(:'e1', true); reset role;
select set_config('request.jwt.claims', :'mgr', false); set role authenticated;
select test.ok((select going = 2 from api.drive_going_counts() where drive_id = :'e1'), 'places count only people on the list');
reset role;
update public.drives set briefed_at = now() - interval '3 days', starts_at = now() - interval '5 hours', ends_at = now() - interval '1 hour' where drive_id = :'e1';
select set_config('request.jwt.claims', :'poc', false); set role authenticated;
select api.record_drive_attendance(:'e1', 'PK-EV-V2', now() - interval '5 hours', now() - interval '1 hour');
select api.close_drive(:'e1');
reset role;
select test.ok((select outcome is null from public.drive_rsvps where drive_id = :'e1' and member_id = 'PK-EV-V3'), 'standby who did not come is not a no-show');
select test.ok((select outcome = 'no_show' from public.drive_rsvps where drive_id = :'e1' and member_id = 'PK-EV-V1'), 'someone on the list who did not come is');
