-- =============================================================================
-- Migrations 1800 and 1900: certificate levels (10 h / 20 h), the two activity flags,
-- the manual no-show list, appointed leaders in the inactive flag, and (2000, 2100) who may
-- change the list and the notices the person gets when added and taken off.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('operations', 'Operations'), ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values
  ('operations', 'vm', 'Volunteer Management', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('99999999-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'u' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 12) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-HR',  '99999999-0000-0000-0000-000000000001', 'Synthetic HR',         'u1@example.org',  'appointed_role', 'active', null,     'vm', now() - interval '1 year'),
  ('PK-IO',  '99999999-0000-0000-0000-000000000002', 'Synthetic IO',         'u2@example.org',  'appointed_role', 'active', null,     'vm', now() - interval '1 year'),
  ('PK-MGR', '99999999-0000-0000-0000-000000000003', 'Synthetic VM Manager', 'u3@example.org',  'appointed_role', 'active', null,     'vm', now() - interval '1 year'),
  ('PK-V1',  '99999999-0000-0000-0000-000000000004', 'Synthetic Quiet',      'u4@example.org',  'regular_member', 'active', 'tier_1', 'vm', now() - interval '10 weeks'),
  ('PK-V2',  '99999999-0000-0000-0000-000000000005', 'Synthetic Busy',       'u5@example.org',  'regular_member', 'active', 'tier_1', 'vm', now() - interval '10 weeks'),
  ('PK-V3',  '99999999-0000-0000-0000-000000000006', 'Synthetic Newcomer',   'u6@example.org',  'regular_member', 'active', 'tier_1', 'vm', now() - interval '1 week'),
  ('PK-V4',  '99999999-0000-0000-0000-000000000007', 'Synthetic Absent',     'u7@example.org',  'regular_member', 'active', 'tier_1', 'vm', now() - interval '10 weeks'),
  ('PK-V5',  '99999999-0000-0000-0000-000000000008', 'Synthetic Twice',      'u8@example.org',  'regular_member', 'active', 'tier_1', 'vm', now() - interval '10 weeks'),
  ('PK-V6',  '99999999-0000-0000-0000-000000000009', 'Synthetic Designer',   'u9@example.org',  'regular_member', 'active', 'tier_1', 'gd', now() - interval '10 weeks'),
  ('PK-EC',  '99999999-0000-0000-0000-000000000010', 'Synthetic Councillor', 'u10@example.org', 'appointed_role', 'active', null,     'gd', now()),
  ('PK-CMP', '99999999-0000-0000-0000-000000000011', 'Synthetic Campaigns',  'u11@example.org', 'appointed_role', 'active', null,     'gd', now());
insert into public.member_departments (member_id, department_id)
select m, 'vm' from unnest(array['PK-HR', 'PK-IO', 'PK-MGR', 'PK-V1', 'PK-V2', 'PK-V3', 'PK-V4', 'PK-V5']) m union all select m, 'gd' from unnest(array['PK-V6', 'PK-EC', 'PK-CMP']) m;
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-HR', 'PK-IO', 'PK-MGR', 'PK-V1', 'PK-V2', 'PK-V3', 'PK-V4', 'PK-V5', 'PK-V6', 'PK-EC', 'PK-CMP']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-HR', 'hr_admin', null), ('PK-IO', 'integrated_operations', null), ('PK-MGR', 'department_manager', 'vm'),
  ('PK-EC', 'executive_council', null), ('PK-CMP', 'campaigns_leadership', null);
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '1 year', 'PK-VOLUNTEERING-2025-v1', 'PK-HR');

-- Recent activity: 12 approved hours for V2 a week ago; V4 and V5 attended a drive recently.
insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
       activity_completed_at, submitted_at, calculated_hours, max_awarded_hours, approved_hours, output_description, status, review_route, late_band,
       review_due_at, reviewer_member_id, reviewed_at, review_decision)
values ('PK-V2', 'vm', 'field_teaching', 'teaching_direct', 'Direct teaching', 'PK-VOLUNTEERING-2025-v1', current_date - 7,
        now() - interval '7 days', now() - interval '7 days', 12, 12, 12, 'Synthetic teaching hours for the certificate test.', 'approved',
        'department_manager', 'on_time', now(), 'PK-MGR', now(), 'approve');
