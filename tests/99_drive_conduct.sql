-- =============================================================================
-- Migration 5400: conduct on a drive. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programs_education', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('54545454-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'u' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('54545454-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'u' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-CD-MGR', 'appointed_role', 'volunteer_management'), (2, 'PK-CD-POC', 'regular_member', 'volunteer_management'),
             (3, 'PK-CD-V1', 'regular_member', 'volunteer_management'), (4, 'PK-CD-V2', 'regular_member', 'volunteer_management'),
             (5, 'PK-CD-V3', 'regular_member', 'volunteer_management'), (6, 'PK-CD-DESK', 'regular_member', 'volunteer_management'),
             (7, 'PK-CD-HR', 'appointed_role', 'hr'), (8, 'PK-CD-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-CD-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-CD-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-CD-MGR', 'department_manager', 'volunteer_management'), ('PK-CD-HR', 'hr_admin', null);
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-CD-MGR');

\set mgr  '{"sub":"54545454-0000-0000-0000-000000000001"}'
\set poc  '{"sub":"54545454-0000-0000-0000-000000000002"}'
\set v1   '{"sub":"54545454-0000-0000-0000-000000000003"}'
\set v2   '{"sub":"54545454-0000-0000-0000-000000000004"}'
\set v3   '{"sub":"54545454-0000-0000-0000-000000000005"}'
\set desk '{"sub":"54545454-0000-0000-0000-000000000006"}'
\set hr   '{"sub":"54545454-0000-0000-0000-000000000007"}'
\set out  '{"sub":"54545454-0000-0000-0000-000000000008"}'

-- A drive run by the POC, with V1, V2, V3 and the desk volunteer going, and a registration desk shift.
select test.ready_site('Community library', 'CP', 'PK-CD-POC') as site \gset
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select (api.create_drive('volunteer_management', 'drive', 'Story hour', 'Community library', date_trunc('hour', now()) + interval '2 days',
        date_trunc('hour', now()) + interval '2 days 2 hours', 'Reading with the children.', null, 'PK-CD-POC', :'site') ->> 'driveId') as d1 \gset
reset role;
select set_config('request.jwt.claims', :'v1', false);   set role authenticated; select api.rsvp_drive(:'d1', true); reset role;
select set_config('request.jwt.claims', :'v2', false);   set role authenticated; select api.rsvp_drive(:'d1', true); reset role;
select set_config('request.jwt.claims', :'v3', false);   set role authenticated; select api.rsvp_drive(:'d1', true); reset role;
select set_config('request.jwt.claims', :'desk', false); set role authenticated; select api.rsvp_drive(:'d1', true); reset role;
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select api.save_drive_brief(:'d1', 'Library main gate, 9:45', 'POC on the drive group', null, 'Kitab T-shirt', 'Water', null, '');
select api.mark_drive_briefed(:'d1');
reset role;
insert into public.drive_shifts (shift_id, drive_id, role, starts_at, ends_at, places, created_by_member_id)
select 'SHF-CD-DESK', :'d1', 'Registration desk', starts_at, starts_at + interval '1 hour', 1, 'PK-CD-MGR' from public.drives where drive_id = :'d1';
insert into public.drive_shift_members (shift_id, drive_id, member_id, assigned_by_member_id) values ('SHF-CD-DESK', :'d1', 'PK-CD-DESK', 'PK-CD-MGR');

-- ================================================================ BLOCKED (too early) ==
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-V2', 'other', 'reminder', 'Arrived without the T-shirt.')$q$, :'d1'),
                         'CONDUCT_OUTSIDE_WINDOW');
reset role;

-- The drive has happened.
update public.drives set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where drive_id = :'d1';
select starts_at as s1 from public.drives where drive_id = :'d1' \gset
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select api.record_drive_attendance(:'d1', m, :'s1'::timestamptz, :'s1'::timestamptz + interval '2 hours')
  from unnest(array['PK-CD-V1', 'PK-CD-V2', 'PK-CD-V3']) m;
reset role;

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-V2', 'other', 'reminder', 'Arrived without the T-shirt.')$q$, :'d1'),
                         'CONDUCT_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'desk', false);
set role authenticated;
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-DESK', 'other', 'reminder', 'Noting myself for a test.')$q$, :'d1'),
                         'CONDUCT_MEMBER_NOT_AT_DRIVE');
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-OUT', 'other', 'reminder', 'Was not even at the drive.')$q$, :'d1'),
                         'CONDUCT_MEMBER_NOT_AT_DRIVE');
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-V2', 'rudeness', 'reminder', 'Arrived without the T-shirt.')$q$, :'d1'),
                         'CONDUCT_CATEGORY_INVALID');
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-V2', 'other', 'mild', 'Arrived without the T-shirt.')$q$, :'d1'),
                         'CONDUCT_SEVERITY_INVALID');
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-V2', 'other', 'reminder', 'Late')$q$, :'d1'),
                         'CONDUCT_DETAILS_REQUIRED');
