-- =============================================================================
-- Migration 5300: Internship reports. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programs_education', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('53535353-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'u' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('53535353-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'u' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-IN-HR', 'appointed_role', 'hr'), (2, 'PK-IN-VMH', 'appointed_role', 'volunteer_management'),
             (3, 'PK-IN-INT', 'regular_member', 'volunteer_management'), (4, 'PK-IN-INT2', 'regular_member', 'volunteer_management'),
             (5, 'PK-IN-POC', 'regular_member', 'volunteer_management'), (6, 'PK-IN-OUT', 'regular_member', 'hr'),
             (7, 'PK-IN-BRD', 'appointed_role', 'hr'), (8, 'PK-IN-VMD', 'appointed_role', 'volunteer_management')) v(n, m, t, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-IN-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-IN-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-IN-HR', 'hr_admin', null), ('PK-IN-VMH', 'department_manager', 'volunteer_management'),
  ('PK-IN-BRD', 'executive_council', null), ('PK-IN-VMD', 'department_director', 'volunteer_management');

insert into public.partners (partner_id, name, name_key, kind, city, city_key, owner_member_id, stage, created_by_member_id, university_poc_member_id) values
  ('PTR-IC', 'Synthetic Intern College', 'syntheticinterncollege', 'college', 'Pune', 'pune', 'PK-IN-VMH', 8, 'PK-IN-VMH', 'PK-IN-POC'),
  ('PTR-IS', 'Synthetic Intern School',  'syntheticinternschool',  'school',  'Pune', 'pune', 'PK-IN-VMH', 8, 'PK-IN-VMH', null);

\set hr   '{"sub":"53535353-0000-0000-0000-000000000001"}'
\set vmh  '{"sub":"53535353-0000-0000-0000-000000000002"}'
\set int  '{"sub":"53535353-0000-0000-0000-000000000003"}'
\set int2 '{"sub":"53535353-0000-0000-0000-000000000004"}'
\set poc  '{"sub":"53535353-0000-0000-0000-000000000005"}'
\set out  '{"sub":"53535353-0000-0000-0000-000000000006"}'
\set brd  '{"sub":"53535353-0000-0000-0000-000000000007"}'
\set vmd  '{"sub":"53535353-0000-0000-0000-000000000008"}'

-- ================================================================ BLOCKED (opening) ==
select set_config('request.jwt.claims', :'int', false);
set role authenticated;
select test.expect_error($q$select api.open_internship('PK-IN-INT2', app.ist_today(), app.ist_today() + 60, 'PK-IN-VMH', 'PTR-IC')$q$,
                         'INTERNSHIP_NOT_AUTHORISED');
select test.expect_error('select api.internship_options()', 'INTERNSHIP_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.expect_error($q$select api.open_internship('PK-IN-INT', app.ist_today() - 40, app.ist_today() + 20, 'PK-IN-OUT', 'PTR-IC')$q$,
                         'INTERNSHIP_SUPERVISOR_INVALID');
select test.expect_error($q$select api.open_internship('PK-IN-INT', app.ist_today() - 40, app.ist_today() + 20, 'PK-IN-INT', 'PTR-IC')$q$,
                         'INTERNSHIP_SUPERVISOR_INVALID');
select test.expect_error($q$select api.open_internship('PK-IN-INT', app.ist_today(), app.ist_today() + 10, 'PK-IN-VMH', 'PTR-IC')$q$,
                         'INTERNSHIP_DATES_INVALID');
select test.expect_error($q$select api.open_internship('PK-IN-INT', app.ist_today(), app.ist_today() + 60, 'PK-IN-VMH', 'PTR-IS')$q$,
                         'INTERNSHIP_UNIVERSITY_INVALID');
select test.expect_error($q$select api.open_internship('PK-IN-INT', app.ist_today(), app.ist_today() + 60, 'PK-IN-VMH', null, ' ')$q$,
                         'INTERNSHIP_UNIVERSITY_INVALID');
select test.expect_error($q$select api.open_internship('PK-NOBODY', app.ist_today(), app.ist_today() + 60, 'PK-IN-VMH', 'PTR-IC')$q$,
                         'INTERNSHIP_MEMBER_NOT_FOUND');
select test.expect_error($q$insert into public.internships (member_id, university, started_on, planned_end_on, supervisor_member_id, opened_by_member_id)
                            values ('PK-IN-INT', 'X college', current_date, current_date + 40, 'PK-IN-VMH', 'PK-IN-HR')$q$, 'permission denied');

-- ================================================================ ALLOWED (opening) ==
select test.ok(jsonb_array_length(api.internship_options('PK-IN-INT') -> 'supervisors') = 2,
               'the supervisors offered are the two Volunteer Management heads');
select test.ok(jsonb_array_length(api.internship_options() -> 'colleges') = 1, 'only colleges are offered as universities');
create temp table ids (k text, v text);
grant all on ids to authenticated;
insert into ids select 'int', api.open_internship('PK-IN-INT', app.ist_today() - 40, app.ist_today() + 20, 'PK-IN-VMH', 'PTR-IC') ->> 'internshipId';
insert into ids select 'int2', api.open_internship('PK-IN-INT2', app.ist_today() - 5, app.ist_today() + 55, 'PK-IN-VMH', null,
                                                   '  Synthetic Typed University ') ->> 'internshipId';
select test.expect_error($q$select api.open_internship('PK-IN-INT', app.ist_today(), app.ist_today() + 60, 'PK-IN-VMH', 'PTR-IC')$q$,
                         'INTERNSHIP_ALREADY_OPEN');
select test.ok((select university from public.internships where member_id = 'PK-IN-INT2') = 'Synthetic Typed University',
               'a typed university is kept, trimmed');
reset role;
select test.ok((select count(*) = 2 from public.notifications where recipient_member_id = 'PK-IN-VMH' and event_type = 'internship.supervising'),
               'the supervisor is told about each intern');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-IN-INT' and event_type = 'internship.opened'),
               'the intern is told');