-- Three past drives V4 missed and two V5 missed; one recent drive both attended.
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, status, briefed_at, closed_at, closed_by_member_id, created_by_member_id)
select 'DRV-T' || n, 'vm', 'Synthetic drive ' || n, 'Synthetic site', now() - (n || ' weeks')::interval, now() - (n || ' weeks')::interval + interval '2 hours',
       'PK-MGR', 'completed', now() - (n || ' weeks')::interval - interval '1 day', now() - (n || ' weeks')::interval + interval '3 hours', 'PK-MGR', 'PK-MGR'
from generate_series(1, 4) n;
insert into public.drive_rsvps (drive_id, member_id, outcome) values
  ('DRV-T2', 'PK-V4', 'no_show'), ('DRV-T3', 'PK-V4', 'no_show'), ('DRV-T4', 'PK-V4', 'no_show'),
  ('DRV-T2', 'PK-V5', 'no_show'), ('DRV-T3', 'PK-V5', 'no_show'),
  ('DRV-T1', 'PK-V4', 'attended'), ('DRV-T1', 'PK-V5', 'attended');
insert into public.drive_attendance (drive_id, member_id, arrived_at, left_at, recorded_by_member_id, late, hours, outcome) values
  ('DRV-T1', 'PK-V4', now() - interval '1 week', now() - interval '1 week' + interval '2 hours', 'PK-MGR', false, 2, 'counted'),
  ('DRV-T1', 'PK-V5', now() - interval '1 week', now() - interval '1 week' + interval '2 hours', 'PK-MGR', false, 2, 'counted');

-- ========================================================= CERTIFICATES ==
select test.ok((select array_agg(hours::int order by level) from public.volunteering_milestones) = array[10, 20, 60, 100, 150],
               'the ladder is 10, 20, 60, 100, 150 hours');
select test.ok((select title from public.volunteering_milestones where level = 1) = 'Certificate of Participation'
               and (select title from public.volunteering_milestones where level = 2) = 'Letter of Recommendation',
               'a certificate at 10 hours and a letter of recommendation at 20');
select test.ok((select signer like '%Executive Council, trustees and founders%' from public.volunteering_milestones where level = 5),
               'level 5 names the board: Executive Council, trustees and founders');
select test.ok(app.apply_volunteering_milestones('PK-V2', 'live') = 1, '12 verified hours reach level 1 (it used to need 15)');

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000005"}', false);
set role authenticated;
select (api.request_volunteering_certificate(1) ->> 'hours')::numeric as hours1 \gset
select test.ok(:hours1 = 12, 'the request carries the exact verified hours');
select test.expect_error($q$select api.request_volunteering_certificate(2)$q$, 'VOLUNTEERING_MILESTONE_NOT_REACHED');
select test.expect_error($q$update public.volunteering_certificate_requests set hours_at_request = 99$q$, 'permission denied');
reset role;
select test.ok((select hours_at_request = 12 and required_signatory = 'Department Director' from public.volunteering_certificate_requests where member_id = 'PK-V2'),
               'HR sees 12 hours and the Department Director as signer');
update public.volunteering_entries set calculated_hours = 20, max_awarded_hours = 20, approved_hours = 20 where member_id = 'PK-V2';
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.request_volunteering_certificate(2) ->> 'title') = 'Letter of Recommendation', 'at 20 hours the LOR can be requested');
reset role;

-- ======================================================= ACTIVITY FLAGS ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select * from api.member_activity_flags()$q$, 'ACTIVITY_FLAGS_NOT_AUTHORISED');
select test.expect_error($q$select * from api.member_activity_flags('vm')$q$, 'ACTIVITY_FLAGS_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select array_agg(member_id order by member_id) from api.member_activity_flags())
                 = array['PK-HR', 'PK-IO', 'PK-MGR', 'PK-V1', 'PK-V4', 'PK-V6'],
               'HR sees the quiet members (leaders included) and the 3-no-show suggestion, nobody else');
select test.ok((select inactive and member_type = 'appointed_role' from api.member_activity_flags() where member_id = 'PK-MGR'),
               'an appointed leader with no activity for 6 weeks is flagged inactive too (2026-12-03)');
select test.ok((select inactive and not on_no_show_list and not suggested_for_list from api.member_activity_flags() where member_id = 'PK-V1'),
               '10 weeks with no activity: inactive, not on or suggested for the no-show list');
select test.ok((select suggested_for_list and not on_no_show_list and not inactive and no_shows = 3 from api.member_activity_flags() where member_id = 'PK-V4'),
               '3 no-shows only suggests the list; nobody joins it automatically');
select test.ok((select check_in_due = inactive_since + interval '2 weeks' and inactive_since = last_activity_at + interval '6 weeks'
                from api.member_activity_flags() where member_id = 'PK-V1'), 'flagged at 6 weeks; HR''s check-in is due 2 weeks later');