select test.expect_error(format($q$insert into public.drive_conduct_notes (drive_id, member_id, category, severity, what_happened, status, recorded_by_member_id)
                                   values (%L, 'PK-CD-V2', 'other', 'reminder', 'Inserted directly.', 'noted', 'PK-CD-DESK')$q$, :'d1'), 'permission denied');

select test.ok((select jsonb_array_length(e->'people') = 3 from jsonb_array_elements(api.conduct_options()) e),
               'the desk volunteer is offered the drive, with everyone else going');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok(jsonb_array_length(api.conduct_options()) = 0, 'someone outside is offered no drive');
reset role;
select set_config('request.jwt.claims', :'desk', false);
set role authenticated;
-- ================================================================ ALLOWED (recording) ==
select test.ok((api.record_conduct_note(:'d1', 'PK-CD-V2', 'abusive_language', 'reminder', 'Used rough words with another volunteer.') ->> 'severity')
               = 'reminder', 'someone on a shift records a reminder');
reset role;

select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select api.record_conduct_note(:'d1', 'PK-CD-V1', 'harassment', 'reminder', 'Kept making remarks after being asked to stop.', true) as n1 \gset
select test.ok((:'n1'::jsonb ->> 'severity') = 'serious' and (:'n1'::jsonb ->> 'holdsCertificates')::boolean,
               'harassment is always serious, and holds certificates');
select api.record_conduct_note(:'d1', 'PK-CD-V3', 'ignoring_poc', 'serious', 'Left the room with the children without telling the POC.') as n3 \gset
select test.ok(not (:'n3'::jsonb ->> 'holdsCertificates')::boolean, 'ignoring the POC is serious but does not hold certificates');
select api.close_drive(:'d1');
reset role;

select test.ok((select outcome from public.drive_attendance where drive_id = :'d1' and member_id = 'PK-CD-V1') = 'conduct_not_counted',
               'a serious note keeps the drive off the count, even when the drive closes later');
select test.ok((select outcome from public.drive_attendance where drive_id = :'d1' and member_id = 'PK-CD-V2') = 'counted', 'a reminder changes nothing');
select test.ok((select ve.status = 'rejected' and ve.approved_hours = 0 from public.volunteering_entries ve
                  join public.drive_attendance a on a.entry_id = ve.entry_id where a.drive_id = :'d1' and a.member_id = 'PK-CD-V1'),
               'and its hours are not counted');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CD-V1' and event_type = 'drive.conduct_serious'),
               'the volunteer is told');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CD-HR' and event_type = 'drive.conduct_for_hr')
           and exists (select 1 from public.notifications where recipient_member_id = 'PK-CD-MGR' and event_type = 'drive.conduct_for_hr'),
               'HR and the Volunteer Management heads are told');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CD-V2' and event_type = 'drive.conduct_reminder'),
               'a reminder is told to the volunteer too');
select test.expect_error($q$insert into public.volunteering_certificate_requests (member_id, level, certificate_title, required_signatory, dispatch_due_at, hours_at_request)
                            select 'PK-CD-V1', min(level), 'Synthetic', 'HR', now() + interval '7 days', 12 from public.volunteering_milestones$q$,
                         'CONDUCT_CERTIFICATE_HELD');