-- ================================================================ BLOCKED (reports) ==
select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.expect_error(format($q$select api.send_internship_report(%L, 'strong', 'On time', 'meets', 'Good work', 'meets', 'Clear',
                                   'strong', 'Kind', 'Ran the reading corner well.', 'Plan drives earlier.', 'completed')$q$,
                                (select v from ids where k = 'int2')), 'INTERNSHIP_REPORT_TOO_EARLY');
select test.expect_error(format($q$select api.send_internship_report(%L, 'superb', 'On time', 'meets', 'Good work', 'meets', 'Clear',
                                   'strong', 'Kind', 'Ran the reading corner well.', 'Plan drives earlier.', 'completed')$q$,
                                (select v from ids where k = 'int')), 'INTERNSHIP_RATING_INVALID');
select test.expect_error(format($q$select api.send_internship_report(%L, 'strong', 'On time', 'meets', 'Good work', 'meets', 'Clear',
                                   'strong', 'Kind', 'Fine', 'Plan drives earlier.', 'completed')$q$,
                                (select v from ids where k = 'int')), 'INTERNSHIP_SUMMARY_REQUIRED');
select test.expect_error(format($q$select api.send_internship_report(%L, 'strong', '', 'meets', 'Good work', 'meets', 'Clear',
                                   'strong', 'Kind', 'Ran the reading corner well.', 'Plan drives earlier.', 'completed')$q$,
                                (select v from ids where k = 'int')), 'INTERNSHIP_REASON_REQUIRED');
select test.expect_error(format($q$select api.send_internship_report(%L, 'strong', 'On time', 'meets', 'Good work', 'meets', 'Clear',
                                   'strong', 'Kind', 'Ran the reading corner well.', 'Plan drives earlier.', 'passed')$q$,
                                (select v from ids where k = 'int')), 'INTERNSHIP_OUTCOME_INVALID');
select test.expect_error(format($q$select api.close_internship(%L, 'Left the programme')$q$, (select v from ids where k = 'int')),
                         'INTERNSHIP_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', :'vmd', false);
set role authenticated;
select test.expect_error(format($q$select api.send_internship_report(%L, 'strong', 'On time', 'meets', 'Good work', 'meets', 'Clear',
                                   'strong', 'Kind', 'Ran the reading corner well.', 'Plan drives earlier.', 'completed')$q$,
                                (select v from ids where k = 'int')), 'INTERNSHIP_NOT_SUPERVISOR');
reset role;

select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.internships), 'a member outside the intern''s department reads no internship');
select test.ok(jsonb_array_length(api.internships()) = 0, 'and the list is empty for them');
reset role;

-- ================================================================ ALLOWED (reports) ==
select set_config('request.jwt.claims', :'int', false);
set role authenticated;
select test.ok((select count(*) = 1 from public.internships), 'the intern reads their internship');
select test.ok((select (e->>'dueOn')::date = app.ist_today() - 10 and e->'numbers' = 'null'::jsonb
                  from jsonb_array_elements(api.internships()) e), 'the intern sees the due date, not the supervisor''s numbers');
reset role;

select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.ok((select bool_and(e->'numbers' is not null and e->'numbers' <> 'null'::jsonb) from jsonb_array_elements(api.internships()) e),
               'the supervisor sees the hours and drives for the internship period');
select test.ok((select (e->>'canWrite')::boolean and (e->>'overdue')::boolean from jsonb_array_elements(api.internships()) e
                 where e->>'memberId' = 'PK-IN-INT'), 'a report 40 days in is writable and overdue');
select test.ok((select not (e->>'canWrite')::boolean from jsonb_array_elements(api.internships()) e
                 where e->>'memberId' = 'PK-IN-INT2'), 'a report 5 days in is not writable yet');
