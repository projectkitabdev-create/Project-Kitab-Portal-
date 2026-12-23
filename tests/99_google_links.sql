-- =============================================================================
-- Migration 8700: department meeting links and the personal calendar feed. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('gl_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('gl_div', 'gl_a', 'Department A', 'active'), ('gl_div', 'gl_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('81008100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'g' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 10) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('81008100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'g' || n || '@example.org',
       t, 'active', tier, 'gl_a'
from (values (1, 'PK-GL-MGR', 'appointed_role', null), (2, 'PK-GL-POC', 'regular_member', 'tier_2'),
             (3, 'PK-GL-V1', 'regular_member', 'tier_1'), (4, 'PK-GL-V2', 'regular_member', 'tier_1'),
             (5, 'PK-GL-BMGR', 'appointed_role', null), (6, 'PK-GL-DIR', 'appointed_role', null),
             (7, 'PK-GL-DIV', 'appointed_role', null), (8, 'PK-GL-IO', 'appointed_role', null),
             (9, 'PK-GL-EC', 'appointed_role', null), (10, 'PK-GL-OUT', 'regular_member', 'tier_1')) v(n, m, t, tier);
update public.members set primary_department_id = 'gl_b' where member_id in ('PK-GL-BMGR', 'PK-GL-OUT');
insert into public.member_departments (member_id, department_id) values
  ('PK-GL-MGR', 'gl_a'), ('PK-GL-POC', 'gl_a'), ('PK-GL-V1', 'gl_a'), ('PK-GL-V2', 'gl_a'), ('PK-GL-BMGR', 'gl_b'),
  ('PK-GL-DIR', 'gl_a'), ('PK-GL-OUT', 'gl_b');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-GL-MGR', 'PK-GL-POC', 'PK-GL-V1', 'PK-GL-V2', 'PK-GL-BMGR', 'PK-GL-DIR',
                                             'PK-GL-DIV', 'PK-GL-IO', 'PK-GL-EC', 'PK-GL-OUT']) m;
-- Manager of A (below a director), Director of B, Director of A, Division Director of A, IO, Council.
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-GL-MGR', 'department_manager', 'gl_a'), ('PK-GL-BMGR', 'department_director', 'gl_b'),
  ('PK-GL-DIR', 'department_director', 'gl_a'), ('PK-GL-DIV', 'division_director', 'gl_a'),
  ('PK-GL-IO', 'integrated_operations', null), ('PK-GL-EC', 'executive_council', null);
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-GL-MGR');

\set mgr  '{"sub":"81008100-0000-0000-0000-000000000001"}'
\set poc  '{"sub":"81008100-0000-0000-0000-000000000002"}'
\set v1   '{"sub":"81008100-0000-0000-0000-000000000003"}'
\set v2   '{"sub":"81008100-0000-0000-0000-000000000004"}'
\set bmgr '{"sub":"81008100-0000-0000-0000-000000000005"}'
\set dir  '{"sub":"81008100-0000-0000-0000-000000000006"}'
\set div  '{"sub":"81008100-0000-0000-0000-000000000007"}'
\set io   '{"sub":"81008100-0000-0000-0000-000000000008"}'
\set ec   '{"sub":"81008100-0000-0000-0000-000000000009"}'
\set out  '{"sub":"81008100-0000-0000-0000-000000000010"}'

-- An event in 3 days run by the POC, and a drive the same day. Volunteer 1 is going to both.
select test.ready_site('Community library', 'CP', 'PK-GL-POC') as site \gset
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select (api.create_drive('gl_a', 'event', 'Book fair, Saturday', 'Community hall, Sector 4', date_trunc('hour', now()) + interval '3 days',
        date_trunc('hour', now()) + interval '3 days 3 hours', 'Stalls, reading corner; bring water.', null, 'PK-GL-POC') ->> 'driveId') as ev \gset
select (api.create_drive('gl_a', 'drive', 'Story hour', 'Library, Sector 9', date_trunc('hour', now()) + interval '3 days',
        date_trunc('hour', now()) + interval '3 days 2 hours', 'Reading with the children.', null, 'PK-GL-POC', :'site') ->> 'driveId') as dr \gset
reset role;
select set_config('request.jwt.claims', :'v1', false);
set role authenticated; select api.rsvp_drive(:'ev', true); select api.rsvp_drive(:'dr', true); reset role;

