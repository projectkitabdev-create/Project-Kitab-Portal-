-- =============================================================================
-- Migration 0800: Volunteering Hours Programme. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- ---------------------------------------------------------------- fixtures --
insert into public.divisions (division_id, name) values ('multimedia', 'Multimedia'), ('programs_education', 'Programs and Education'), ('outreach', 'Outreach');
insert into public.departments (division_id, department_id, name) values
  ('multimedia', 'content_writing', 'Content Writing'), ('outreach', 'pr', 'PR and Outreach'),
  ('programs_education', 'curriculum_development', 'Curriculum Development'), ('outreach', 'campaigns', 'Campaigns');

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('44444444-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'm1@example.org'), (2, 'mgr@example.org'), (3, 'io@example.org'), (4, 'ec1@example.org'),
             (5, 'ec2@example.org'), (6, 'hr@example.org'), (7, 'm2@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-M1',  '44444444-0000-0000-0000-000000000001', 'Synthetic Member',   'm1@example.org',  'regular_member', 'active', 'tier_1', 'content_writing'),
  ('PK-MGR', '44444444-0000-0000-0000-000000000002', 'Synthetic Manager',  'mgr@example.org', 'appointed_role', 'active', null,     'content_writing'),
  ('PK-IO',  '44444444-0000-0000-0000-000000000003', 'Synthetic IO',       'io@example.org',  'appointed_role', 'active', null,     'content_writing'),
  ('PK-EC1', '44444444-0000-0000-0000-000000000004', 'Synthetic Council 1','ec1@example.org', 'appointed_role', 'active', null,     'content_writing'),
  ('PK-EC2', '44444444-0000-0000-0000-000000000005', 'Synthetic Council 2','ec2@example.org', 'appointed_role', 'active', null,     'content_writing'),
  ('PK-HR',  '44444444-0000-0000-0000-000000000006', 'Synthetic HR',       'hr@example.org',  'appointed_role', 'active', null,     'content_writing'),
  ('PK-M2',  '44444444-0000-0000-0000-000000000007', 'Synthetic Member 2', 'm2@example.org',  'regular_member', 'active', 'tier_2', 'content_writing');
insert into public.member_departments (member_id, department_id) values
  ('PK-M1', 'content_writing'), ('PK-M1', 'pr'), ('PK-M1', 'curriculum_development'), ('PK-M1', 'campaigns'),
  ('PK-MGR', 'content_writing'), ('PK-IO', 'content_writing'), ('PK-EC1', 'content_writing'), ('PK-EC2', 'content_writing'),
  ('PK-HR', 'content_writing'), ('PK-M2', 'content_writing');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member'
  from unnest(array['PK-M1', 'PK-MGR', 'PK-IO', 'PK-EC1', 'PK-EC2', 'PK-HR', 'PK-M2']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MGR', 'department_manager', 'content_writing'), ('PK-MGR', 'department_manager', 'curriculum_development'),
  ('PK-IO', 'integrated_operations', null), ('PK-EC1', 'executive_council', null), ('PK-EC2', 'executive_council', null),
  ('PK-HR', 'hr_admin', null);

-- ===================================================== PURE CALCULATIONS ==
select test.ok(app.volunteering_credit('duration', '{}', '{"durationHours": 2.5}', null) = 2.5, 'duration: 1 hour = 1 hour');
select test.ok(app.volunteering_credit('duration_cap_2', '{}', '{"durationHours": 3}', null) = 2, 'research is capped at 2 hours');
select test.ok(app.volunteering_credit('travel_half_cap', '{}', '{"oneWayTravelMinutes": 90}', null) = 0.75, 'travel: half of 90 minutes');
select test.ok(app.volunteering_credit('travel_half_cap', '{}', '{"oneWayTravelMinutes": 150}', null) = 1, 'travel is capped at 1 hour');
select test.ok(app.volunteering_credit('interview_1_5x', '{}', '{"interviewDurationHours": 2}', null) = 3, 'interviews earn 1.5×');
select test.ok(app.volunteering_credit('per_1000_words', '{}', '{"wordCount": 2500}', null) = 2.5, 'editing: 1 hour per 1,000 words');
select test.ok(app.volunteering_credit('pr_event', '{}', '{"eventDurationHours": 3, "outsideHomeArea": true}', null) = 3.5, 'events: +0.5 h outside the home area');
select test.ok(app.volunteering_credit('hr_checkin', '{}', '{"sessionCount": 3}', null) = 1.5, 'check-ins: 0.5 h each');
select test.ok(app.volunteering_credit('teaching_prep', '{}', '{"teachingHours": 2, "prepHours": 1}', null) = 1, 'preparation up to half the session');
select test.expect_error($q$select app.volunteering_credit('teaching_prep', '{}', '{"teachingHours": 2, "prepHours": 1.5}', null)$q$, 'VOLUNTEERING_PREP_EXCEEDS_HALF_SESSION');
select test.expect_error($q$select app.volunteering_credit('duration_scheduled', '{}', '{"durationHours": 1}', null)$q$, 'VOLUNTEERING_SCHEDULED_MEETING_REQUIRED');
select test.expect_error($q$select app.volunteering_credit('duration_coordinator', '{}', '{"durationHours": 1, "isCoordinator": false}', null)$q$, 'VOLUNTEERING_COORDINATOR_ONLY');
select test.expect_error($q$select app.volunteering_credit('community_session', '{}', '{"sessionMinutes": 20}', null)$q$, 'VOLUNTEERING_ACTIVITY_VALUE_INVALID');
select test.expect_error($q$select app.volunteering_credit('duration', '{}', '{"durationHours": "lots"}', null)$q$, 'VOLUNTEERING_ACTIVITY_VALUE_INVALID');
select test.ok(app.add_working_days('2026-12-04 10:00+05:30', 5, '{}') = '2026-12-11 10:00+05:30', 'working days skip the weekend');
select test.ok(app.add_working_days('2026-12-04 10:00+05:30', 5, '{2026-12-07}') = '2026-12-14 10:00+05:30', 'working days skip HR holidays');
select test.ok(app.default_volunteer_rule_group('graphic_design', 'multimedia') = 'graphic_designing'
               and app.default_volunteer_rule_group('field_work_north', 'programs_education') = 'field_teaching'
               and app.default_volunteer_rule_group('campaigns', 'outreach') is null, 'old department-ID mapping is kept');
select test.ok((select count(*) from public.volunteering_activities) = 34 and (select count(*) from public.volunteering_rule_groups) = 7,
               'catalogue: 7 schedules, 34 activities');

-- ================================================================ LAUNCH ==
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_launch_volunteering_programme(true, 'Member tries to launch')$q$, 'VOLUNTEERING_HR_MANAGE_NOT_AUTHORISED');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_editing', now() - interval '1 hour', '{"wordCount": 1000}', 'Edited the newsletter draft.', null)$q$,
                         'VOLUNTEERING_PROGRAMME_NOT_INITIALISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_launch_volunteering_programme(false, 'Launch the programme now')$q$, 'ADMIN_PROGRAMME_LAUNCH_CONFIRM_REQUIRED');
select test.ok((api.admin_launch_volunteering_programme(true, 'Launch the programme now') ->> 'created')::boolean, 'HR launches the programme once');
select test.ok(not (api.admin_launch_volunteering_programme(true, 'Launch the programme again') ->> 'created')::boolean, 'a second launch changes nothing');
reset role;
-- Move the launch back in time so late bands can be exercised.
update public.volunteering_config set programme_launch_at = now() - interval '30 days';

-- ============================================================ SUBMISSION ==
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select array_agg(department_id || '=' || coalesce(rule_group, 'none') order by department_id) from api.my_volunteering_departments())
               = array['campaigns=none', 'content_writing=content_writing', 'curriculum_development=curriculum_development', 'pr=pr'],
               'the form lists my departments and the schedule each uses');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_editing', now() - interval '40 days', '{"wordCount": 1000}', 'Edited the newsletter draft.', null)$q$, 'VOLUNTEERING_PRE_LAUNCH_USE_LEGACY');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_editing', now() + interval '1 hour', '{"wordCount": 1000}', 'Edited the newsletter draft.', null)$q$, 'VOLUNTEERING_FUTURE_ACTIVITY_NOT_ALLOWED');