select test.ok(not exists (select 1 from api.member_activity_flags() where member_id in ('PK-V2', 'PK-V3', 'PK-V5')),
               'recent activity, a newcomer and 2 no-shows are not flagged');
select test.expect_error($q$select * from public.no_show_list$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from api.member_activity_flags()) = 6, 'Integrated Operations sees the same lists');
reset role;

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select * from api.member_activity_flags()$q$, 'ACTIVITY_FLAGS_NOT_AUTHORISED');
select test.expect_error($q$select * from api.member_activity_flags('gd')$q$, 'ACTIVITY_FLAGS_NOT_AUTHORISED');
select test.ok((select array_agg(member_id order by member_id) from api.member_activity_flags('vm')) = array['PK-HR', 'PK-IO', 'PK-MGR', 'PK-V1', 'PK-V4'],
               'a department leader sees only their own department''s flags');
reset role;

-- ================================================ MANUAL NO-SHOW LIST ==
-- A volunteer cannot list anyone; a leader cannot list someone outside their department.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.add_to_no_show_list('PK-V4', 'Missed three drives without telling anyone.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.add_to_no_show_list('PK-V6', 'Missed three drives without telling anyone.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.expect_error($q$select api.add_to_no_show_list('PK-NOBODY', 'Missed three drives without telling anyone.')$q$, 'MEMBER_NOT_FOUND');
select test.expect_error($q$select api.add_to_no_show_list('PK-V4', 'short')$q$, 'NO_SHOW_REASON_REQUIRED');
select test.expect_error($q$select api.remove_from_no_show_list('PK-V4', 'Not on the list at all yet.')$q$, 'NO_SHOW_NOT_LISTED');
-- The department leader lists V4.
select test.ok((api.add_to_no_show_list('PK-V4', 'Missed three drives without telling anyone.') ->> 'noShows')::int = 3,
               'the department leader adds V4 with a reason; 3 no-shows recorded at the time');
select test.expect_error($q$select api.add_to_no_show_list('PK-V4', 'Listing them a second time.')$q$, 'NO_SHOW_ALREADY_LISTED');
select test.ok((select on_no_show_list and not suggested_for_list and list_reason = 'Missed three drives without telling anyone.' and listed_at is not null
                from api.member_activity_flags('vm') where member_id = 'PK-V4'), 'V4 is now on the list, with the reason and date');
-- V5 has only 2 no-shows but a leader may still list them.
select test.ok((api.add_to_no_show_list('PK-V5', 'Left two drives early and missed two more.') ->> 'ok')::boolean,
               'a leader may list someone below 3 no-shows');
select test.ok((select on_no_show_list from api.member_activity_flags('vm') where member_id = 'PK-V5'), 'a listed member shows even with 2 no-shows');
reset role;
select test.ok((select count(*) = 2 from public.audit_log where event_type = 'drive.no_show_list_added'), 'each listing is audited');

-- The drive register shows the listing to the POC.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select on_no_show_list and past_no_shows = 3 from api.drive_register('DRV-T1') where member_id = 'PK-V4'),
               'the drive register tells the POC that V4 is on the no-show list');
reset role;

-- The listed member is told, with the reason.
select test.ok((select count(*) = 1 from public.notifications where recipient_member_id = 'PK-V4' and event_type = 'drive.no_show_listed'
                and body like '%Missed three drives without telling anyone.%'), 'V4 is told they were added, with the reason');