-- ======================================================= DEPARTMENT MEETING LINKS ==
-- Blocked: a volunteer, the department's manager (below a director), another department's director.
select set_config('request.jwt.claims', :'v1', false);
set role authenticated;
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'https://meet.google.com/abc-defg-hij')$q$, 'MEET_LINK_NOT_ALLOWED');
select test.expect_error($q$insert into public.department_meetings (department_id, meet_url, updated_by_member_id)
                            values ('gl_a', 'https://meet.google.com/abc-defg-hij', 'PK-GL-V1')$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'https://meet.google.com/abc-defg-hij')$q$, 'MEET_LINK_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'bmgr', false);
set role authenticated;
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'https://meet.google.com/abc-defg-hij')$q$, 'MEET_LINK_NOT_ALLOWED');
reset role;

-- Only real Meet links, a short "when" note, a real department.
select set_config('request.jwt.claims', :'dir', false);
set role authenticated;
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'https://zoom.us/j/123456')$q$, 'MEET_URL_INVALID');
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'http://meet.google.com/abc-defg-hij')$q$, 'MEET_URL_INVALID');
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'https://meet.google.com.evil.example/abc-defg-hij')$q$, 'MEET_URL_INVALID');
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'https://meet.google.com/abc defg')$q$, 'MEET_URL_INVALID');
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'javascript:alert(1)')$q$, 'MEET_URL_INVALID');
select test.expect_error($q$select api.set_department_meet_link('gl_a', 'https://meet.google.com/abc-defg-hij', repeat('x', 81))$q$, 'MEET_SCHEDULE_INVALID');
select test.expect_error($q$select api.set_department_meet_link('no_such_dept', 'https://meet.google.com/abc-defg-hij')$q$, 'DEPARTMENT_NOT_FOUND');
-- Allowed: the Director sets it (trimmed), with when it happens.
select test.ok((api.set_department_meet_link('gl_a', ' https://meet.google.com/abc-defg-hij ', ' Mondays, 7 pm ') ->> 'meetUrl')
               = 'https://meet.google.com/abc-defg-hij', 'the department''s Director sets the meeting link (trimmed)');
reset role;
-- The Division Director, Integrated Operations and the Council may change it too.
select set_config('request.jwt.claims', :'div', false);
set role authenticated;
select test.ok((api.set_department_meet_link('gl_a', 'https://meet.google.com/lookup/weekly-a?authuser=0', 'Mondays, 7 pm') ->> 'ok')::boolean,
               'the Division Director changes it (a lookup link with a query string)');
reset role;
select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select test.ok((api.set_department_meet_link('gl_b', 'https://meet.google.com/xyz-abcd-efg') ->> 'ok')::boolean,
               'Integrated Operations sets any department''s link');
reset role;
select set_config('request.jwt.claims', :'ec', false);
set role authenticated;
select test.ok((api.set_department_meet_link('gl_a', 'https://meet.google.com/abc-defg-hij', 'Mondays, 7 pm') ->> 'ok')::boolean,
               'the Executive Council sets any department''s link');
reset role;

-- Who reads it: the department's members (and its manager); not other departments' members.
select set_config('request.jwt.claims', :'v2', false);
set role authenticated;
select test.ok((select meet_url = 'https://meet.google.com/abc-defg-hij' and schedule = 'Mondays, 7 pm' and updated_by_member_id = 'PK-GL-EC'
                  from public.department_meetings where department_id = 'gl_a'), 'a member of the department reads the link and when it is');
select test.ok(not exists (select 1 from public.department_meetings where department_id = 'gl_b'), 'but not another department''s link');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok(not exists (select 1 from public.department_meetings where department_id = 'gl_a'), 'a member of another department does not see it');
select test.ok(exists (select 1 from public.department_meetings where department_id = 'gl_b'), 'they see their own department''s link');
reset role;
-- The HR Lead reads them all, and still cannot set one.
insert into public.role_assignments (member_id, role_code) values ('PK-GL-OUT', 'hr_admin');
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok((select count(*) from public.department_meetings) = 2, 'the HR Lead reads every department''s link');
select test.expect_error($q$select api.set_department_meet_link('gl_a', '')$q$, 'MEET_LINK_NOT_ALLOWED');
reset role;
delete from public.role_assignments where member_id = 'PK-GL-OUT' and role_code = 'hr_admin';
set role anon;
select test.expect_error($q$select count(*) from public.department_meetings$q$, 'permission denied');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'department.meet_link_set' and actor_member_id = 'PK-GL-DIR'), 'setting a meeting link is audited');