select test.expect_error($q$select api.submit_volunteering_entry('curriculum_x', 'content_editing', now(), '{"wordCount": 1000}', 'Edited the newsletter draft.', null)$q$, 'VOLUNTEERING_DEPARTMENT_NOT_ASSIGNED');
select test.expect_error($q$select api.submit_volunteering_entry('campaigns', 'content_editing', now(), '{"wordCount": 1000}', 'Edited the newsletter draft.', null)$q$, 'VOLUNTEERING_RULES_NOT_PUBLISHED_FOR_DEPARTMENT');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'pr_calls', now(), '{"callCount": 1}', 'Called two schools today.', null)$q$, 'VOLUNTEERING_ACTIVITY_NOT_AVAILABLE');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_editing', now(), '{"wordCount": 1000}', 'short', null)$q$, 'VOLUNTEERING_OUTPUT_DESCRIPTION_REQUIRED');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_editing', now(), '{"wordCount": 1000}', 'Edited the newsletter draft.', 'http://example.org')$q$, 'VOLUNTEERING_EVIDENCE_URL_INVALID');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_blog_500_1000', now(), '{"wordCount": 1500}', 'Wrote a blog about reading.', null)$q$, 'VOLUNTEERING_WORD_COUNT_OUT_OF_RANGE');
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_script_copy', now(), '{"preApprovedHours": 2}', 'Wrote the campaign script.', null)$q$, 'VOLUNTEERING_PREAPPROVAL_REQUIRED');
select test.ok((select r ->> 'calculatedHours' = '2' and r ->> 'lateBand' = 'on_time' and r ->> 'reviewRoute' = 'department_manager'
                  from (select api.submit_volunteering_entry('content_writing', 'content_blog_500_1000', now() - interval '2 hours',
                               '{"wordCount": 800}', 'Wrote a blog about reading circles.', 'https://example.org/blog') r) x),
               'a member''s blog earns 2 h, on time, routed to their department manager');
