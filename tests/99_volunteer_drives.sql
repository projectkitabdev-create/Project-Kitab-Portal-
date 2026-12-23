-- Volunteers on drives: shared places, one waitlist, attendance and hours. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('integrated_operations', 'Integrated Operations') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('integrated_operations', 'volunteer_management', 'Volunteer Management', 'active'), ('integrated_operations', 'vd_x', 'Department X', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97059706-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'vd' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 30) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-VD-' || r, ('97059706-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'vd' || n || '@example.org',
       case when n = 1 then 'appointed_role' else 'regular_member' end, 'active', case when n > 1 then 'tier_1' end, d
from (values (1, 'HEAD', 'volunteer_management'), (2, 'POC', 'volunteer_management'), (3, 'M1', 'vd_x'), (4, 'M2', 'vd_x')) v(n, r, d);
insert into public.member_departments (member_id, department_id) select member_id, primary_department_id from public.members where member_id like 'PK-VD-%';
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-VD-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-VD-HEAD', 'department_manager', 'volunteer_management');
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id) values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-VD-HEAD');
-- 20 to 23 approved adults, 24 an approved under-18 with 7 days left, 25 still waiting.
insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, consent_due_on, guidelines_version)
select 'VOL-VD' || n, ('97059706-0000-0000-0000-0000000000' || n)::uuid, 'Synthetic Volunteer ' || n, 'Pune', 'Aundh', 'friend', n = 24,
       case when n = 25 then 'waiting' else 'approved' end, case when n = 24 then 'needed' else 'not_needed' end,
       case when n = 24 then (now() at time zone 'Asia/Kolkata')::date + 7 end, '2026-12'
from generate_series(20, 25) n;
insert into public.volunteer_private (volunteer_id, email_lower, phone)
select 'VOL-VD' || n, 'vd' || n || '@example.org', case when n <> 24 then '+9198765432' || n end from generate_series(20, 25) n;

create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97059706-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.as_user(int) to authenticated;
-- One drive as the signed-in volunteer sees it.
create function test.seen(p text) returns jsonb language sql as $$
  select x from jsonb_array_elements(api.volunteer_drives() -> 'drives') x where x ->> 'driveId' = p $$;
grant execute on function test.seen(text) to authenticated;

select date_trunc('hour', now()) + interval '5 days' as t \gset
select test.ready_site('12 Secret Lane', 'Aundh', 'PK-VD-POC') as s1, test.ready_site('9 Other Road', null, 'PK-VD-POC') as s2, test.ready_site('3 Later Road', null, 'PK-VD-POC') as s3 \gset
set role authenticated;
select test.as_user(1);
select api.create_drive('volunteer_management', 'drive', 'Reading drive', '12 Secret Lane, Aundh', :'t', :'t'::timestamptz + interval '3 hours', 'Ring the side bell.', 2, 'PK-VD-POC', :'s1') ->> 'driveId' as d1 \gset
select api.create_drive('volunteer_management', 'drive', 'Overlapping drive', '9 Other Road', :'t'::timestamptz + interval '2 hours', :'t'::timestamptz + interval '4 hours', '', null, 'PK-VD-POC', :'s2') ->> 'driveId' as d2 \gset
select api.create_drive('volunteer_management', 'drive', 'Later drive', '3 Later Road', :'t'::timestamptz + interval '5 days', :'t'::timestamptz + interval '5 days 2 hours', '', null, 'PK-VD-POC', :'s3') ->> 'driveId' as d3 \gset

-- A new drive is open from the start and shows the site's city (its sector too, when it has one).
select test.as_user(20);
select test.ok(jsonb_array_length(api.volunteer_drives() -> 'drives') = 3 and test.seen(:'d1') ->> 'area' = 'Synthetic Site Town', 'a new drive shows to volunteers with its city only');
select test.as_user(2);
select api.set_drive_volunteers(d, false, null) from unnest(array[:'d1', :'d2', :'d3']) d;