-- An empty link clears it.
select set_config('request.jwt.claims', :'dir', false);
set role authenticated;
select test.ok((api.set_department_meet_link('gl_a', '') ->> 'meetUrl') is null, 'an empty link clears it');
select test.ok(not exists (select 1 from public.department_meetings where department_id = 'gl_a'), 'and the board shows none');
reset role;
select test.expect_error($q$insert into public.department_meetings (department_id, meet_url, updated_by_member_id)
                            values ('gl_a', 'https://example.org/x', 'PK-GL-DIR')$q$, 'department_meetings_meet_url_check');

-- ================================================================= CALENDAR FEED ==
-- Some deadlines for volunteer 1: open work, finished work, a request they own, a post they own.
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, due_date, assigned_by_member_id, status) values
  ('WA-GL-OPEN', 'PK-GL-V1', 'gl_a', 'Write the; story, card', 'Two pages for ages 6 to 8.' || E'\n' || 'Use the template.',
   (now() at time zone 'Asia/Kolkata')::date + 5, 'PK-GL-MGR', 'assigned'),
  ('WA-GL-DONE', 'PK-GL-V1', 'gl_a', 'Old finished work', 'Already approved, so not on the calendar.',
   (now() at time zone 'Asia/Kolkata')::date + 6, 'PK-GL-MGR', 'approved'),
  ('WA-GL-V2', 'PK-GL-V2', 'gl_a', 'Someone else''s work', 'Not volunteer 1''s, so not on their calendar.',
   (now() at time zone 'Asia/Kolkata')::date + 5, 'PK-GL-MGR', 'assigned');
insert into public.department_requests (request_id, from_department_id, to_department_id, kind, title, brief, needed_by, status,
                                        requested_by_member_id, reply_due_at, owner_member_id) values
  ('REQ-GL-1', 'gl_b', 'gl_a', 'copy', 'Poster copy for the fair', 'Thirty words for the book fair poster, friendly tone.',
   (now() at time zone 'Asia/Kolkata')::date + 4, 'accepted', 'PK-GL-BMGR', now() + interval '1 day', 'PK-GL-V1');

-- Blocked: nobody signed in, and nobody can read the token table.
set role anon;
select test.expect_error($q$select api.my_calendar_feed()$q$, 'permission denied');
select test.expect_error($q$select api.reset_calendar_feed()$q$, 'permission denied');
select test.expect_error($q$select count(*) from app.calendar_feeds$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', :'v1', false);
set role authenticated;
select test.expect_error($q$select count(*) from app.calendar_feeds$q$, 'permission denied');
select test.ok((api.my_calendar_feed() ->> 'on')::boolean = false, 'the feed is off until the member turns it on');
select test.expect_error($q$select api.turn_off_calendar_feed()$q$, 'CALENDAR_FEED_NOT_ON');
select (api.reset_calendar_feed() ->> 'token') as tok1 \gset
select test.ok(:'tok1' ~ '^pkcal_[0-9a-f]{64}$', 'turning it on makes a long random token');
select test.ok((api.my_calendar_feed() ->> 'token') = :'tok1', 'the member reads their own link again later');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'calendar_feed.on' and actor_member_id = 'PK-GL-V1'), 'turning it on is audited');

-- Another member never sees volunteer 1's token.
select set_config('request.jwt.claims', :'v2', false);
set role authenticated;
select test.ok((api.my_calendar_feed() ->> 'token') is null, 'another member does not get the token');
reset role;

