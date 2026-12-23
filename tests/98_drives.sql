-- =============================================================================
-- Migration 1700: Drives and events. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh). Times are moved directly
-- (as the superuser) to walk one drive from planning to close.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('operations', 'Operations'), ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values
  ('operations', 'vm', 'Volunteer Management', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('88888888-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'poc@example.org'), (3, 'v1@example.org'), (4, 'v2@example.org'),
             (5, 'v3@example.org'), (6, 'v4@example.org'), (7, 'gdm@example.org'), (8, 'out@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-MGR', '88888888-0000-0000-0000-000000000001', 'Synthetic VM Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'vm'),
  ('PK-POC', '88888888-0000-0000-0000-000000000002', 'Synthetic POC',        'poc@example.org', 'regular_member', 'active', 'tier_2', 'vm'),
  ('PK-V1',  '88888888-0000-0000-0000-000000000003', 'Synthetic Volunteer 1', 'v1@example.org', 'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-V2',  '88888888-0000-0000-0000-000000000004', 'Synthetic Volunteer 2', 'v2@example.org', 'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-V3',  '88888888-0000-0000-0000-000000000005', 'Synthetic Volunteer 3', 'v3@example.org', 'regular_member', 'active', 'tier_1', 'gd'),
  ('PK-V4',  '88888888-0000-0000-0000-000000000006', 'Synthetic Volunteer 4', 'v4@example.org', 'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-GDM', '88888888-0000-0000-0000-000000000007', 'Synthetic GD Manager', 'gdm@example.org', 'appointed_role', 'active', null,     'gd');
insert into public.member_departments (member_id, department_id) values
  ('PK-MGR', 'vm'), ('PK-POC', 'vm'), ('PK-V1', 'vm'), ('PK-V2', 'vm'), ('PK-V3', 'gd'), ('PK-V4', 'vm'), ('PK-GDM', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-MGR', 'PK-POC', 'PK-V1', 'PK-V2', 'PK-V3', 'PK-V4', 'PK-GDM']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MGR', 'department_manager', 'vm'), ('PK-GDM', 'department_manager', 'gd');
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-MGR');

-- ================================================================== PLAN ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.expect_error($q$select api.rsvp_drive('DRV-NONE', true)$q$, 'NOT_');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.create_drive('vm', 'drive', 'Reading circle', 'Community library, CP', now() + interval '5 days', now() + interval '5 days 2 hours')$q$, 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error($q$insert into public.drives (department_id, title, location, starts_at, ends_at, poc_member_id, created_by_member_id)
                            values ('vm', 'Sneaky', 'Nowhere', now() + interval '1 day', now() + interval '1 day 1 hour', 'PK-V1', 'PK-V1')$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.expect_error($q$select api.create_drive('vm', 'drive', 'Reading circle', 'Community library, CP', now() + interval '5 days', now() + interval '5 days 2 hours')$q$, 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;

select test.ready_site('Community library', 'CP', 'PK-POC') as site \gset
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format($q$select api.create_drive('vm', 'drive', 'Reading circle', 'Community library, CP', now() - interval '1 hour', now() + interval '1 hour', '', null, null, %L)$q$, :'site'), 'DRIVE_MUST_BE_IN_FUTURE');
select test.expect_error(format($q$select api.create_drive('vm', 'drive', 'Reading circle', 'Community library, CP', now() + interval '5 days', now() + interval '4 days', '', null, null, %L)$q$, :'site'), 'DRIVE_TIMES_INVALID');
select test.expect_error(format($q$select api.create_drive('vm', 'drive', 'Reading circle', 'Community library, CP', now() + interval '5 days', now() + interval '5 days 13 hours', '', null, null, %L)$q$, :'site'), 'DRIVE_TIMES_INVALID');
select test.expect_error($q$select api.create_drive('vm', 'party', 'Reading circle', 'Community library, CP', now() + interval '5 days', now() + interval '5 days 2 hours')$q$, 'DRIVE_KIND_INVALID');
select test.expect_error(format($q$select api.create_drive('vm', 'drive', 'Reading circle', 'Community library, CP', now() + interval '5 days', now() + interval '5 days 2 hours', '', null, 'PK-NOBODY', %L)$q$, :'site'), 'DRIVE_POC_INVALID');
select test.expect_error($q$select api.create_drive('vm', 'drive', 'Reading circle', 'CP', now() + interval '5 days', now() + interval '5 days 2 hours')$q$, 'DRIVE_SITE_REQUIRED');
select (api.create_drive('vm', 'drive', 'Reading circle', 'Community library, CP', now() + interval '5 days', now() + interval '5 days 2 hours',
        'Bring the picture-book kit.', 3, 'PK-POC', :'site') ->> 'driveId') as d1 \gset
reset role;
select test.ok((select poc_member_id = 'PK-POC' and status = 'open' and capacity = 3 from public.drives where drive_id = :'d1'), 'the manager plans a drive with a POC and 3 places');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-POC' and event_type = 'drive.poc_assigned'), 'the POC is told');
select test.ok(exists (select 1 from public.audit_log where event_type = 'drive.created' and target_id = :'d1'), 'planning is audited');

-- A map pin on the drive: its runners set it; a volunteer from elsewhere cannot.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error(format('select api.set_drive_location(%L, 28.6, 77.2)', :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format('select api.set_drive_location(%L, 51.5, -0.12)', :'d1'), 'PLACE_PIN_OUTSIDE_INDIA');
select test.expect_error(format('select api.set_drive_location(%L, 28.6, null)', :'d1'), 'PLACE_PIN_INVALID');
select api.set_drive_location(:'d1', 28.6315, 77.2167);
reset role;
select test.ok((select lat = 28.631500 and lng = 77.216700 from public.drives where drive_id = :'d1'), 'the drive has its pin');

-- ================================================================== RSVP ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.ok((select count(*) from public.drives) = 0, 'a Google account without a membership sees no drives');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((select count(*) from public.drives) = 1, 'a volunteer from another department sees the drive');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.rsvp_drive(:'d1', true) ->> 'status') = 'going', 'volunteer 1 is going');
select test.ok((api.rsvp_drive(:'d1', true) ->> 'unchanged')::boolean, 'saying going twice changes nothing');
select test.expect_error(format($q$select api.confirm_drive(%L)$q$, :'d1'), 'DRIVE_CONFIRM_NOT_OPEN');
select test.expect_error(format($q$select api.tell_drive_running_late(%L)$q$, :'d1'), 'DRIVE_LATE_NOTICE_TOO_EARLY');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000004"}', false);
set role authenticated;
select api.rsvp_drive(:'d1', true);
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.rsvp_drive(:'d1', true);
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
-- A full drive takes a waitlist (migration 28100).
select test.ok((api.rsvp_drive(:'d1', true) ->> 'standby')::boolean, 'a full drive puts the next person on the waitlist');
select api.rsvp_drive(:'d1', false);
select test.expect_error(format($q$select api.rsvp_drive(%L, false)$q$, :'d1'), 'DRIVE_RSVP_NOT_FOUND');
select test.ok((select going = 3 from api.drive_going_counts() where drive_id = :'d1'), 'everyone sees how many are going');
select test.ok((select count(*) from public.drive_rsvps where status = 'going') = 0, 'a volunteer cannot see who else is going');
select test.expect_error(format($q$select * from api.drive_register(%L)$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok(not (api.rsvp_drive(:'d1', false) ->> 'lateNotice')::boolean, 'pulling out 5 days before is not a late cancellation');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.rsvp_drive(:'d1', true) ->> 'status') = 'going', 'the freed place goes to volunteer 3');
select test.ok((select count(*) from public.drive_rsvps) = 1, 'volunteer 3 sees only their own RSVP');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from public.drive_rsvps where drive_id = :'d1') = 4, 'the POC sees every RSVP');
select test.ok((select count(*) from api.drive_register(:'d1') where display_name like 'Synthetic%') = 4, 'the POC''s register has names');
select test.expect_error(format($q$select api.send_drive_reminders(%L)$q$, :'d1'), 'DRIVE_CONFIRM_NOT_OPEN');
reset role;

-- ============================================== 20 HOURS BEFORE: CONFIRM ==
update public.drives set starts_at = now() + interval '20 hours', ends_at = now() + interval '22 hours' where drive_id = :'d1';
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.confirm_drive(:'d1') ->> 'confirmedAt') is not null, 'inside 48 hours volunteer 1 confirms');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.send_drive_reminders(:'d1') ->> 'reminded')::int = 1, 'reminders go only to those not yet confirmed (not the POC)');
select test.expect_error(format($q$select api.record_drive_attendance(%L, 'PK-V1', now())$q$, :'d1'), 'DRIVE_NOT_BRIEFED');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-V3' and event_type = 'drive.confirm_reminder')
               and not exists (select 1 from public.notifications where recipient_member_id = 'PK-V1' and event_type = 'drive.confirm_reminder'),
               'volunteer 3 is reminded, volunteer 1 is not');
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.rsvp_drive(:'d1', false) ->> 'lateNotice')::boolean, 'pulling out under 24 hours before is a late cancellation');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-POC' and event_type = 'drive.late_cancellation'), 'the POC hears about it');
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.rsvp_drive(:'d1', true);
reset role;
select test.ok((select not cancelled_late from public.drive_rsvps where drive_id = :'d1' and member_id = 'PK-V3'), 'coming back clears the late cancellation');
update public.drives set capacity = null where drive_id = :'d1';
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000006"}', false);
set role authenticated;
select api.rsvp_drive(:'d1', true);
reset role;

