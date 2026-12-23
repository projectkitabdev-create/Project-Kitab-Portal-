-- Step 4: a parent's consent, notices, the clock, hours corrections and the team's overview. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('integrated_operations', 'Integrated Operations'), ('programs_education', 'Programs and Education') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('integrated_operations', 'volunteer_management', 'Volunteer Management', 'active'), ('programs_education', 'vt_pe', 'Curriculum', 'active'), ('integrated_operations', 'vt_x', 'Department X', 'active')
  on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97059707-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'vt' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 40) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-VT-' || r, ('97059707-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'vt' || n || '@example.org',
       case when r in ('PLAIN', 'POC', 'PEVOL') then 'regular_member' else 'appointed_role' end, 'active', case when r in ('PLAIN', 'POC', 'PEVOL') then 'tier_1' end, d
from (values (1, 'HR', 'vt_x'), (2, 'HEAD', 'volunteer_management'), (3, 'PLAIN', 'vt_x'), (4, 'COUNCIL', 'vt_x'), (5, 'PEHEAD', 'vt_pe'), (6, 'PEVOL', 'vt_pe'),
             (7, 'POC', 'volunteer_management'), (8, 'IO', 'vt_x')) v(n, r, d);
insert into public.member_departments (member_id, department_id) select member_id, primary_department_id from public.members where member_id like 'PK-VT-%';
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-VT-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-VT-HR', 'hr_admin', null), ('PK-VT-HEAD', 'department_manager', 'volunteer_management'),
  ('PK-VT-COUNCIL', 'executive_council', null), ('PK-VT-PEHEAD', 'department_manager', 'vt_pe'), ('PK-VT-IO', 'integrated_operations', null);
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id) values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-VT-HEAD');

\set today '(now() at time zone ''Asia/Kolkata'')::date'
create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97059707-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.as_user(int) to authenticated, anon;
create function test.kid(n int, p_due int, p_consent text default 'needed') returns text language sql as $$
  insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, consent_due_on, guidelines_version)
  values ('VOL-VT' || n, ('97059707-0000-0000-0000-0000000000' || n)::uuid, 'Kiran Synthetic ' || n, 'Pune', 'Aundh', 'friend', true, 'approved', p_consent, (now() at time zone 'Asia/Kolkata')::date + p_due, '2026-12');
  insert into public.volunteer_private (volunteer_id, email_lower, parent_email) values ('VOL-VT' || n, 'vt' || n || '@example.org', case when p_consent <> 'needed' then 'parent' || n || '@example.org' end);
  select 'VOL-VT' || n $$;
create function test.notices(p text) returns text language sql security definer as $$
  select coalesce(string_agg(title, ' | ' order by created_at, title), '') from public.volunteer_notices where volunteer_id = p $$;
grant execute on function test.notices(text) to authenticated;