select test.ok((api.send_internship_report((select v from ids where k = 'int'), 'strong', 'Always on time', 'meets', 'Good work',
                  'meets', 'Clear updates', 'outstanding', 'Kind to every child', 'Ran the reading corner well.',
                  'Plan drives a week earlier.', 'completed') ->> 'ok')::boolean, 'the supervisor sends the report');
select test.expect_error(format($q$select api.send_internship_report(%L, 'strong', 'On time', 'meets', 'Good work', 'meets', 'Clear',
                                   'strong', 'Kind', 'Ran the reading corner well.', 'Plan drives earlier.', 'completed')$q$,
                                (select v from ids where k = 'int')), 'INTERNSHIP_NOT_OPEN');
select test.expect_error(format($q$update public.internship_reports set outcome = 'repeat_recommended' where internship_id = %L$q$,
                                (select v from ids where k = 'int')), 'permission denied');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-IN-INT' and event_type = 'internship.report_sent'),
               'the intern is told the report is ready');

select set_config('request.jwt.claims', :'int', false);
set role authenticated;
select test.ok((select count(*) = 1 from public.internship_reports), 'the intern reads their sent report');
select test.ok((select e->>'outcome' = 'completed' and e->'report'->>'teamwork' = 'outstanding'
                  from jsonb_array_elements(api.internships()) e), 'the intern sees the whole report');
reset role;

select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select test.ok((select count(*) = 1 from jsonb_array_elements(api.internships()) e), 'the University POC sees the intern from their college');
select test.ok((select e->>'outcome' = 'completed' and (e->>'reported')::boolean and e->'report' = 'null'::jsonb and e->'numbers' = 'null'::jsonb
                  from jsonb_array_elements(api.internships()) e), 'the POC sees the outcome, not the report or the numbers');
select test.ok((select count(*) = 0 from public.internship_reports), 'the POC reads no report');
reset role;

select set_config('request.jwt.claims', :'vmd', false);
set role authenticated;
select test.ok((select count(*) = 2 from public.internships), 'another head of the department reads both internships');
select test.ok((select count(*) = 0 from public.internship_reports), 'but no report');
select test.ok((select bool_and(e->'report' = 'null'::jsonb and e->'numbers' = 'null'::jsonb) from jsonb_array_elements(api.internships()) e),
               'and the list shows them status only');
reset role;

select set_config('request.jwt.claims', :'brd', false);
set role authenticated;
select test.ok((select count(*) = 1 from public.internship_reports), 'the board reads the report');
reset role;

-- HR: reopen, change supervisor, close, repeat.
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.expect_error(format($q$select api.reopen_internship_report(%L, '')$q$, (select v from ids where k = 'int')), 'INTERNSHIP_NOTE_REQUIRED');
select test.expect_error(format($q$select api.reopen_internship_report(%L, 'Hours were missing')$q$, (select v from ids where k = 'int2')),
                         'INTERNSHIP_NOT_REPORTED');
select test.ok((api.reopen_internship_report((select v from ids where k = 'int'), 'Hours were missing') ->> 'ok')::boolean, 'HR reopens a report');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'internship.report_reopened' and details ->> 'outcome' = 'completed'),
               'the sent version is kept in the audit log');

select set_config('request.jwt.claims', :'int', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.internship_reports), 'the intern does not read a reopened report');
reset role;

select set_config('request.jwt.claims', :'vmh', false);
set role authenticated;
select test.ok((api.send_internship_report((select v from ids where k = 'int'), 'strong', 'Always on time', 'meets', 'Good work',
                  'meets', 'Clear updates', 'outstanding', 'Kind to every child', 'Ran the reading corner well.',
                  'Plan drives a week earlier.', 'repeat_recommended') ->> 'ok')::boolean, 'the supervisor sends it again');
reset role;

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.expect_error(format($q$select api.change_internship_supervisor(%L, 'PK-IN-VMD', '')$q$, (select v from ids where k = 'int2')),
                         'INTERNSHIP_NOTE_REQUIRED');
select test.ok((api.change_internship_supervisor((select v from ids where k = 'int2'), 'PK-IN-VMD', 'Manager on leave') ->> 'ok')::boolean,
               'HR changes the supervisor');
select test.ok((api.close_internship((select v from ids where k = 'int2'), 'Left the programme') ->> 'ok')::boolean, 'HR closes an internship');
select test.ok((api.open_internship('PK-IN-INT', app.ist_today(), app.ist_today() + 45, 'PK-IN-VMH', 'PTR-IC', null,
                                    (select v from ids where k = 'int')) ->> 'ok')::boolean, 'a repeat is a new internship');
select test.ok((select count(*) = 2 from public.internships where member_id = 'PK-IN-INT'), 'the first internship stays on record');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-IN-VMD' and event_type = 'internship.supervising'),
               'the new supervisor is told');