-- ======================================================== BRIEFING ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.mark_drive_briefed(%L)$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.mark_drive_briefed(%L)$q$, :'d1'), 'DRIVE_BRIEF_MISSING');
select api.save_drive_brief(:'d1', 'Main gate', 'Call the POC on the group');
select test.ok((api.mark_drive_briefed(:'d1') ->> 'briefedAt') is not null, 'the POC marks the briefing done');
select test.expect_error(format($q$select api.record_drive_attendance(%L, 'PK-V1', now())$q$, :'d1'), 'DRIVE_NOT_STARTED');
reset role;

-- ========================================== 1 HOUR BEFORE: RUNNING LATE ==
update public.drives set starts_at = now() + interval '1 hour', ends_at = now() + interval '3 hours' where drive_id = :'d1';
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.tell_drive_running_late(:'d1') ->> 'lateNoticeAt') is not null, 'volunteer 1 says they are running late');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-POC' and event_type = 'drive.running_late' and priority = 'high'),
               'the POC gets a high-priority note');

-- ======================================== THE DRIVE HAS HAPPENED (2 hours) ==
update public.drives set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where drive_id = :'d1';
-- Keep volunteer 1's notice where it was relative to the drive: an hour before the start.
update public.drive_rsvps set late_notice_at = now() - interval '4 hours' where drive_id = :'d1' and member_id = 'PK-V1';
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error(format($q$select api.tell_drive_running_late(%L)$q$, :'d1'), 'DRIVE_LATE_NOTICE_TOO_LATE');
select test.expect_error(format($q$select api.rsvp_drive(%L, false)$q$, :'d1'), 'DRIVE_ALREADY_STARTED');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select starts_at as s1 from public.drives where drive_id = :'d1' \gset
select test.expect_error(format($q$select api.record_drive_attendance(%L, 'PK-V1', %L::timestamptz - interval '5 hours')$q$, :'d1', :'s1'), 'DRIVE_ATTENDANCE_TIME_INVALID');
select test.expect_error(format($q$select api.record_drive_attendance(%L, 'PK-V1', %L::timestamptz, %L::timestamptz - interval '1 minute')$q$, :'d1', :'s1', :'s1'), 'DRIVE_ATTENDANCE_TIME_INVALID');
select test.expect_error(format($q$select api.record_drive_attendance(%L, 'PK-V2', %L::timestamptz)$q$, :'d1', :'s1'), 'DRIVE_RSVP_NOT_FOUND');
-- Volunteer 1: 30 minutes late WITH notice, 1 h 40 on location → 1.5 hours.
select api.record_drive_attendance(:'d1', 'PK-V1', (:'s1'::timestamptz + interval '30 minutes'));
select test.expect_error(format($q$select api.close_drive(%L)$q$, :'d1'), 'DRIVE_ATTENDANCE_OPEN');
select api.record_drive_attendance(:'d1', 'PK-V1', (:'s1'::timestamptz + interval '30 minutes'), (:'s1'::timestamptz + interval '2 hours 10 minutes'));
-- Volunteer 3: 20 minutes late WITHOUT notice → doesn't count.
select api.record_drive_attendance(:'d1', 'PK-V3', (:'s1'::timestamptz + interval '20 minutes'), (:'s1'::timestamptz + interval '2 hours'));
-- The POC: on time, stays 3 hours for cleanup → capped at 2.5 hours; their own hours go to a reviewer.
select api.record_drive_attendance(:'d1', 'PK-POC', (:'s1'::timestamptz - interval '10 minutes'), (:'s1'::timestamptz + interval '2 hours 50 minutes'));
-- Volunteer 4 recorded by mistake, then removed → a no-show.
select api.record_drive_attendance(:'d1', 'PK-V4', :'s1'::timestamptz, (:'s1'::timestamptz + interval '1 hour'));
select test.ok((api.remove_drive_attendance(:'d1', 'PK-V4') ->> 'ok')::boolean, 'a mistaken entry is removed');
select test.expect_error(format($q$select api.cancel_drive(%L, 'Rain stopped play today')$q$, :'d1'), 'DRIVE_HAS_ATTENDANCE');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from public.drive_attendance) = 1, 'volunteer 1 sees only their own attendance');
select test.expect_error($q$update public.drive_attendance set arrived_at = now()$q$, 'permission denied');
select test.expect_error(format($q$select api.close_drive(%L)$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.record_drive_attendance(%L, 'PK-V1', now())$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error(format($q$select api.submit_drive_feedback(%L, 5, 'Fun', '')$q$, :'d1'), 'DRIVE_FEEDBACK_ATTENDEES_ONLY');
reset role;

-- ================================================================= CLOSE ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.close_drive(:'d1') as closed \gset
select test.ok((:'closed'::jsonb ->> 'counted')::int = 2 and (:'closed'::jsonb ->> 'late')::int = 1 and (:'closed'::jsonb ->> 'noShows')::int = 1,
               'closing counts 2, 1 late, 1 no-show');
select test.expect_error(format($q$select api.close_drive(%L)$q$, :'d1'), 'DRIVE_NOT_OPEN');
select test.expect_error(format($q$select api.record_drive_attendance(%L, 'PK-V1', now())$q$, :'d1'), 'DRIVE_NOT_OPEN');
reset role;
select test.ok((select status = 'approved' and approved_hours = 1.5 and reviewer_member_id = 'PK-POC' and activity_id = 'drive_attendance'
                from public.volunteering_entries where member_id = 'PK-V1'), 'volunteer 1 gets 1.5 approved hours (late with notice still counts)');
select test.ok((select total_approved_hours = 1.5 from public.volunteering_ledgers where member_id = 'PK-V1'), 'the hours reach volunteer 1''s total');
select test.ok((select status = 'pending_review' and calculated_hours = 2.5 and approved_hours = 0 from public.volunteering_entries where member_id = 'PK-POC'),
               'the POC''s own 2.5 hours (capped) wait for a reviewer');
select test.ok((select outcome = 'late_not_counted' and hours = 0 and entry_id is null from public.drive_attendance where member_id = 'PK-V3'),
               'volunteer 3 was late without notice: no hours');
select test.ok(not exists (select 1 from public.volunteering_entries where member_id = 'PK-V3'), 'and no volunteering entry');
select test.ok((select outcome = 'no_show' from public.drive_rsvps where drive_id = :'d1' and member_id = 'PK-V4'), 'volunteer 4 is a no-show');
select test.ok((select outcome is null from public.drive_rsvps where drive_id = :'d1' and member_id = 'PK-V2'), 'an early cancellation is not a no-show');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-V1' and event_type = 'drive.hours_added'), 'volunteer 1 is told their hours were added');
select test.ok(exists (select 1 from public.audit_log where event_type = 'drive.closed' and target_id = :'d1'), 'closing is audited');
select test.expect_error($q$insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
       activity_completed_at, calculated_hours, max_awarded_hours, output_description, unique_reference, review_route, late_band, review_due_at)
       select member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date, activity_completed_at, 1, 1,
              output_description, unique_reference, review_route, late_band, review_due_at from public.volunteering_entries where member_id = 'PK-V1'$q$,
       'volunteering_unique_activity_uq');

-- ============================================================== FEEDBACK ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.submit_drive_feedback(%L, 6, 'Fun', '')$q$, :'d1'), 'DRIVE_FEEDBACK_RATING_INVALID');
select test.ok((api.submit_drive_feedback(:'d1', 5, 'The children loved the stories.', 'More picture books.') ->> 'ok')::boolean, 'volunteer 1 sends feedback');
select test.expect_error(format($q$select api.submit_drive_feedback(%L, 4, 'Again', '')$q$, :'d1'), 'DRIVE_FEEDBACK_ALREADY_SENT');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.submit_drive_feedback(:'d1', 3, '', 'Start on time.');
select test.ok((select count(*) from public.drive_feedback) = 1, 'a volunteer sees only their own feedback');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) = 2 and avg(rating) = 4 from public.drive_feedback where drive_id = :'d1'), 'the POC reads all the feedback');
select test.expect_error(format($q$select api.set_drive_photo_link(%L, 'http://photos.example.org/drive')$q$, :'d1'), 'DRIVE_PHOTO_URL_INVALID');
select test.ok((api.set_drive_photo_link(:'d1', 'https://drive.example.org/folder/reading-circle') ->> 'ok')::boolean, 'the POC adds the photo folder link');
reset role;

-- ====================================== NEXT DRIVE: NO-SHOW COUNT, CANCEL ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.create_drive('vm', 'event', 'Volfest helpers', 'SRM campus', now() + interval '10 days', now() + interval '10 days 6 hours') ->> 'driveId') as d2 \gset
reset role;
select test.ok((select poc_member_id = 'PK-MGR' and kind = 'event' from public.drives where drive_id = :'d2'), 'with no POC named, the planner is the POC');
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000006"}', false);
set role authenticated;
select api.rsvp_drive(:'d2', true);
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select past_no_shows = 1 from api.drive_register(:'d2') where member_id = 'PK-V4'), 'the register shows volunteer 4 missed a drive before');
select test.expect_error(format($q$select api.cancel_drive(%L, 'Rain')$q$, :'d2'), 'DRIVE_CANCEL_REASON_REQUIRED');
select test.ok((api.cancel_drive(:'d2', 'The venue moved the date.') ->> 'status') = 'cancelled', 'the manager cancels the event');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-V4' and event_type = 'drive.cancelled'), 'people going are told');
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.rsvp_drive(%L, true)$q$, :'d2'), 'DRIVE_NOT_OPEN');
reset role;