-- The feed, fetched with no sign-in (as the Edge Function does with the anon key).
select set_config('request.jwt.claims', '', false);
set role anon;
select api.calendar_feed(:'tok1', 'https://portal.example.org') as ics \gset
select test.expect_error($q$select api.calendar_feed('pkcal_0000000000000000000000000000000000000000000000000000000000000000')$q$, 'CALENDAR_FEED_NOT_FOUND');
select test.expect_error($q$select api.calendar_feed('nonsense')$q$, 'CALENDAR_FEED_NOT_FOUND');
select test.expect_error($q$select api.calendar_feed(null)$q$, 'CALENDAR_FEED_NOT_FOUND');
select test.expect_error($q$select api.set_department_meet_link('gl_a', null)$q$, 'permission denied');
reset role;
select test.ok(:'ics' like E'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n%' and :'ics' like E'%END:VCALENDAR\r\n', 'the feed is an iCalendar document with CRLF lines');
select test.ok(:'ics' like '%UID:work-WA-GL-OPEN@portal.projectkitab%', 'open work with a due date is on it');
select test.ok(strpos(:'ics', 'SUMMARY:Due: Write the\; story\, card') > 0, 'text is escaped (semicolons, commas)');
select test.ok(strpos(:'ics', 'Two pages for ages 6 to 8.\nUse the template.') > 0, 'new lines in descriptions are escaped');
select test.ok(strpos(replace(:'ics', E'\r\n ', ''), 'Open in the portal: https://portal.example.org/work') > 0, 'each item links back to the portal');
select test.ok(:'ics' not like '%LOCATION:' || E'\r' || '%', 'no empty LOCATION lines');
select test.ok(:'ics' like '%DTSTART;VALUE=DATE:' || to_char((now() at time zone 'Asia/Kolkata')::date + 5, 'YYYYMMDD') || '%', 'deadlines are all-day');
select test.ok(:'ics' not like '%WA-GL-DONE%', 'approved work is left off');
select test.ok(:'ics' not like '%WA-GL-V2%', 'another member''s work is left off');
select test.ok(:'ics' like '%UID:request-REQ-GL-1@%', 'a request the member owns is on it');
select test.ok(:'ics' like '%UID:event-' || :'ev' || '@%', 'an event the member is going to is on it');
select test.ok(:'ics' like '%DTSTART:' || to_char((date_trunc('hour', now()) + interval '3 days') at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') || '%',
               'events carry their time in UTC');
select test.ok(:'ics' not like '%' || :'dr' || '%', 'drives are left off (on hold)');
select test.ok(not exists (select 1 from regexp_split_to_table(:'ics', E'\r\n') l where length(l) > 75), 'no line is longer than 75 characters');
select test.ok((select last_used_at is not null from app.calendar_feeds where member_id = 'PK-GL-V1'), 'a fetch is recorded');

-- The POC sees the event they run; volunteer 2 (not going) does not.
select set_config('request.jwt.claims', :'poc', false);
set role authenticated;
select (api.reset_calendar_feed() ->> 'token') as tokp \gset
reset role;
select set_config('request.jwt.claims', :'v2', false);
set role authenticated;
select (api.reset_calendar_feed() ->> 'token') as tok2 \gset
reset role;
set role anon;
select test.ok(api.calendar_feed(:'tokp') like '%UID:event-' || :'ev' || '@%', 'the POC''s feed has the event they run');
select test.ok(api.calendar_feed(:'tok2') not like '%UID:event-%', 'a member not going does not get the event');
select test.ok(api.calendar_feed(:'tok2') like '%UID:work-WA-GL-V2@%', 'each member gets their own work');
reset role;

-- Replacing the link: the old one stops working at once.
select set_config('request.jwt.claims', :'v1', false);
set role authenticated;
select (api.reset_calendar_feed() ->> 'token') as tok1b \gset
reset role;
select test.ok(:'tok1b' <> :'tok1', 'a new link is different');
set role anon;
select test.expect_error(format($q$select api.calendar_feed(%L)$q$, :'tok1'), 'CALENDAR_FEED_NOT_FOUND');
select test.ok(api.calendar_feed(:'tok1b') like 'BEGIN:VCALENDAR%', 'the new link works');
reset role;

-- A member who is no longer active: the feed stops.
update public.members set status = 'inactive' where member_id = 'PK-GL-V2';
set role anon;
select test.expect_error(format($q$select api.calendar_feed(%L)$q$, :'tok2'), 'CALENDAR_FEED_NOT_FOUND');
reset role;

-- Turning it off.
select set_config('request.jwt.claims', :'v1', false);
set role authenticated;
select test.ok((api.turn_off_calendar_feed() ->> 'on')::boolean = false, 'the member turns the feed off');
select test.ok((api.my_calendar_feed() ->> 'on')::boolean = false, 'it shows as off');
reset role;
set role anon;
select test.expect_error(format($q$select api.calendar_feed(%L)$q$, :'tok1b'), 'CALENDAR_FEED_NOT_FOUND');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'calendar_feed.off' and actor_member_id = 'PK-GL-V1'), 'turning it off is audited');

-- Of this migration's functions, anon may run only the feed.
select test.ok((select array_agg(distinct routine_name::text order by routine_name::text) = array['calendar_feed']
                  from information_schema.routine_privileges
                 where grantee in ('anon', 'PUBLIC') and routine_schema = 'api' and privilege_type = 'EXECUTE'
                   and routine_name in ('calendar_feed', 'my_calendar_feed', 'reset_calendar_feed', 'turn_off_calendar_feed', 'set_department_meet_link')),
               'of the new functions, anon may run only the calendar feed');