select test.ok((api.submit_volunteering_entry('content_writing', 'content_script_copy', now() - interval '3 days', '{"preApprovedHours": 2.5}',
                'Wrote the campaign script.', null, 'Agreed with manager on 1 Dec') ->> 'lateBand') = 'late_48h_to_7d', 'three days late: review band, full credit');
select test.ok((select (r ->> 'maxAwardedHours')::numeric = 2.4 and r ->> 'lateBand' = 'over_7_days'
                  from (select api.submit_volunteering_entry('content_writing', 'content_editing', now() - interval '10 days',
                               '{"wordCount": 3000}', 'Proofread the annual report.', null) r) x),
               'over seven days late: award capped at 80% (3 h → 2.4 h)');
select test.ok((select review_due_at > now() + interval '4 days' from public.volunteering_entries where member_id = 'PK-M1' limit 1), 'review is due in five working days');

-- Daily cap on outreach calls: 3 per day across submissions. All three calls use the same moment,
-- so they fall on the same India day even when the tests run just after midnight there.
select test.ok((api.submit_volunteering_entry('pr', 'pr_calls', now() - interval '1 hour', '{"callCount": 2}', 'Called two partner schools.', null) ->> 'calculatedHours') = '1', 'two calls earn 1 h');
select test.expect_error($q$select api.submit_volunteering_entry('pr', 'pr_calls', now() - interval '1 hour', '{"callCount": 2}', 'Called two more schools.', null)$q$, 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
select test.expect_error($q$select api.submit_volunteering_entry('pr', 'pr_calls', now() - interval '1 hour', '{"callCount": 1.5}', 'Called one and a half schools.', null)$q$, 'VOLUNTEERING_DAILY_ACTIVITY_LIMIT');
select test.ok((api.submit_volunteering_entry('pr', 'pr_calls', now() - interval '20 minutes', '{"callCount": 1}', 'Called one more school.', null) ->> 'ok')::boolean, 'a third call the same day is allowed');

-- One-time module bonus per reference.
select test.ok((api.submit_volunteering_entry('curriculum_development', 'curriculum_full_module', now() - interval '1 hour', '{"moduleReference": "Module A: Phonics"}',
                'Completed the full phonics module.', null) ->> 'calculatedHours') = '2', 'a completed module earns the 2 h bonus');
select test.expect_error($q$select api.submit_volunteering_entry('curriculum_development', 'curriculum_full_module', now(), '{"moduleReference": "module a: phonics"}', 'Same module again here.', null)$q$, 'VOLUNTEERING_ACTIVITY_ALREADY_LOGGED');
select test.ok((select input_values = '{"moduleReference": "Module A: Phonics"}'::jsonb from public.volunteering_entries where activity_id = 'curriculum_full_module'),
               'only the activity''s own form fields are stored');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-MGR' and event_type = 'volunteer.entry_pending_review'),
               'the department manager is told an entry awaits review');