-- Closed to volunteers until someone who runs the drive opens it again.
select test.as_user(20);
select test.ok(api.volunteer_drives() -> 'drives' = '[]'::jsonb, 'a closed drive is not shown to volunteers');
select test.expect_error(format($q$select api.volunteer_join_drive(%L)$q$, :'d1'), 'DRIVE_NOT_FOUND');
select test.expect_error(format($q$select api.set_drive_volunteers(%L, true, 'Aundh')$q$, :'d1'), 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(3);
select test.expect_error(format($q$select api.set_drive_volunteers(%L, true, 'Aundh')$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error($q$select api.volunteer_drives()$q$, 'NOT_A_VOLUNTEER');
select test.expect_error(format($q$select api.volunteer_join_drive(%L)$q$, :'d1'), 'NOT_A_VOLUNTEER');
select test.as_user(2);
select test.expect_error(format($q$select api.set_drive_volunteers(%L, true, ' ')$q$, :'d1'), 'DRIVE_VOLUNTEER_AREA_REQUIRED');
select api.set_drive_volunteers(d, true, 'Aundh, Pune') from unnest(array[:'d1', :'d2', :'d3']) d;

-- What a volunteer sees before and after having a place.
select test.as_user(20);
select test.ok(test.seen(:'d1') ->> 'area' = 'Aundh, Pune' and (test.seen(:'d1') ->> 'placesLeft')::int = 2 and (test.seen(:'d1') ->> 'canJoin')::boolean, 'an open drive shows its area and places left');
select test.ok(api.volunteer_drives()::text not like '%Secret Lane%' and api.volunteer_drives()::text not like '%side bell%', 'no address or details without a place');
select test.ok((api.volunteer_join_drive(:'d1') ->> 'standby')::boolean = false, 'an approved volunteer takes a place');
select test.ok(test.seen(:'d1') #>> '{place,location}' = '12 Secret Lane, Aundh' and test.seen(:'d1') #>> '{place,leadName}' = 'Synthetic POC', 'a place shows the address and drive lead');
select test.ok((api.volunteer_join_drive(:'d1') ->> 'unchanged')::boolean, 'joining twice changes nothing');
select test.ok((test.seen(:'d2') ->> 'clash')::boolean, 'an overlapping drive is marked');
select test.expect_error(format($q$select api.volunteer_join_drive(%L)$q$, :'d2'), 'VOLUNTEER_DRIVE_CLASH');
select test.as_user(25);
select test.ok(test.seen(:'d1') is not null and not (test.seen(:'d1') ->> 'canJoin')::boolean, 'someone waiting for approval can look');
select test.expect_error(format($q$select api.volunteer_join_drive(%L)$q$, :'d1'), 'VOLUNTEER_NOT_APPROVED');
-- Under 18: only within their 7 days.
select test.as_user(24);
select test.expect_error(format($q$select api.volunteer_join_drive(%L)$q$, :'d3'), 'VOLUNTEER_CONSENT_NEEDED');
select test.ok((api.volunteer_join_drive(:'d1') ->> 'standby')::boolean = false, 'an under-18 joins within the 7 days');

-- Two places, both held by volunteers. A member and then two volunteers wait in one line.
select test.as_user(3);
select test.ok((api.rsvp_drive(:'d1', true) ->> 'standby')::boolean, 'volunteers fill places for members too');
select test.ok((select going = 2 from api.drive_going_counts() c where c.drive_id = :'d1'), 'the count includes volunteers');
select test.as_user(21);
select test.ok((api.volunteer_join_drive(:'d1') ->> 'standby')::boolean, 'a full drive gives a volunteer the waitlist');
select test.ok(test.seen(:'d1') -> 'place' is null, 'no address on the waitlist');
select test.expect_error(format($q$select api.volunteer_confirm_drive(%L)$q$, :'d1'), 'DRIVE_RSVP_NOT_FOUND');
select test.as_user(22);
select api.volunteer_join_drive(:'d1');
select test.as_user(20);
select test.ok((api.volunteer_leave_drive(:'d1') ->> 'lateNotice')::boolean = false, 'a volunteer pulls out in good time');
reset role;
select test.ok((select not standby from public.drive_rsvps where drive_id = :'d1' and member_id = 'PK-VD-M1')
  and (select standby from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD21'), 'the longest wait wins, here a member');
set role authenticated;
select test.as_user(3); select api.rsvp_drive(:'d1', false);
reset role;
select test.ok((select not standby from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD21')
  and (select standby from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD22'), 'then the volunteer who waited longest');
-- Pausing someone gives their place to the next.
set role authenticated;
select test.as_user(1);
select api.volunteer_decide('VOL-VD21', 'pause', 'Synthetic reason');
reset role;
select test.ok((select status = 'cancelled' from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD21')
  and (select not standby from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD22'), 'a paused volunteer gives up their place to the next');
set role authenticated;
select test.as_user(21);
select test.ok(jsonb_array_length(api.volunteer_drives() -> 'drives') = 1, 'a paused volunteer sees only their own drives');
select test.expect_error(format($q$select api.volunteer_join_drive(%L)$q$, :'d1'), 'VOLUNTEER_NOT_APPROVED');
-- Joining and leaving again and again stops.
select test.as_user(23);
select api.volunteer_join_drive(:'d3'), api.volunteer_leave_drive(:'d3') from generate_series(1, 5);
select test.expect_error(format($q$select api.volunteer_join_drive(%L)$q$, :'d3'), 'VOLUNTEER_TOO_MANY_CHANGES');
select test.as_user(2);
select test.expect_error(format($q$select api.set_drive_volunteers(%L, false, null)$q$, :'d1'), 'DRIVE_HAS_VOLUNTEERS');
select test.ok((api.set_drive_volunteers(:'d3', false, null) ->> 'ok')::boolean, 'an empty drive can be closed to volunteers again');

-- The drive desk.
select test.ok(jsonb_array_length(api.drive_volunteers(:'d1')) = 4 and exists (select 1 from jsonb_array_elements(api.drive_volunteers(:'d1')) v
  where v ->> 'member_id' = 'VOL-VD24' and (v ->> 'under18')::boolean and not (v ->> 'consent_in')::boolean), 'the drive lead sees volunteers and missing consent');
select test.ok(api.drive_volunteers(:'d1')::text not like '%9876%' and api.drive_volunteers(:'d1')::text not like '%@%', 'the list has no contact details');
select test.ok(api.drive_volunteer_phone(:'d1', 'VOL-VD22') ->> 'phone' = '+919876543222', 'the drive lead opens one phone number');
select test.expect_error(format($q$select api.drive_volunteer_phone(%L, 'VOL-VD20')$q$, :'d1'), 'VOLUNTEER_NOT_FOUND');
select test.as_user(4);
select test.expect_error(format($q$select api.drive_volunteers(%L)$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.drive_volunteer_phone(%L, 'VOL-VD22')$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.record_volunteer_attendance(%L, 'VOL-VD22', now())$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.promote_volunteer_standby(%L, 'VOL-VD22')$q$, :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'volunteers.phone_opened' and target_id = 'VOL-VD22' and actor_member_id = 'PK-VD-POC'), 'opening a phone number is recorded');
-- A locked list: volunteers wait until the desk moves them on.
update public.drives set kind = 'event', list_locked_at = now(), capacity = 3 where drive_id = :'d1';
set role authenticated;
select test.as_user(20);
select test.ok((api.volunteer_join_drive(:'d1') ->> 'standby')::boolean and (test.seen(:'d1') ->> 'placesLeft')::int = 0, 'a locked list means the waitlist');
select test.as_user(2);
select test.ok((api.promote_volunteer_standby(:'d1', 'VOL-VD20') ->> 'ok')::boolean, 'the desk moves a volunteer onto the list');
select test.expect_error(format($q$select api.promote_volunteer_standby(%L, 'VOL-VD20')$q$, :'d1'), 'EVENT_NOT_ON_STANDBY');
select test.as_user(20);
select test.expect_error(format($q$select api.volunteer_confirm_drive(%L)$q$, :'d1'), 'DRIVE_CONFIRM_NOT_OPEN');
select test.expect_error(format($q$select api.volunteer_running_late(%L, 10)$q$, :'d1'), 'DRIVE_LATE_NOTICE_TOO_EARLY');

-- The briefing: only once it is written, and only with a place.
select test.expect_error(format($q$select api.volunteer_read_briefing(%L)$q$, :'d1'), 'DRIVE_BRIEF_NOT_READY');
reset role;
insert into public.drive_briefs (drive_id, reporting_point, contact, updated_by_member_id) values (:'d1', 'Gate 2', 'Synthetic POC 9000000000', 'PK-VD-POC') on conflict do nothing;
set role authenticated;
select test.ok((api.volunteer_read_briefing(:'d1') ->> 'ok')::boolean and test.seen(:'d1') #>> '{mine,briefedAt}' is not null, 'a volunteer says they have read the briefing');
select test.as_user(23);
select test.expect_error(format($q$select api.volunteer_read_briefing(%L)$q$, :'d1'), 'DRIVE_RSVP_NOT_FOUND');
-- No limit on places is null, never 0.
reset role;
update public.drives set capacity = null, list_locked_at = null where drive_id = :'d1';
set role authenticated;
select test.ok(test.seen(:'d1') ? 'placesLeft' and test.seen(:'d1') ->> 'placesLeft' is null, 'a drive with no limit is not shown as full');
select test.as_user(20);
reset role;
update public.drives set capacity = 3, list_locked_at = now() where drive_id = :'d1';

-- The drive is an hour away.
update public.drives set starts_at = now() + interval '1 hour', ends_at = now() + interval '4 hours' where drive_id = :'d1';
set role authenticated;
select test.ok((api.volunteer_confirm_drive(:'d1') ->> 'ok')::boolean and test.seen(:'d1') #>> '{mine,confirmedAt}' is not null, 'a volunteer confirms');
select test.expect_error(format($q$select api.volunteer_running_late(%L, 15)$q$, :'d1'), 'VOLUNTEER_LATE_MINUTES_REQUIRED');
select api.volunteer_running_late(:'d1', 10), api.volunteer_running_late(:'d1', 20);
reset role;
select test.ok((select count(*) = 1 from public.notifications where recipient_member_id = 'PK-VD-POC' and event_type = 'drive.running_late')
  and (select late_minutes = 20 from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD20'), 'running late alerts the lead once and keeps the last answer');
set role authenticated;
select test.as_user(2);
select test.expect_error(format($q$select api.record_volunteer_attendance(%L, 'VOL-VD20', now())$q$, :'d1'), 'DRIVE_NOT_BRIEFED');
reset role;
-- It ran: 3 hours, ended half an hour ago.
update public.drives set starts_at = now() - interval '210 minutes', ends_at = now() - interval '30 minutes', briefed_at = now() - interval '1 day' where drive_id = :'d1';
update public.volunteer_signups set late_notice_at = now() - interval '4 hours' where drive_id = :'d1' and volunteer_id = 'VOL-VD20';
set role authenticated;
select test.expect_error(format($q$select api.record_volunteer_attendance(%L, 'VOL-VD23', now() - interval '3 hours')$q$, :'d1'), 'VOLUNTEER_NOT_FOUND');
select test.expect_error(format($q$select api.record_volunteer_attendance(%L, 'VOL-VD20', now() + interval '1 hour')$q$, :'d1'), 'DRIVE_ATTENDANCE_TIME_INVALID');
select api.record_volunteer_attendance(:'d1', 'VOL-VD20', now() - interval '190 minutes');
select test.expect_error(format($q$select api.close_drive(%L)$q$, :'d1'), 'DRIVE_ATTENDANCE_OPEN');
select test.expect_error(format($q$select api.cancel_drive(%L, 'Synthetic long reason')$q$, :'d1'), 'DRIVE_HAS_ATTENDANCE');
select api.record_volunteer_attendance(:'d1', 'VOL-VD20', now() - interval '190 minutes', now() - interval '30 minutes');
select api.record_volunteer_attendance(:'d1', 'VOL-VD22', now() - interval '180 minutes', now() - interval '30 minutes');
select api.record_volunteer_attendance(:'d1', 'VOL-VD24', now() - interval '210 minutes', now() - interval '30 minutes');
select test.ok((api.record_volunteer_attendance(:'d1', 'VOL-VD24', null) ->> 'ok')::boolean, 'a wrong check-in can be removed');
select test.ok((api.close_drive(:'d1') ->> 'ok')::boolean, 'the drive closes');
reset role;
select test.ok((select hours = 2.5 and outcome = 'counted' from public.volunteer_attendance where drive_id = :'d1' and volunteer_id = 'VOL-VD20'), 'late with notice counts, in quarter hours');
select test.ok((select hours = 0 and outcome = 'late_not_counted' from public.volunteer_attendance where drive_id = :'d1' and volunteer_id = 'VOL-VD22'), 'late without notice does not count');
select test.ok((select outcome = 'no_show' from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD24')
  and (select outcome is null from public.volunteer_signups where drive_id = :'d1' and volunteer_id = 'VOL-VD21'), 'a no-show is recorded, a cancelled place is not');
set role authenticated;
select test.as_user(20);
select test.ok((api.volunteer_drives() ->> 'totalHours')::numeric = 2.5 and test.seen(:'d1') -> 'place' is null, 'hours are totalled and the address is gone afterwards');
select test.expect_error(format($q$select api.volunteer_send_feedback(%L, 6, '', '')$q$, :'d1'), 'DRIVE_FEEDBACK_RATING_INVALID');
select test.ok((api.volunteer_send_feedback(:'d1', 4, 'Synthetic', '') ->> 'ok')::boolean, 'a volunteer sends feedback');
select test.expect_error(format($q$select api.volunteer_send_feedback(%L, 4, '', '')$q$, :'d1'), 'DRIVE_FEEDBACK_ALREADY_SENT');
select test.as_user(24);
select test.expect_error(format($q$select api.volunteer_send_feedback(%L, 4, '', '')$q$, :'d1'), 'DRIVE_FEEDBACK_ATTENDEES_ONLY');
-- A late pull-out, and nobody reads the tables directly.
select test.as_user(22);
select api.volunteer_join_drive(:'d2');
reset role;
update public.drives set starts_at = now() + interval '5 hours', ends_at = now() + interval '7 hours' where drive_id = :'d2';
set role authenticated;
select test.ok((api.volunteer_leave_drive(:'d2') ->> 'lateNotice')::boolean, 'under 24 hours is a late cancellation');
select test.as_user(1);
select test.expect_error('select * from public.volunteer_signups', 'permission denied');
select test.expect_error('select * from public.volunteer_attendance', 'permission denied');
select test.expect_error('select * from public.volunteer_feedback', 'permission denied');
reset role;
