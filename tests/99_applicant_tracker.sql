-- Applicant tracker and interview booking: applying, a parent's consent, booking, scorecards, decisions, emails and deletion.
-- SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('at_div', 'Applicant Division') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('at_div', 'at_a', 'Department A', 'active'), ('at_div', 'at_b', 'Department B', 'active'), ('at_div', 'at_c', 'Department C', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('a7189726-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'at' || n || '@example.org', case when n <> 19 then now() end, '{"provider":"google"}' from generate_series(1, 20) n;
-- 1 HR Lead, 2 Council, 3 Department HR for A, 4 and 5 interviewers, 6 a plain member, 7 Managing Trustee, 8 Integrated Operations. 11 to 20 are outsiders.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-AT-' || n, ('a7189726-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'at' || n || '@example.org',
       case when n in (1, 2, 3, 7, 8) then 'appointed_role' else 'regular_member' end, 'active', case when n in (4, 5, 6) then 'tier_1' end, 'at_a' from generate_series(1, 8) n;
insert into public.member_departments (member_id, department_id) select member_id, 'at_a' from public.members where member_id like 'PK-AT-%';
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-AT-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-AT-1', 'hr_admin', null), ('PK-AT-2', 'executive_council', null), ('PK-AT-3', 'department_hr', 'at_a'),
  ('PK-AT-7', 'managing_trustee', null), ('PK-AT-8', 'integrated_operations', null);

create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"a7189726-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
create function test.nobody() returns void language sql as $$ select set_config('request.jwt.claims', '', false) $$;
grant execute on function test.as_user(int), test.nobody() to authenticated, anon;
create function test.today() returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
grant execute on function test.today() to authenticated, anon;

-- ---- Nothing is readable directly, and nothing is open yet ----
set role authenticated;
select test.as_user(1);
select test.expect_error(format('select * from public.%I', t), 'permission denied') from unnest(array['recruitment_rounds', 'recruitment_interviewers', 'applications', 'application_consent_links', 'interview_slots', 'application_scores', 'application_emails']) t;
select test.expect_error('select app.application_emails_due(5)', 'permission denied');
select test.expect_error('select app.delete_application(''x'', ''y'')', 'permission denied');
select test.as_user(11);
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Applicant'', ''Pune'', ''18_24'', repeat(''I want to help. '', 4), null, null, true)', 'APPLY_CLOSED');
set role anon;
select test.nobody();
select test.ok(api.recruitment_open() is null, 'nobody sees a round before HR opens one');
select test.expect_error('select api.my_application()', 'permission denied');
select test.expect_error('select api.recruitment()', 'permission denied');

-- ---- Rounds ----
set role authenticated;
select test.as_user(3);
select test.expect_error('select api.recruitment_save_round(null, ''Spring'', array[''at_a''], test.today(), test.today() + 20)', 'RECRUITMENT_NOT_AUTHORISED');
select test.as_user(6);
select test.expect_error('select api.recruitment()', 'RECRUITMENT_NOT_AUTHORISED');
select test.as_user(7);
select test.ok((api.recruitment() ->> 'canManageRounds')::boolean and api.recruitment() -> 'departments' @> '["at_a", "at_b", "at_c"]', 'the Managing Trustee works with applicants of every department');
select test.ok(api.recruitment_save_round(null, 'Trustee round', array['at_c'], test.today() + 200, test.today() + 210) ? 'roundId', 'and can plan a round');
reset role;
delete from public.recruitment_rounds where name = 'Trustee round';
set role authenticated;
select test.as_user(8);
select test.expect_error('select api.recruitment()', 'RECRUITMENT_NOT_AUTHORISED');
select test.as_user(1);
select test.expect_error('select api.recruitment_save_round(null, ''Spring'', array[''at_zz''], test.today(), test.today() + 20)', 'ROUND_DEPARTMENTS_REQUIRED');
select test.expect_error('select api.recruitment_save_round(null, ''Spring'', array[''at_a''], test.today(), test.today() - 1)', 'ROUND_DATES_INVALID');
select api.recruitment_save_round(null, 'Spring round', array['at_a', 'at_b'], test.today(), test.today() + 20) ->> 'roundId' as r \gset
select test.expect_error('select api.recruitment_save_round(null, ''Second'', array[''at_a''], test.today() + 5, test.today() + 30)', 'ROUND_OVERLAPS');
set role anon;
select test.nobody();
select test.ok(jsonb_array_length(api.recruitment_open() -> 'departments') = 2 and api.recruitment_open()::text not like '%RND-%', 'the public sees the name, dates and departments');

-- ---- Applying ----
set role authenticated;
select test.nobody();
select test.expect_error('select api.my_application()', 'NOT_SIGNED_IN');
select test.as_user(19);
select test.expect_error('select api.my_application()', 'GOOGLE_VERIFIED_EMAIL_REQUIRED');
select test.as_user(6);
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Six'', ''Pune'', ''18_24'', repeat(''I want to help. '', 4), null, null, true)', 'APPLY_IS_MEMBER');
select test.as_user(11);
select test.expect_error('select api.apply_to_join(''at_c'', ''Synthetic Eleven'', ''Pune'', ''18_24'', repeat(''I want to help. '', 4), null, null, true)', 'APPLY_DEPARTMENT_REQUIRED');
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Eleven'', ''Pune'', ''18_24'', ''short'', null, null, true)', 'APPLY_WHY_REQUIRED');
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Eleven'', ''Pune'', ''18_24'', repeat(''I want to help. '', 4), ''javascript:alert(1)'', null, true)', 'APPLY_LINK_INVALID');
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Eleven'', ''Pune'', ''18_24'', repeat(''I want to help. '', 4), null, null, false)', 'APPLY_AGREE_REQUIRED');
select test.ok(api.apply_to_join('at_a', 'Synthetic Eleven', 'Pune', '18_24', repeat('I want to help. ', 4), 'https://example.org/work', null, true) #>> '{application,stage}' = 'new', 'an adult applies');
select test.expect_error('select api.apply_to_join(''at_b'', ''Synthetic Eleven'', ''Pune'', ''18_24'', repeat(''I want to help. '', 4), null, null, true)', 'APPLY_ALREADY');
select test.as_user(12);
select api.apply_to_join('at_b', 'Synthetic Twelve', 'Delhi', '25_34', repeat('I want to help. ', 4), null, null, true);
select test.as_user(7);
select test.ok(api.recruitment_application(a ->> 'applicationId') ->> 'access' = 'manage', 'the Managing Trustee opens an application')
  from jsonb_array_elements(api.recruitment() -> 'rounds') r, jsonb_array_elements(r -> 'applications') a where a ->> 'name' = 'Synthetic Twelve';
select test.as_user(13);
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Thirteen'', ''Pune'', ''under_18'', repeat(''I want to help. '', 4), null, null, true)', 'VOLUNTEER_PARENT_EMAIL_INVALID');
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Thirteen'', ''Pune'', ''under_18'', repeat(''I want to help. '', 4), null, ''AT13@example.org'', true)', 'VOLUNTEER_PARENT_EMAIL_OWN');
select test.ok(api.apply_to_join('at_a', 'Young Thirteen', 'Pune', 'under_18', repeat('I want to help. ', 4), null, 'wrong@example.org', true) #>> '{application,consent}' = 'waiting', 'someone under 18 applies and waits for a parent');
select test.ok(api.application_set_parent_email('parent@example.org') #>> '{application,parentEmail}' = 'parent@example.org', 'they correct the parent’s address');

-- ---- Who sees what ----
reset role;
select application_id as a11 from public.applications where email_lower = 'at11@example.org' \gset
select application_id as a12 from public.applications where email_lower = 'at12@example.org' \gset
select application_id as a13 from public.applications where email_lower = 'at13@example.org' \gset
set role authenticated;
select test.as_user(1);
select test.ok(jsonb_array_length(api.recruitment() #> '{rounds,0,applications}') = 2 and api.recruitment() #>> '{rounds,0,waitingForParent}' = '1', 'the HR Lead sees both, and only a count of who waits for a parent');
select test.ok(api.recruitment()::text not like '%Young%' and api.recruitment()::text not like '%at11@example.org%', 'no waiting name and no address in the list');
select test.expect_error(format('select api.recruitment_application(%L)', :'a13'), 'APPLICATION_NOT_FOUND');
select test.expect_error(format('select api.recruitment_decide(%L, ''shortlist'')', :'a13'), 'APPLICATION_NOT_FOUND');
select test.ok(api.recruitment_application(:'a11') ->> 'email' = 'at11@example.org', 'the HR Lead opens one');
select test.as_user(2);
select test.ok(jsonb_array_length(api.recruitment() #> '{rounds,0,applications}') = 2, 'the Council sees all');
select test.as_user(3);
select test.ok(jsonb_array_length(api.recruitment() #> '{rounds,0,applications}') = 1, 'Department HR sees their department’s');
select test.expect_error(format('select api.recruitment_application(%L)', :'a12'), 'APPLICATION_NOT_FOUND');
select test.expect_error(format('select api.recruitment_decide(%L, ''shortlist'')', :'a12'), 'APPLICATION_NOT_FOUND');
select test.expect_error(format('select api.recruitment_set_interviewer(%L, ''at_b'', ''PK-AT-5'', true)', :'r'), 'RECRUITMENT_NOT_AUTHORISED');
select test.as_user(6);
select test.expect_error(format('select api.recruitment_application(%L)', :'a11'), 'APPLICATION_NOT_FOUND');
reset role;
select test.ok((select count(*) from public.audit_log where event_type = 'hr.application_opened' and target_id = :'a11') = 1, 'opening one is recorded');
select test.ok(not exists (select 1 from public.audit_log where target_id in (:'a11', :'a13') and (details::text || coalesce(reason, '')) ~ 'Synthetic|Young|example'), 'the audit log holds no applicant names or addresses');

-- ---- A parent ----
select test.ok((select string_agg(email, ',') from app.application_emails_due(20) where kind = 'parent') = 'parent@example.org', 'only the corrected address is asked');
select email_id as pe from app.application_emails_due(20) where kind = 'parent' \gset
select app.application_consent_start(:'pe') as code \gset
select app.application_email_done(:'pe', true);
select test.ok(not exists (select 1 from public.application_consent_links where encode(code_hash, 'hex') = :'code'), 'the code itself is not stored');
set role anon;
select test.nobody();
select test.ok(api.application_consent_view('nonsense') ->> 'state' = 'gone', 'a made-up code opens nothing');
select test.ok(api.application_consent_view(:'code') ->> 'name' = 'Young' and api.application_consent_view(:'code')::text not like '%Thirteen%', 'a parent sees the first name only');
select test.expect_error(format('select api.application_consent_answer(%L, true, ''A Parent'', false)', :'code'), 'CONSENT_GUARDIAN_REQUIRED');
select test.ok(api.application_consent_answer(:'code', true, 'A Parent', true) ->> 'state' = 'agreed', 'a parent agrees');
set role authenticated;
select test.as_user(3);
select test.ok(jsonb_array_length(api.recruitment() #> '{rounds,0,applications}') = 2, 'then HR sees the application');

-- ---- Interviewers and times ----
select test.as_user(4);
select test.expect_error(format('select api.recruitment_add_times(%L, ''at_a'', array[now() + interval ''2 days''], 30, ''https://meet.google.com/abc'')', :'r'), 'INTERVIEWER_ONLY');
select test.as_user(3);
select api.recruitment_set_interviewer(:'r', 'at_a', 'PK-AT-4', true);
select api.recruitment_decide(:'a11', 'shortlist');
select api.recruitment_decide(:'a13', 'shortlist');
select test.expect_error(format('select api.recruitment_decide(%L, ''accept'')', :'a11'), 'APPLICATION_MOVED_ON');
reset role;
select test.ok(not exists (select 1 from app.application_emails_due(20) where kind = 'choose_time'), 'nobody is told to choose while there is no time to choose');
set role authenticated;
select test.as_user(4);
select test.expect_error(format('select api.recruitment_add_times(%L, ''at_a'', array[now() + interval ''1 hour''], 30, ''https://meet.google.com/abc'')', :'r'), 'INTERVIEW_TIMES_INVALID');
select test.expect_error(format('select api.recruitment_add_times(%L, ''at_a'', array[now() + interval ''2 days''], 30, '''')', :'r'), 'INTERVIEW_LINK_REQUIRED');
select test.expect_error(format('select api.recruitment_add_times(%L, ''at_a'', array[now() + interval ''2 days'', now() + interval ''2 days 10 minutes''], 30, ''https://meet.google.com/abc'')', :'r'), 'INTERVIEW_TIMES_OVERLAP');
select api.recruitment_add_times(:'r', 'at_a', array[now() + interval '2 days', now() + interval '3 days'], 30, 'https://meet.google.com/abc');
select test.ok(jsonb_array_length(api.recruitment() #> '{rounds,0,applications}') = 0 and jsonb_array_length(api.recruitment() #> '{rounds,0,slots}') = 2, 'an interviewer sees their times and no applicants yet');
select test.expect_error(format('select api.recruitment_application(%L)', :'a11'), 'APPLICATION_NOT_FOUND');
reset role;
select test.ok((select count(*) from app.application_emails_due(20) where kind = 'choose_time') = 2, 'now both are asked to choose');
select slot_id as s1 from public.interview_slots order by starts_at limit 1 \gset
select slot_id as s2 from public.interview_slots order by starts_at desc limit 1 \gset

-- ---- Booking ----
set role authenticated;
select test.as_user(12);
select test.expect_error(format('select api.application_book(%L)', :'s1'), 'APPLICATION_NOT_OPEN');
select test.as_user(11);
select test.ok(jsonb_array_length(api.my_application() #> '{application,times}') = 2 and (api.my_application() #> '{application,times}')::text !~ 'PK-AT|Synthetic|meet', 'times only: not whose, and no link');
select test.ok(api.application_book(:'s1') #>> '{application,interview,link}' = 'https://meet.google.com/abc', 'booking shows the meeting link');
select test.as_user(13);
select test.expect_error(format('select api.application_book(%L)', :'s1'), 'INTERVIEW_TIME_GONE');
select test.as_user(11);
select test.ok(api.application_book(:'s2') #>> '{application,interview,slotId}' = :'s2', 'they move to another time');
select test.as_user(13);
select test.ok(api.application_book(:'s1') #>> '{application,stage}' = 'interview', 'and the first is free for someone else');
select test.as_user(4);
select test.ok(api.recruitment_application(:'a11') ->> 'why' is not null and not (api.recruitment_application(:'a11') ? 'email'), 'the interviewer reads the application without the address');
select test.expect_error(format('select api.recruitment_decide(%L, ''reject'', repeat(''Thank you. '', 5))', :'a11'), 'APPLICATION_NOT_FOUND');
select api.recruitment_remove_time(:'s1');
reset role;
select test.ok(exists (select 1 from public.application_emails where application_id = :'a13' and kind = 'choose_again') and app.application_stage((select a from public.applications a where application_id = :'a13')) = 'shortlisted', 'a cancelled time asks them to choose again');

-- ---- Scorecards ----
update public.interview_slots set starts_at = now() - interval '6 days', ends_at = now() - interval '6 days' + interval '30 minutes' where slot_id = :'s2';
set role authenticated;
select test.as_user(4);
select test.expect_error(format('select api.recruitment_score(%L, 4, 4, 9, 4, ''yes'')', :'a11'), 'SCORECARD_INCOMPLETE');
select api.recruitment_score(:'a11', 4, 4, 5, 4, 'yes', 'Warm and clear.');
select test.as_user(3);
select test.ok(api.recruitment_application(:'a11') ->> 'othersHidden' = 'true' and jsonb_array_length(api.recruitment_application(:'a11') -> 'scores') = 0, 'the first scorecard is hidden until you fill in yours');
select test.ok(api.my_needs() @> '[{"key": "recruitment", "count": 1}]', 'a late decision is in Needs you');
select test.expect_error(format('select api.recruitment_decide(%L, ''accept'')', :'a11'), 'TWO_SCORECARDS_REQUIRED');
select api.recruitment_score(:'a11', 3, 4, 4, 4, 'maybe');
select test.ok(jsonb_array_length(api.recruitment_application(:'a11') -> 'scores') = 2, 'then both show');
select test.as_user(4);
select test.ok(jsonb_array_length(api.recruitment_application(:'a11') -> 'scores') = 1, 'an interviewer only ever sees their own');
select test.as_user(1);
select test.ok(jsonb_array_length(api.recruitment_application(:'a11') -> 'scores') = 2, 'the HR Lead sees both once two are in');

-- ---- Decisions ----
select test.expect_error(format('select api.recruitment_decide(%L, ''reject'', ''No.'')', :'a12'), 'REJECTION_MESSAGE_REQUIRED');
select api.recruitment_decide(:'a12', 'reject', E'Thank you for applying.\nWe cannot offer you a place this time.');
select test.expect_error(format('select api.recruitment_decide(%L, ''shortlist'')', :'a12'), 'APPLICATION_MOVED_ON');
select test.as_user(12);
select test.ok(api.my_application() #>> '{application,stage}' = 'rejected', 'the applicant sees the answer');
select test.as_user(3);
select api.recruitment_decide(:'a11', 'accept');
select test.ok(not (api.my_needs() @> '[{"key": "recruitment"}]'), 'a decision clears Needs you');
select test.expect_error(format('select api.recruitment_score(%L, 1, 1, 1, 1, ''no'')', :'a11'), 'APPLICATION_MOVED_ON');
reset role;
select test.ok((select body like E'%\n%' and email = 'at12@example.org' from app.application_emails_due(20) where kind = 'rejected'), 'the rejection keeps its line break and goes to the applicant');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-AT-1' and event_type = 'hr.application_accepted'), 'the HR Lead is told to invite');

-- ---- Emails: failures, the daily limit ----
select email_id as re from public.application_emails where kind = 'rejected' \gset
select app.application_email_done(:'re', false, '421');
select test.ok(not exists (select 1 from app.application_emails_due(20) e where e.email_id = :'re'), 'a failed email waits before another try');
select application_id as fill from public.applications where email_lower = 'at12@example.org' \gset
insert into public.application_emails (application_id, kind, sent_at) select :'fill', 'received', now() from generate_series(1, 300);
select test.ok((select count(*) from app.application_emails_due(20)) = 0, 'nothing more goes out after 300 in a day');
delete from public.application_emails where application_id = :'fill' and sent_at is not null;

-- ---- Withdrawing, and a parent changing their mind ----
set role authenticated;
select test.as_user(14);
select api.apply_to_join('at_a', 'Synthetic Fourteen', 'Pune', '35_plus', repeat('I want to help. ', 4), null, null, true);
select api.application_withdraw();
reset role;
select test.ok(not exists (select 1 from public.applications where email_lower = 'at14@example.org') and not exists (select 1 from auth.users where email = 'at14@example.org'), 'withdrawing deletes the application and the sign-in');
set role anon;
select test.nobody();
select test.ok(api.application_consent_answer(:'code', false) ->> 'state' = 'refused', 'a parent changes their mind');
select test.ok(api.application_consent_view(:'code') ->> 'state' = 'gone', 'and the link stops working');
reset role;
select test.ok(not exists (select 1 from public.applications where application_id = :'a13'), 'the application is gone');

-- ---- The clock ----
set role authenticated;
select test.as_user(15);
select api.apply_to_join('at_a', 'Young Fifteen', 'Pune', 'under_18', repeat('I want to help. ', 4), null, 'parent15@example.org', true);
reset role;
select application_id as a15 from public.applications where email_lower = 'at15@example.org' \gset
update public.application_emails set sent_at = now() - interval '4 days' where application_id = :'a15';
select app.recruitment_tick(); select app.recruitment_tick();
select test.ok((select count(*) from public.application_emails where application_id = :'a15' and kind = 'parent_reminder') = 1, 'one reminder to a parent, never two');
update public.applications set created_at = now() - interval '31 days' where application_id = :'a15';
select app.recruitment_tick();
select test.ok(not exists (select 1 from public.applications where application_id = :'a15'), 'no answer in 30 days deletes it');
-- 11 was accepted and joined; 12 was not taken; 16 was accepted and never signed in. 12 is also a volunteer.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values ('PK-AT-11', 'a7189726-0000-0000-0000-000000000011', 'Synthetic Eleven', 'at11@example.org', 'regular_member', 'active', 'tier_1', 'at_a');
insert into public.applications (round_id, department_id, display_name, email_lower, city, age_band, why, consent_status, status, outcome) values (:'r', 'at_a', 'Synthetic Sixteen', 'at16@example.org', 'Pune', '18_24', repeat('I want to help. ', 4), 'not_needed', 'closed', 'accepted');
insert into public.volunteers (auth_user_id, display_name, city, area, heard_from, is_minor, consent_status, guidelines_version) values ('a7189726-0000-0000-0000-000000000012', 'Synthetic Twelve', 'Delhi', 'North', 'friend', false, 'not_needed', '2026-12');
update public.recruitment_rounds set opens_on = (test.today() - interval '8 months')::date, closes_on = (test.today() - interval '6 months')::date + 1 where round_id = :'r';
select app.recruitment_tick();
select test.ok((select count(*) from public.applications) = 3, 'nobody is deleted a day early');
update public.recruitment_rounds set closes_on = (test.today() - interval '6 months')::date where round_id = :'r';
select app.recruitment_tick();
select test.ok((select string_agg(email_lower, ',') from public.applications) = 'at11@example.org', '6 months after the round closed, only the person who joined is left');
select test.ok(exists (select 1 from auth.users where email = 'at12@example.org') and not exists (select 1 from auth.users where email = 'at16@example.org'), 'a volunteer keeps their sign-in; the others’ goes');
set role authenticated;
select test.as_user(1);
select test.expect_error(format('select api.recruitment_save_round(%L, ''Again'', array[''at_a''], test.today(), test.today() + 9)', :'r'), 'ROUND_CLOSED');
select api.recruitment_save_round(null, 'Summer round', array['at_a'], test.today(), test.today() + 9) ->> 'roundId' as r2 \gset
select api.recruitment_close_round(:'r2');
select test.as_user(17);
select test.expect_error('select api.apply_to_join(''at_a'', ''Synthetic Seventeen'', ''Pune'', ''18_24'', repeat(''I want to help. '', 4), null, null, true)', 'APPLY_CLOSED');
reset role;