-- ================================================================ READING ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.drive_conduct_notes), 'someone outside reads no note');
select test.ok(jsonb_array_length(api.conduct_notes()) = 0, 'and their list is empty');
reset role;
select set_config('request.jwt.claims', :'desk', false);
set role authenticated;
select test.ok((select count(*) = 1 from public.drive_conduct_notes), 'the desk volunteer reads only the note they wrote');
reset role;
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((select count(*) = 3 from public.drive_conduct_notes), 'the drive''s POC reads every note on their drive');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok(jsonb_array_length(api.conduct_notes()) = 3, 'a Volunteer Management head sees every note');
select test.ok(not (select bool_or((e->>'canDecide')::boolean) from jsonb_array_elements(api.conduct_notes()) e), 'but cannot decide');
select test.expect_error(format($q$select api.decide_conduct_note(%L, 'upheld', 'Looks right')$q$, :'n1'::jsonb ->> 'noteId'), 'CONDUCT_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'v1', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.drive_conduct_notes), 'the volunteer cannot read the note itself');
select test.ok(jsonb_array_length(api.conduct_notes()) = 0, 'nor through the managers'' list');
select test.ok((select count(*) = 1 and bool_and(not (e ? 'whatHappened') and not (e ? 'recordedByName')) and bool_and(e->>'category' = 'harassment')
                  from jsonb_array_elements(api.my_conduct_notes()) e), 'they see the category and status, not the text or the writer');
select test.expect_error(format($q$select api.reply_to_conduct_note(%L, 'No')$q$, :'n1'::jsonb ->> 'noteId'), 'CONDUCT_REPLY_REQUIRED');
select test.ok((api.reply_to_conduct_note(:'n1'::jsonb ->> 'noteId', 'I did not mean it that way and have apologised.') ->> 'ok')::boolean,
               'they reply once');
select test.expect_error(format($q$select api.reply_to_conduct_note(%L, 'And one more thing to add.')$q$, :'n1'::jsonb ->> 'noteId'), 'CONDUCT_ALREADY_REPLIED');
select test.expect_error(format($q$select api.reply_to_conduct_note(%L, 'This is about someone else.')$q$, :'n3'::jsonb ->> 'noteId'), 'CONDUCT_NOTE_NOT_FOUND');
reset role;
select note_id as n2 from public.drive_conduct_notes where member_id = 'PK-CD-V2' \gset
select set_config('request.jwt.claims', :'v2', false);
set role authenticated;
select test.expect_error(format($q$select api.reply_to_conduct_note(%L, 'I am sorry about the words.')$q$, :'n2'), 'CONDUCT_NOT_AWAITING_HR');
reset role;

-- ================================================================ HR DECIDES ==
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.expect_error(format($q$select api.decide_conduct_note(%L, 'dismissed', 'Looks right')$q$, :'n3'::jsonb ->> 'noteId'), 'CONDUCT_DECISION_INVALID');
select test.expect_error(format($q$select api.decide_conduct_note(%L, 'not_upheld', '')$q$, :'n3'::jsonb ->> 'noteId'), 'CONDUCT_DECISION_NOTE_REQUIRED');
select test.ok((api.decide_conduct_note(:'n3'::jsonb ->> 'noteId', 'not_upheld', 'The POC had agreed to it earlier.') ->> 'ok')::boolean,
               'HR does not uphold a note');
select test.ok((api.decide_conduct_note(:'n1'::jsonb ->> 'noteId', 'upheld_no_action', 'Upheld; the apology settles it.') ->> 'ok')::boolean,
               'HR upholds a note with no further action');
select test.expect_error(format($q$select api.decide_conduct_note(%L, 'upheld', 'Changed my mind')$q$, :'n1'::jsonb ->> 'noteId'), 'CONDUCT_NOT_AWAITING_HR');
reset role;
select test.ok((select outcome = 'counted' and hours = 2 from public.drive_attendance where drive_id = :'d1' and member_id = 'PK-CD-V3'),
               'a note not upheld puts the drive back on the count');
select test.ok((select ve.status = 'approved' and ve.approved_hours = 2 from public.volunteering_entries ve
                  join public.drive_attendance a on a.entry_id = ve.entry_id where a.drive_id = :'d1' and a.member_id = 'PK-CD-V3'),
               'with its hours');
select test.ok((select outcome from public.drive_attendance where drive_id = :'d1' and member_id = 'PK-CD-V1') = 'conduct_not_counted',
               'an upheld note keeps the drive off the count');
select test.ok(not app.conduct_holds_certificates('PK-CD-V1'), 'upheld with no further action lifts the certificate hold');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CD-V3' and event_type = 'drive.conduct_decided'),
               'the volunteer is told the decision');

-- ================================================================ RETENTION ==
update public.drive_conduct_notes set recorded_at = now() - interval '13 months' where member_id = 'PK-CD-V2';
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((select count(*) = 2 from public.drive_conduct_notes), 'a reminder older than 12 months is no longer shown');
reset role;
select set_config('request.jwt.claims', :'v2', false);
set role authenticated;
select test.ok(jsonb_array_length(api.my_conduct_notes()) = 0, 'not even to the volunteer');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-V2', 'other', 'reminder', 'Arrived without the T-shirt.')$q$, :'d1'),
                         'CONDUCT_NOT_AUTHORISED');
reset role;
update public.drives set ends_at = now() - interval '49 hours', starts_at = now() - interval '51 hours' where drive_id = :'d1';
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.expect_error(format($q$select api.record_conduct_note(%L, 'PK-CD-V2', 'other', 'reminder', 'Arrived without the T-shirt.')$q$, :'d1'),
                         'CONDUCT_OUTSIDE_WINDOW');
reset role;