-- ---- Sign-up switch, and the team is told once ----
set role authenticated;
select test.as_user(3);
select test.expect_error('select api.set_volunteer_signup(true)', 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(8);
select test.expect_error('select api.set_volunteer_signup(true)', 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(5);
select test.expect_error('select api.set_volunteer_signup(true)', 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(2);
select test.ok((api.set_volunteer_signup(true) ->> 'signupOpen')::boolean, 'a Volunteer Management head opens sign-up');
select test.as_user(20);
select api.volunteer_sign_up('Synthetic Adult', true, '9876543210', 'Pune', 'Kothrud', 'friend', true) #>> '{volunteer,volunteerId}' as adult \gset
select test.as_user(21);
select api.volunteer_sign_up('Synthetic Second', true, '9876543211', 'Pune', 'Kothrud', 'friend', true) #>> '{volunteer,volunteerId}' as second \gset
reset role;
select test.ok((select array_agg(recipient_member_id order by recipient_member_id) = '{PK-VT-HEAD,PK-VT-HR}' from public.notifications where event_type = 'volunteers.asked'),
  'HR and Volunteer Management heads hear about requests, one alert each until it is read');
select test.ok((select bool_and(body not like '%Synthetic%') from public.notifications where event_type = 'volunteers.asked'), 'the alert names nobody');

-- ---- A parent's consent ----
select test.kid(30, 7, 'email_given'), test.kid(31, 7, 'email_given'), test.kid(32, 7, 'email_given');
select test.ok((select count(*) = 3 and bool_and(kind = 'ask') and bool_and(first_name = 'Kiran') from app.consent_emails_due()), 'each parent''s email is due once the address is given');
select test.ok(app.first_name('www.bad.example/x <b>') = 'wwwbadexamplex' and app.first_name('123') = 'Your child' and app.first_name('प्रिया शर्मा') = 'प्रिया', 'the name in the email cannot carry a link');
select app.consent_email_start('VOL-VT30', 'ask') as c30 \gset
select app.consent_email_start('VOL-VT31', 'ask') as c31 \gset
select app.consent_email_start('VOL-VT32', 'ask') as c32 \gset
select app.consent_email_done(:'c30', true), app.consent_email_done(:'c31', true), app.consent_email_done(:'c32', false, 'EENVELOPE');
select test.ok(length(:'c30') = 64 and not exists (select 1 from public.volunteer_consent_links l where l::text like '%' || :'c30' || '%'), 'the code in the link is never stored');
select test.ok(not exists (select 1 from app.consent_emails_due()), 'sent and just-failed emails are not due again at once');
update public.volunteer_consent_links set failed_at = now() - interval '7 hours' where volunteer_id = 'VOL-VT32';
update public.volunteer_consent_links set sent_at = now() - interval '4 days' where volunteer_id = 'VOL-VT31';
select test.ok((select string_agg(volunteer_id || kind, ',' order by volunteer_id) = 'VOL-VT31reminder,VOL-VT32ask' from app.consent_emails_due()), 'a failed email is tried again and an unanswered one gets one reminder');
select set_config('request.jwt.claims', '', false);
set role anon;
select test.expect_error($q$select * from app.consent_emails_due()$q$, 'permission denied');
select test.expect_error($q$select app.consent_email_start('VOL-VT30', 'ask')$q$, 'permission denied');
select test.expect_error($q$select count(*) from public.volunteer_consent_links$q$, 'permission denied');
select test.ok(api.consent_view('nonsense') = '{"state": "gone"}' and api.consent_view(null) = '{"state": "gone"}', 'a made-up link says nothing');
select test.ok(api.consent_view(:'c30') = '{"state": "ask", "name": "Kiran"}', 'the page learns only a first name');
select test.expect_error($q$select api.consent_answer('nonsense', true, 'Synthetic Parent', true)$q$, 'CONSENT_LINK_GONE');
select test.expect_error(format($q$select api.consent_answer(%L, true, 'Synthetic Parent', false)$q$, :'c30'), 'CONSENT_GUARDIAN_REQUIRED');
select test.expect_error(format($q$select api.consent_answer(%L, true, ' ', true)$q$, :'c30'), 'CONSENT_NAME_REQUIRED');
select test.expect_error(format($q$select api.consent_answer(%L, null)$q$, :'c30'), 'CONSENT_LINK_GONE');
select test.ok(api.consent_answer(:'c30', true, 'Synthetic Parent', true) ->> 'state' = 'agreed', 'a parent agrees without an account');
select test.expect_error(format($q$select api.consent_answer(%L, true, 'Synthetic Parent', true)$q$, :'c30'), 'CONSENT_LINK_GONE');
reset role;
select test.ok((select answer = 'agreed' and answered_at is not null and parent_name = 'Synthetic Parent' and wording <> '' from public.volunteer_consent_links where volunteer_id = 'VOL-VT30'), 'the answer, its time and the wording are kept');
select test.ok(app.volunteer_can_join('VOL-VT30', :today + 60) and test.notices('VOL-VT30') like '%agreed%', 'every drive opens and the volunteer is told');
-- An older email stops working once the address changes.
update public.volunteer_private set parent_email = 'other@example.org' where volunteer_id = 'VOL-VT31';
select test.ok(api.consent_view(:'c31') ->> 'state' = 'gone', 'a link sent to a replaced address stops working');
update public.volunteer_private set parent_email = 'parent31@example.org' where volunteer_id = 'VOL-VT31';
update public.volunteer_consent_links set expires_at = now() - interval '1 minute' where volunteer_id in ('VOL-VT30', 'VOL-VT31');
select test.expect_error(format($q$select api.consent_answer(%L, true, 'Synthetic Parent', true)$q$, :'c31'), 'CONSENT_LINK_GONE');
-- A parent who agreed can still withdraw, even after the link's date.
set role anon;
select test.ok(api.consent_view(:'c30') ->> 'state' = 'agreed' and api.consent_answer(:'c30', false) ->> 'state' = 'refused', 'a parent withdraws later with the same link');
reset role;
select test.ok((select delete_on = :today + 1 from public.volunteers where volunteer_id = 'VOL-VT30') and not app.volunteer_can_join('VOL-VT30', :today), 'no locks at once and sets the deletion');

-- ---- Phone number and reminders switch ----
set role authenticated;
select test.as_user(31);
select test.expect_error($q$select api.volunteer_set_phone('9876543210')$q$, 'VOLUNTEER_CONSENT_NEEDED');
select test.as_user(20);
select test.expect_error($q$select api.volunteer_set_phone('12')$q$, 'VOLUNTEER_PHONE_INVALID');
select test.ok(api.volunteer_set_phone('98765 43299') #>> '{volunteer,phone}' = '+919876543299', 'an adult changes their phone number');
select test.ok((api.volunteer_set_reminders(false) #>> '{volunteer,notifyDrives}')::boolean = false, 'reminders can be switched off');
select api.volunteer_save_push('https://fcm.googleapis.com/fcm/send/synthetic', repeat('A', 87), repeat('B', 22));
select test.expect_error($q$select api.volunteer_save_push('https://evil.example/x', repeat('A', 87), repeat('B', 22))$q$, 'PUSH_ENDPOINT_INVALID');
select test.as_user(21);
select api.volunteer_remove_push('https://fcm.googleapis.com/fcm/send/synthetic');
select test.as_user(3);
select test.expect_error('select api.volunteer_notices()', 'NOT_A_VOLUNTEER');
reset role;
select test.ok((select count(*) = 1 from public.volunteer_push), 'one volunteer cannot remove another''s phone');

-- ---- Approval and drive notices ----
set role authenticated;
select test.as_user(2);
select api.volunteer_decide(:'adult', 'approve'), api.volunteer_decide(:'second', 'approve');
select test.ok(test.notices(:'adult') = 'You’re in', 'approval is told');
reset role;
select date_trunc('hour', now()) + interval '20 hours' as t \gset
select test.ready_site('12 Secret Lane', 'Aundh', 'PK-VT-POC') as s1 \gset
set role authenticated;
select test.as_user(2);
select api.create_drive('volunteer_management', 'drive', 'Reading drive', '', :'t', :'t'::timestamptz + interval '2 hours', '', 1, 'PK-VT-POC', :'s1') ->> 'driveId' as d1 \gset
select test.as_user(20);
select api.volunteer_join_drive(:'d1');
select test.as_user(21);
select test.ok((api.volunteer_join_drive(:'d1') ->> 'standby')::boolean, 'the second volunteer waits');
reset role;
update public.volunteer_signups set rsvp_at = now() - interval '4 hours' where volunteer_id = :'adult';
select app.volunteer_tick(); select app.volunteer_tick();
select test.ok(extract(hour from now() at time zone 'Asia/Kolkata') not between 8 and 20
  or (select count(*) = 1 from public.volunteer_notices where volunteer_id = :'adult' and kind = 'drive_reminder'), 'one reminder before the drive');
select test.ok(not exists (select 1 from public.volunteer_notices where volunteer_id = :'second' and kind = 'drive_reminder'), 'none on the waitlist');
select test.ok(not exists (select 1 from public.volunteer_notices where body like '%Secret%'), 'notices never carry the address');
set role authenticated;
select test.as_user(20);
select api.volunteer_leave_drive(:'d1');
reset role;
select test.ok(test.notices(:'second') like '%A place opened for you%', 'the next in line is told');
update public.drives set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where drive_id = :'d1';
select test.ok(test.notices(:'second') like '%Your drive has changed%' and test.notices(:'adult') not like '%changed%', 'a changed time is told to those going only');

-- ---- The clock ----
select test.kid(33, 3, 'needed'), test.kid(34, -1, 'needed'), test.kid(35, -8, 'needed'), test.kid(36, -20, 'email_given'), test.kid(37, -8, 'agreed'), test.kid(38, -7, 'needed');
insert into public.volunteer_signups (drive_id, volunteer_id, standby) values (:'d1', 'VOL-VT34', true);
update public.volunteers set delete_on = :today where volunteer_id = 'VOL-VT30';
select app.volunteer_tick() as tick \gset
select test.ok((:'tick'::jsonb ->> 'deleted')::int = 2 and (:'tick'::jsonb ->> 'failed')::int = 0, 'only the refused and the overdue are deleted: ' || :'tick');
select test.ok(not exists (select 1 from public.volunteers where volunteer_id in ('VOL-VT30', 'VOL-VT35')) and not exists (select 1 from public.volunteer_private where volunteer_id in ('VOL-VT30', 'VOL-VT35'))
  and not exists (select 1 from public.volunteer_consent_links where volunteer_id = 'VOL-VT30')
  and not exists (select 1 from auth.users where id in ('97059707-0000-0000-0000-000000000030', '97059707-0000-0000-0000-000000000035')), 'the account, its details and its sign-in are gone');
select test.ok((select count(*) = 5 from public.volunteers where volunteer_id in ('VOL-VT33', 'VOL-VT34', 'VOL-VT36', 'VOL-VT37', 'VOL-VT38')), 'everyone else stays, and nobody is deleted if our email never went out');
select test.ok((select status = 'cancelled' from public.volunteer_signups where volunteer_id = 'VOL-VT34') and test.notices('VOL-VT34') like '%Drives are locked%', 'after day 7 places are given up and they are told');
select app.volunteer_tick();
select test.ok((select count(*) = 1 from public.volunteer_notices where volunteer_id = 'VOL-VT34' and title = 'Drives are locked'), 'the lock is said once');
insert into public.volunteer_consent_links (code_hash, volunteer_id, parent_email, kind, sent_at) values ('\x01', 'VOL-VT36', 'parent36@example.org', 'ask', now() - interval '6 days');
select app.volunteer_tick();
select test.ok(exists (select 1 from public.volunteers where volunteer_id = 'VOL-VT36'), 'a parent gets 7 days from our email');
update public.volunteer_consent_links set sent_at = now() - interval '8 days' where volunteer_id = 'VOL-VT36';
select app.volunteer_tick();
select test.ok(not exists (select 1 from public.volunteers where volunteer_id = 'VOL-VT36'), 'after that the account is deleted');
select test.ok(not app.delete_volunteer_if_due(:'adult') and exists (select 1 from public.volunteers where volunteer_id = :'adult'), 'an adult is never deleted by the clock');
set role authenticated;
select test.as_user(2);
select test.expect_error('select app.volunteer_tick()', 'permission denied');
select test.expect_error($q$select app.delete_volunteer_if_due('VOL-VT33')$q$, 'permission denied');
reset role;

-- ---- Hours and corrections ----
update public.drives set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour', briefed_at = now() - interval '1 day' where drive_id = :'d1';
insert into public.volunteer_attendance (drive_id, volunteer_id, arrived_at, left_at, recorded_by_member_id)
values (:'d1', :'second', now() - interval '150 minutes', now() - interval '1 hour', 'PK-VT-POC');
set role authenticated;
select test.as_user(21);
select test.expect_error(format($q$select api.volunteer_report_hours(%L, 'I was there on time')$q$, :'d1'), 'DRIVE_NOT_FOUND');
select test.as_user(7);
select api.close_drive(:'d1');
select test.ok(test.notices(:'second') like '%weren’t counted%', 'uncounted hours are told');
select test.as_user(20);
select test.expect_error(format($q$select api.volunteer_report_hours(%L, 'I was there on time')$q$, :'d1'), 'DRIVE_NOT_FOUND');
select test.as_user(21);
select test.expect_error(format($q$select api.volunteer_report_hours(%L, ' ')$q$, :'d1'), 'VOLUNTEER_REPORT_REQUIRED');
select api.volunteer_report_hours(:'d1', 'I arrived with the lead at the start');
select test.expect_error(format($q$select api.volunteer_report_hours(%L, 'I was there on time')$q$, :'d1'), 'VOLUNTEER_REPORT_EXISTS');
select test.ok(jsonb_path_exists(api.volunteer_drives(), '$.drives[*].mine.hoursReport ? (@ == "open")'), 'the volunteer sees that it was reported');
select test.expect_error('select api.volunteer_hours_reports()', 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(4);
select test.expect_error('select api.volunteer_hours_reports()', 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(2);
select test.ok((api.volunteer_directory() ->> 'openReports')::int = 1, 'the count of open reports');
select api.volunteer_hours_reports() #>> '{0,reportId}' as r1 \gset
select test.expect_error(format($q$select api.answer_hours_report(%L, 9)$q$, :'r1'), 'VOLUNTEER_HOURS_INVALID');
select test.expect_error(format($q$select api.answer_hours_report(%L, null, '')$q$, :'r1'), 'VOLUNTEER_REPLY_REQUIRED');
select test.as_user(8);
select test.expect_error(format($q$select api.answer_hours_report(%L, 2)$q$, :'r1'), 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(2);
select api.answer_hours_report(:'r1', 2, 'Your drive lead confirmed it.');
select test.expect_error(format($q$select api.answer_hours_report(%L, 1)$q$, :'r1'), 'VOLUNTEER_DECISION_STALE');
select test.as_user(21);
select test.ok((api.volunteer_drives() ->> 'totalHours')::numeric = 2 and test.notices(:'second') like '%Your hours are now 2%', 'corrected hours count and the volunteer is told');
select test.ok((api.my_volunteer() #>> '{volunteer,unread}')::int > 0 and jsonb_array_length(api.volunteer_notices()) > 0, 'their list of notices');
select api.volunteer_notices_read();
select test.ok((api.my_volunteer() #>> '{volunteer,unread}')::int = 0, 'read');

-- ---- The overview ----
select test.expect_error('select api.volunteer_overview()', 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(3);
select test.expect_error('select api.volunteer_overview()', 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(6);
select test.expect_error('select api.volunteer_overview()', 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(5);
select test.ok(api.volunteer_overview() ->> 'access' = 'totals' and api.volunteer_overview()::text !~ 'example.org|98765|Kiran|Synthetic (Adult|Second)', 'Programs and Education heads see totals, no names or contacts');
select test.expect_error('select api.volunteer_directory()', 'VOLUNTEERS_NOT_AUTHORISED');
select test.expect_error('select api.volunteer_hours_reports()', 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(4);
select test.ok((api.volunteer_overview() ->> 'held')::int = 1 and (api.volunteer_overview() ->> 'active')::int = 1 and (api.volunteer_overview() ->> 'hours')::numeric = 2
  and api.volunteer_overview() #>> '{regions,0,region}' = 'Synthetic Site Town' and (api.volunteer_overview() #>> '{regions,0,volunteers}')::int = 1, 'drives, people and hours by city: ' || api.volunteer_overview()::text);
reset role;