-- Routing for leaders.
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.submit_volunteering_entry('content_writing', 'content_editing', now() - interval '1 hour', '{"wordCount": 1000}', 'Edited the team guide.', null) ->> 'reviewRoute')
               = 'integrated_operations', 'a manager''s entry goes to Integrated Operations');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.submit_volunteering_entry('content_writing', 'content_editing', now() - interval '1 hour', '{"wordCount": 1000}', 'Edited the IO handbook.', null) ->> 'reviewRoute')
               = 'executive_council', 'Integrated Operations'' entry goes to the Executive Council');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((api.submit_volunteering_entry('content_writing', 'content_editing', now() - interval '1 hour', '{"wordCount": 1000}', 'Edited the Council minutes.', null) ->> 'reviewRoute')
               = 'executive_council', 'a Council member''s entry goes to the Executive Council');
reset role;

-- ================================================================ REVIEW ==
-- IDs the reviewer cannot see are looked up as the database owner (RLS hides them, correctly).
select entry_id as io_entry from public.volunteering_entries where member_id = 'PK-IO' \gset
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.review_volunteering_entry((select entry_id from public.volunteering_entries where activity_id = 'content_blog_500_1000'), 'approve', null, '', true)
                ->> 'approvedHours')::numeric = 2, 'the manager approves the blog (output verified)');
select test.expect_error(format($q$select api.review_volunteering_entry(%L, 'approve', null, '', true)$q$, :'io_entry'), 'VOLUNTEERING_REVIEW_NOT_AUTHORISED');
select test.expect_error(format($q$select api.review_volunteering_entry(%L, 'adjust', 2.5, 'Too high for this edit', true)$q$,
                         (select entry_id from public.volunteering_entries where member_id = 'PK-M1' and late_band = 'over_7_days')), 'VOLUNTEERING_AWARD_OUT_OF_RANGE');
select test.ok((api.review_volunteering_entry((select entry_id from public.volunteering_entries where member_id = 'PK-M1' and late_band = 'over_7_days'),
                'approve', null, '', true) ->> 'approvedHours')::numeric = 2.4, 'approving a very late entry awards the 80% cap');
select test.ok((api.review_volunteering_entry((select entry_id from public.volunteering_entries where activity_id = 'curriculum_full_module'),
                'reject', null, 'Module still has gaps', false) ->> 'status') = 'rejected', 'the manager rejects the module claim with a note');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.submit_volunteering_entry('curriculum_development', 'curriculum_full_module', now() - interval '30 minutes', '{"moduleReference": "Module A: Phonics"}',
                'Completed the module with fixes.', null) ->> 'ok')::boolean, 'a rejected module can be claimed again');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.review_volunteering_entry((select entry_id from public.volunteering_entries where member_id = 'PK-MGR'), 'approve', null, '', true)
                ->> 'status') = 'approved', 'Integrated Operations reviews the manager''s entry');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format($q$select api.review_volunteering_entry(%L, 'approve', null, '', true)$q$,
                         (select entry_id from public.volunteering_entries where member_id = 'PK-EC1')), 'VOLUNTEERING_SELF_REVIEW_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.review_volunteering_entry((select entry_id from public.volunteering_entries where member_id = 'PK-EC1'), 'approve', null, '', true)
                ->> 'status') = 'approved', 'another Council member reviews a Council member''s entry');