-- HR still sees the lists but no longer adds or removes (2026-12-03).
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) > 0 from api.member_activity_flags()), 'HR still sees the lists');
select test.ok(not exists (select 1 from api.member_activity_flags() where can_change_list), 'HR''s rows offer no add or remove');
select test.expect_error($q$select api.remove_from_no_show_list('PK-V5', 'HR trying to take them off.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.expect_error($q$select api.add_to_no_show_list('PK-V1', 'HR trying to list a volunteer.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
reset role;

-- Integrated Operations takes V5 off again, with a reason; the history stays.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.remove_from_no_show_list('PK-V5', 'ok')$q$, 'NO_SHOW_REASON_REQUIRED');
select test.ok((api.remove_from_no_show_list('PK-V5', 'Talked it through; they had exams that month.') ->> 'ok')::boolean,
               'Integrated Operations takes V5 off the list with a reason');
select test.ok(not exists (select 1 from api.member_activity_flags() where member_id = 'PK-V5'), 'V5 is off the follow-up lists again');
select test.expect_error($q$select api.remove_from_no_show_list('PK-V5', 'Removing them a second time.')$q$, 'NO_SHOW_NOT_LISTED');
select test.ok((api.add_to_no_show_list('PK-V5', 'Missed another drive after the talk.') ->> 'ok')::boolean,
               'someone taken off can be listed again later');
select test.ok((select can_change_list from api.member_activity_flags() where member_id = 'PK-V1'), 'IO''s rows for a volunteer offer add and remove');
select test.ok((select not can_change_list from api.member_activity_flags() where member_id = 'PK-IO'), 'IO''s row for another IO member offers nothing');
-- Integrated Operations cannot list Integrated Operations, Campaigns or Executive Council members, but can list other leaders.
select test.expect_error($q$select api.add_to_no_show_list('PK-IO', 'Listing a fellow IO member.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.expect_error($q$select api.add_to_no_show_list('PK-CMP', 'Listing a Campaigns leader.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.expect_error($q$select api.add_to_no_show_list('PK-EC', 'Listing a Council member.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.ok((api.add_to_no_show_list('PK-MGR', 'Missed two drives they were running.') ->> 'ok')::boolean,
               'Integrated Operations can list a department head');
select test.ok((api.add_to_no_show_list('PK-V6', 'Missed three design drives in a row.') ->> 'ok')::boolean,
               'Integrated Operations can list anyone in any department');
reset role;
select test.ok((select count(*) = 2 and count(*) filter (where removed_at is not null and removed_by_member_id = 'PK-IO'
                                                         and removal_reason like 'Talked it through%') = 1
                from public.no_show_list where member_id = 'PK-V5'), 'every listing and removal is kept as history');
select test.ok((select count(*) = 1 from public.audit_log where event_type = 'drive.no_show_list_removed' and actor_member_id = 'PK-IO'),
               'the removal is audited');
select test.ok((select count(*) filter (where event_type = 'drive.no_show_listed') = 2
                   and count(*) filter (where event_type = 'drive.no_show_unlisted') = 1 and count(*) = 3
                from public.notifications where recipient_member_id = 'PK-V5'),
               'V5 was told at each listing and at the removal (2026-12-03)');
select test.ok((select count(*) = 1 from public.notifications where recipient_member_id = 'PK-V5' and event_type = 'drive.no_show_unlisted'
                and body like '%Talked it through; they had exams that month.%'), 'the removal notice carries the reason');

-- Campaigns Leadership: same reach as Integrated Operations.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000011"}', false);
set role authenticated;
select test.expect_error($q$select api.add_to_no_show_list('PK-IO', 'Listing an IO member.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.expect_error($q$select api.add_to_no_show_list('PK-EC', 'Listing a Council member.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.ok((api.remove_from_no_show_list('PK-V6', 'Spoke to them; the drives clashed with exams.') ->> 'ok')::boolean,
               'Campaigns Leadership can take a volunteer off');
select test.ok((api.add_to_no_show_list('PK-HR', 'Missed the HR drive briefing twice.') ->> 'ok')::boolean,
               'Campaigns Leadership can list an HR member');
reset role;

-- Executive Council: anyone in the organisation.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000010"}', false);
set role authenticated;
select test.ok((api.add_to_no_show_list('PK-IO', 'Missed three operations drives.') ->> 'ok')::boolean, 'the Executive Council can list Integrated Operations');
select test.ok((api.add_to_no_show_list('PK-CMP', 'Missed three campaign drives.') ->> 'ok')::boolean, 'the Executive Council can list Campaigns Leadership');
select test.ok((select bool_and(can_change_list) from api.member_activity_flags()), 'every row offers the Council add or remove');
select test.ok((api.remove_from_no_show_list('PK-IO', 'Cleared after a conversation with them.') ->> 'ok')::boolean, 'and take them off again');
reset role;

-- A department head cannot touch members outside their department, even after IO listed them.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.remove_from_no_show_list('PK-CMP', 'Head trying another department.')$q$, 'NO_SHOW_LIST_NOT_AUTHORISED');
select test.ok((select bool_and(can_change_list) from api.member_activity_flags('vm')), 'a head''s own department rows all offer add or remove');
reset role;
set role authenticated;
select test.expect_error($q$select app.can_manage_no_show_list('PK-V1')$q$, 'permission denied');
reset role;
select test.ok((select status = 'active' from public.members where member_id = 'PK-V1') and (select status = 'active' from public.members where member_id = 'PK-V4'),
               'flags never change anyone''s membership status');
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select app.member_last_activity('PK-V1')$q$, 'permission denied');
reset role;
