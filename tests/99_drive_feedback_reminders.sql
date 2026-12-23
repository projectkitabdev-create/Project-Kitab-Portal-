-- =============================================================================
-- Migration 6300: reminding attendees to send drive feedback. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programs_education', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('63006300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'u' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('63006300-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'u' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-FR-MGR', 'appointed_role', 'volunteer_management'), (2, 'PK-FR-POC', 'regular_member', 'volunteer_management'),
             (3, 'PK-FR-V1', 'regular_member', 'volunteer_management'), (4, 'PK-FR-V2', 'regular_member', 'volunteer_management'),
             (5, 'PK-FR-V3', 'regular_member', 'volunteer_management'), (6, 'PK-FR-OUT', 'regular_member', 'hr')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-FR-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-FR-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-FR-MGR', 'department_manager', 'volunteer_management');
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-FR-MGR');

\set mgr '{"sub":"63006300-0000-0000-0000-000000000001"}'
\set poc '{"sub":"63006300-0000-0000-0000-000000000002"}'
\set v1  '{"sub":"63006300-0000-0000-0000-000000000003"}'
\set v3  '{"sub":"63006300-0000-0000-0000-000000000005"}'
\set out '{"sub":"63006300-0000-0000-0000-000000000006"}'

-- A drive two days away, with V1, V2 and V3 going.
select test.ready_site('Community library', 'CP', 'PK-FR-POC') as site \gset
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select (api.create_drive('volunteer_management', 'drive', 'Story hour', 'Community library', date_trunc('hour', now()) + interval '2 days',
        date_trunc('hour', now()) + interval '2 days 2 hours', 'Reading with the children.', null, 'PK-FR-POC', :'site') ->> 'driveId') as d1 \gset
reset role;
insert into public.drive_rsvps (drive_id, member_id) select :'d1', m from unnest(array['PK-FR-V1', 'PK-FR-V2', 'PK-FR-V3']) m;

-- ================================================================ BLOCKED (before the drive ends) ==
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.expect_error(format('select api.remind_drive_feedback(%L)', :'d1'), 'DRIVE_FEEDBACK_REMIND_WINDOW');
reset role;

select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select api.save_drive_brief(:'d1', 'Library main gate, 9:45', 'POC on the drive group', null, 'Kitab T-shirt', 'Water', null, '');
select api.mark_drive_briefed(:'d1');
reset role;

-- The drive has happened: all three came; V1 has sent feedback.
update public.drives set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where drive_id = :'d1';
select starts_at as s1 from public.drives where drive_id = :'d1' \gset
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select api.record_drive_attendance(:'d1', m, :'s1'::timestamptz, :'s1'::timestamptz + interval '2 hours')
  from unnest(array['PK-FR-V1', 'PK-FR-V2', 'PK-FR-V3']) m;
reset role;
select set_config('request.jwt.claims', :'v1', false);
set role authenticated;
select api.submit_drive_feedback(:'d1', 5, 'The children loved it.', '');
reset role;

-- ================================================================ BLOCKED (who) ==
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format('select api.remind_drive_feedback(%L)', :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'v3', false);
set role authenticated;
select test.expect_error(format('select api.remind_drive_feedback(%L)', :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select test.ok(not has_function_privilege('anon', 'api.remind_drive_feedback(text)', 'execute'), 'anon cannot remind');

-- ================================================================ ALLOWED ==
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((api.remind_drive_feedback(:'d1') ->> 'reminded')::int = 2, 'the POC reminds the two who came and sent nothing');
reset role;
select test.ok((select count(*) = 2 from public.notifications where event_type = 'drive.feedback_reminder'
                and recipient_member_id in ('PK-FR-V2', 'PK-FR-V3')), 'V2 and V3 are told');
select test.ok(not exists (select 1 from public.notifications where event_type = 'drive.feedback_reminder' and recipient_member_id = 'PK-FR-V1'),
               'V1, who sent feedback, is not');
select test.ok(exists (select 1 from public.audit_log where event_type = 'drive.feedback_reminded'), 'the reminder is audited');

-- ================================================================ BLOCKED (again within a day) ==
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error(format('select api.remind_drive_feedback(%L)', :'d1'), 'DRIVE_FEEDBACK_REMINDED_RECENTLY');
reset role;

-- A day later the department manager may remind again; once everyone has replied there is no one to remind.
update public.drives set feedback_reminded_at = now() - interval '25 hours' where drive_id = :'d1';
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((api.remind_drive_feedback(:'d1') ->> 'reminded')::int = 2, 'the manager reminds again a day later');
reset role;
insert into public.drive_feedback (drive_id, member_id, rating) values (:'d1', 'PK-FR-V2', 4), (:'d1', 'PK-FR-V3', 3);
update public.drives set feedback_reminded_at = now() - interval '25 hours' where drive_id = :'d1';
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.expect_error(format('select api.remind_drive_feedback(%L)', :'d1'), 'DRIVE_FEEDBACK_NONE_MISSING');
reset role;

-- After 14 days the window has closed.
delete from public.drive_feedback where drive_id = :'d1' and member_id = 'PK-FR-V3';
update public.drives set starts_at = now() - interval '15 days 2 hours', ends_at = now() - interval '15 days' where drive_id = :'d1';
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.expect_error(format('select api.remind_drive_feedback(%L)', :'d1'), 'DRIVE_FEEDBACK_REMIND_WINDOW');
reset role;