reset role;

-- ================================================================ LEGACY ==
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.submit_legacy_volunteering_claim(30, 'Ran weekend reading sessions in 2024 before the portal.', null)$q$, 'VOLUNTEERING_LEGACY_WINDOW_CLOSED');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_set_volunteering_legacy_window(true, current_date + 5, current_date, 'Window', null, 'Open the legacy window')$q$, 'VOLUNTEERING_LEGACY_WINDOW_DATES_INVALID');
select test.ok((api.hr_set_volunteering_legacy_window(true, app.ist_today() - 1, app.ist_today() + 7, 'Submit pre-portal hours this week.',
                array['2026-12-25'::date, '2026-12-25'::date], 'Open the one-time legacy window') ->> 'holidayCount')::int = 1, 'HR opens the legacy window (duplicate holidays removed)');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.submit_legacy_volunteering_claim(30, 'Too short', null)$q$, 'VOLUNTEERING_LEGACY_EXPLANATION_REQUIRED');
select test.expect_error($q$select api.submit_legacy_volunteering_claim(0.25, 'Ran weekend reading sessions in 2024 before the portal.', null)$q$, 'VOLUNTEERING_LEGACY_HOURS_INVALID');
select test.ok((api.submit_legacy_volunteering_claim(30, 'Ran weekend reading sessions in 2024 before the portal.', null) ->> 'creditedHoursOnApproval')::numeric = 22.5,
               'legacy hours are credited at 75%');
select test.expect_error($q$select api.submit_legacy_volunteering_claim(10, 'A second claim is not allowed for anyone.', null)$q$, 'VOLUNTEERING_LEGACY_CLAIM_ALREADY_EXISTS');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((api.submit_legacy_volunteering_claim(500, 'Volunteered every weekend for three years before the portal.', null) ->> 'creditedHoursOnApproval')::numeric = 60,
               'legacy credit is capped at 60 h');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_review_legacy_volunteering_claim('PK-M2', 'reject', 'no')$q$, 'VOLUNTEERING_REVIEW_NOTE_REQUIRED');
select test.ok((api.hr_review_legacy_volunteering_claim('PK-M2', 'reject', 'No records could confirm these years') ->> 'status') = 'rejected', 'HR rejects a claim with a note');
select test.ok((api.hr_review_legacy_volunteering_claim('PK-M1', 'approve', '') ->> 'milestoneLevel')::int = 2,
               'HR approves: 2 h live + 2.4 h + 22.5 h legacy reaches Level 2 (the 20 h LOR)');
select test.expect_error($q$select api.hr_review_legacy_volunteering_claim('PK-M1', 'approve', '')$q$, 'VOLUNTEERING_LEGACY_CLAIM_NOT_PENDING');
reset role;
select test.ok((select source = 'legacy' and announcement_text like 'Project Kitab recognises Synthetic Member for reaching Level 1 (Certificate of Participation)%'
                  from public.volunteering_milestone_events where member_id = 'PK-M1' and level = 1), 'the milestone announcement uses the old wording');

-- Levels 4–5 need live hours: legacy credit never helps cross them.
insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
       activity_completed_at, calculated_hours, max_awarded_hours, approved_hours, output_description, status, review_route, late_band,
       review_due_at, reviewer_member_id, reviewed_at, review_decision)
values ('PK-M1', 'content_writing', 'content_writing', 'content_editing', 'Bulk synthetic credit', 'PK-VOLUNTEERING-2025-v1', current_date,
        now(), 80, 80, 80, 'Synthetic bulk credit for milestone tests.', 'approved', 'department_manager', 'on_time', now(), 'PK-MGR', now(), 'approve');
select test.ok(app.apply_volunteering_milestones('PK-M1', 'live') = 3, '84.4 h live + 22.5 h legacy: Level 3, not Level 4');
update public.volunteering_entries set calculated_hours = 100, max_awarded_hours = 100, approved_hours = 100 where activity_label = 'Bulk synthetic credit';
select test.ok(app.apply_volunteering_milestones('PK-M1', 'live') = 4, '104.4 h live: Level 4');

-- =========================================================== CERTIFICATES ==
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.request_volunteering_certificate(1) ->> 'title') = 'Certificate of Participation', 'a member requests an earned certificate');
select test.ok((api.request_volunteering_certificate(1) ->> 'status') = 'requested', 'requests can recur');
select test.expect_error($q$select api.request_volunteering_certificate(5)$q$, 'VOLUNTEERING_MILESTONE_NOT_REACHED');
select test.expect_error($q$select api.request_volunteering_certificate(9)$q$, 'VOLUNTEERING_CERTIFICATE_LEVEL_INVALID');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error(format($q$select api.hr_update_volunteering_certificate(%L, 'dispatched', '', '', '')$q$,
                         (select min(request_id) from public.volunteering_certificate_requests)), 'VOLUNTEERING_CERTIFICATE_DISPATCH_DETAILS_REQUIRED');
select test.ok((api.hr_update_volunteering_certificate((select min(request_id) from public.volunteering_certificate_requests), 'dispatched',
                'Synthetic Director', 'Email (PDF)', 'Signed copy sent') ->> 'status') = 'dispatched', 'HR records the real signatory and dispatch');
select test.expect_error(format($q$select api.hr_update_volunteering_certificate(%L, 'archived', '', '', '')$q$,
                         (select max(request_id) from public.volunteering_certificate_requests)), 'VOLUNTEERING_CERTIFICATE_STATUS_INVALID');
reset role;

-- ======================================================= RULE GROUPS (DATA-007) ==
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_set_department_rule_group('campaigns', 'juggling', 'Give campaigns a schedule')$q$, 'VOLUNTEERING_RULE_GROUP_INVALID');
select test.ok((api.admin_set_department_rule_group('campaigns', 'pr', 'Campaigns uses the PR schedule') ->> 'ruleGroup') = 'pr', 'HR gives a department an explicit schedule');
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.submit_volunteering_entry('campaigns', 'pr_press_release', now() - interval '1 hour', '{}', 'Drafted the campaign press release.', null) ->> 'ok')::boolean,
               'members of that department can now log its activities');
reset role;

-- =============================================================== REMOVAL ==
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_remove_volunteer_from_programme('PK-HR', 'Trying to remove my own account here')$q$, 'VOLUNTEERING_SELF_REMOVAL_NOT_ALLOWED');
select test.expect_error($q$select api.hr_remove_volunteer_from_programme('PK-M1', 'Too short')$q$, 'VOLUNTEERING_REMOVAL_REASON_REQUIRED');
select test.ok((api.hr_remove_volunteer_from_programme('PK-M1', 'Fabricated evidence found on several entries') ->> 'certificatesVoided')::int = 2,
               'removal voids every certificate request');
reset role;
select test.ok((select status = 'active' from public.members where member_id = 'PK-M1'), 'portal membership is unchanged');
select set_config('request.jwt.claims', '{"sub":"44444444-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.submit_volunteering_entry('content_writing', 'content_editing', now(), '{"wordCount": 500}', 'Edited one more article.', null)$q$, 'VOLUNTEERING_PROGRAMME_REMOVED');
select test.expect_error($q$select api.request_volunteering_certificate(1)$q$, 'VOLUNTEERING_PROGRAMME_REMOVED');
reset role;
select test.ok((select programme_status = 'removed' from public.volunteering_ledgers where member_id = 'PK-M1'), 'the ledger shows the removal');
select test.ok((select count(*) from public.audit_log where module = 'volunteering') >= 15, 'every volunteering action is audited');

\echo ALL TESTS PASSED
