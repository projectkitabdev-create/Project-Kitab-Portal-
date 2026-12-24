-- Kipo, step 1: approved answers, two people, contacts, sent questions and who may do what. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('integrated_operations', 'Integrated Operations'), ('programs_education', 'Programs and Education') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('integrated_operations', 'volunteer_management', 'Volunteer Management', 'active'), ('programs_education', 'kp_pe', 'Curriculum', 'active'), ('integrated_operations', 'kp_x', 'Department X', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97089708-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'kp' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 30) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-KP-' || r, ('97089708-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'kp' || n || '@example.org',
       case when r = 'PLAIN' then 'regular_member' else 'appointed_role' end, 'active', case when r = 'PLAIN' then 'tier_1' end, d
from (values (1, 'HR', 'kp_x'), (2, 'HEAD', 'volunteer_management'), (3, 'PLAIN', 'volunteer_management'), (4, 'COUNCIL', 'kp_x'), (5, 'PEHEAD', 'kp_pe'), (6, 'IO', 'kp_x')) v(n, r, d);
insert into public.member_departments (member_id, department_id) select member_id, primary_department_id from public.members where member_id like 'PK-KP-%';
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-KP-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-KP-HR', 'hr_admin', null), ('PK-KP-HEAD', 'department_manager', 'volunteer_management'),
  ('PK-KP-COUNCIL', 'executive_council', null), ('PK-KP-PEHEAD', 'department_manager', 'kp_pe'), ('PK-KP-IO', 'integrated_operations', null);
create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97089708-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.as_user(int) to authenticated, anon;
insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, consent_due_on, guidelines_version)
select 'VOL-KP' || n, ('97089708-0000-0000-0000-0000000000' || n)::uuid, 'Synthetic Volunteer ' || n, c, 'Aundh', 'friend', s <> 'not_needed', st, s, case when s <> 'not_needed' then current_date - 2 end, '2026-12'
from (values (20, 'pune ', 'approved', 'not_needed'), (21, 'Delhi', 'waiting', 'not_needed'), (22, 'Pune', 'paused', 'not_needed'), (23, 'Pune', 'approved', 'needed')) v(n, c, st, s);
insert into public.volunteer_private (volunteer_id, email_lower) select volunteer_id, lower(volunteer_id) || '@example.org' from public.volunteers where volunteer_id like 'VOL-KP%';

-- ---- The first drafts are seen by nobody and cannot be approved unread ----
select test.ok(count(*) >= 20 and bool_and(status = 'draft' and written_by_member_id is null and answer_hi is not null), 'the first answers arrive as unchecked drafts, in English and Hindi') from public.kipo_entries;
select test.ok((select count(*) from public.kipo_entries where starter) between 4 and 6, 'a handful of ready questions');
select entry_id as seed from public.kipo_entries where question = 'How long is a drive?' \gset
select set_config('test.seed', :'seed', false);
set role authenticated;
select test.as_user(20);
select test.ok(api.kipo() -> 'entries' = '[]'::jsonb, 'a volunteer sees no draft');
select test.ok((select string_agg(c ->> 'phone', ',' order by c ->> 'phone') = '1098,112' from jsonb_array_elements(api.kipo() -> 'contacts') c), 'emergency numbers are there from the first day');
select test.as_user(2);
select test.expect_error(format('select api.kipo_decide_entry(%L, ''approve'')', :'seed'), 'KIPO_NOT_CHECKED');

-- ---- Two people ----
select api.kipo_save_entry(null, 'What is a synthetic question?', E'kya hai\nक्या है', 'A synthetic answer.', '', 'Synthetic source', '', true, current_date + 90) ->> 'id' as e1 \gset
select test.expect_error(format('select api.kipo_decide_entry(%L, ''approve'')', :'e1'), 'KIPO_OWN_ANSWER');
select test.as_user(1);
select test.ok((api.kipo_decide_entry(:'e1', 'approve') ->> 'ok')::boolean, 'a different person approves');
select test.expect_error(format('select api.kipo_decide_entry(%L, ''approve'')', :'e1'), 'KIPO_ENTRY_NOT_FOUND');
reset role;
select test.expect_error(format('update public.kipo_entries set approved_by_member_id = written_by_member_id where entry_id = %L', :'e1'), 'kipo_two_people');
set role authenticated;
select test.as_user(20);
select test.ok(api.kipo() #>> '{entries,0,answer}' = 'A synthetic answer.' and jsonb_array_length(api.kipo() -> 'entries') = 1, 'an approved answer reaches volunteers');
select test.ok(not (api.kipo())::text ~ 'PK-KP|Synthetic H', 'a volunteer never learns who wrote it');

-- ---- Changing an approved answer keeps the old one until approval ----
select test.as_user(5);
select api.kipo_save_entry(:'e1', 'What is a synthetic question?', '', 'A better answer.', null, 'Synthetic source', 'https://example.org/x', true, current_date + 90) ->> 'id' as d1 \gset
select test.ok(:'d1' <> :'e1', 'a change to an approved answer is a new draft');
select test.ok(api.kipo_save_entry(:'e1', 'What is a synthetic question?', '', 'An even better answer.', null, 'Synthetic source', null, true, current_date + 90) ->> 'id' = :'d1', 'and only one such draft at a time');
select test.expect_error(format('select api.kipo_decide_entry(%L, ''approve'')', :'d1'), 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(20);
select test.ok(api.kipo() #>> '{entries,0,answer}' = 'A synthetic answer.', 'volunteers keep the old answer meanwhile');
select test.ok((api.kipo_vote(:'e1', true) ->> 'ok')::boolean and (api.kipo_vote(:'e1', false) ->> 'ok')::boolean, 'thumbs up and down');
select test.expect_error(format('select api.kipo_vote(%L, true)', current_setting('test.seed')), 'KIPO_ENTRY_NOT_FOUND');
select test.as_user(2);
select test.ok(api.kipo_decide_entry(:'d1', 'approve') ->> 'id' = :'e1', 'the change goes into the same answer');
select test.as_user(20);
select test.ok(api.kipo() #>> '{entries,0,answer}' = 'An even better answer.' and jsonb_array_length(api.kipo() -> 'entries') = 1, 'volunteers see the change');
reset role;
select test.ok((select helpful = 1 and unhelpful = 1 from public.kipo_entries where entry_id = :'e1') and not exists (select 1 from public.kipo_entries where entry_id = :'d1'), 'votes are kept as counts and the draft is gone');

-- ---- Review dates ----
update public.kipo_entries set review_on = current_date - 40 where entry_id = :'e1';
set role authenticated;
select test.ok(api.kipo() -> 'entries' = '[]'::jsonb, 'an answer 30 days past its review date is not used');
select test.as_user(2);
select test.ok((select e ->> 'state' = 'stopped' from jsonb_array_elements(api.kipo_desk() -> 'entries') e where e ->> 'id' = :'e1'), 'and the team sees that it stopped');
reset role;
update public.kipo_entries set review_on = (now() at time zone 'Asia/Kolkata')::date - 1 where entry_id = :'e1';
select app.kipo_tick();
select test.ok((select array_agg(recipient_member_id order by recipient_member_id) = '{PK-KP-HEAD,PK-KP-HR}' from public.notifications where event_type = 'volunteers.kipo_review'), 'its owners are told when the date passes');
set role authenticated;
select test.expect_error($q$select api.kipo_save_entry(null, 'Synthetic?', '', 'Synthetic', null, 'Source', null, false, current_date - 1)$q$, 'KIPO_REVIEW_DATE');
select test.expect_error($q$select api.kipo_save_entry(null, 'Synthetic?', '', 'Synthetic', null, 'Source', 'javascript:alert(1)', false, current_date + 9)$q$, 'KIPO_LINK_INVALID');
select test.expect_error($q$select api.kipo_save_entry(null, 'Synthetic?', '', '', null, 'Source', null, false, current_date + 9)$q$, 'KIPO_ENTRY_INCOMPLETE');

-- ---- Questions sent to the team ----
select test.as_user(20);
select test.ok((api.kipo_send_question(E'Call me on +91 98765 43210 or  ९८७६५ ४३२१० or a.b@example.org\nabout 20 books?') ->> 'ok')::boolean, 'a question is sent');
select test.expect_error($q$select api.kipo_send_question('  hi ')$q$, 'KIPO_QUESTION_REQUIRED');
reset role;
select test.ok((select question = 'Call me on [number removed] or [number removed] or [email removed] about 20 books?' from public.kipo_questions), 'numbers and emails are removed, small numbers stay');
select test.ok((select count(*) = 0 from information_schema.columns where table_name = 'kipo_questions' and (column_name ~ 'volunteer|user' or data_type like 'timestamp%')), 'a sent question has no account and no time');
select test.ok((select count(*) from public.notifications where event_type = 'volunteers.kipo_question' and body !~ '9876') = 2, 'the team hears, without the question');
set role authenticated;
do $$ begin for i in 1..9 loop perform api.kipo_send_question('Synthetic question number ' || i); end loop; end $$;
select test.expect_error($q$select api.kipo_send_question('One question too many')$q$, 'KIPO_DAILY_LIMIT');
reset role;
update public.kipo_questions set asked_on = asked_on - 31 where question like '%number 1';
update public.kipo_daily_use set used_on = used_on - 1;
select app.kipo_tick();
select test.ok((select count(*) from public.kipo_questions) = 9 and not exists (select 1 from public.kipo_daily_use), 'questions go after 30 days, and the daily count the next day');

-- ---- Contacts ----
set role authenticated;
select test.as_user(2);
select api.kipo_save_contact(null, 'Pune', 'Synthetic Backup', 'Second', '98765 43212', true) ->> 'id' as c2 \gset
select api.kipo_save_contact(null, 'Pune', 'Synthetic First', 'Call first', '+91 98765-43211', false) ->> 'id' as c1 \gset
select test.expect_error($q$select api.kipo_save_contact(null, 'Pune', 'Synthetic', '', 'call me', false)$q$, 'KIPO_PHONE_INVALID');
select test.as_user(20);
select test.ok((select string_agg(c ->> 'name', '|' order by o) from jsonb_array_elements(api.kipo() -> 'contacts') with ordinality x(c, o)) = 'Synthetic First|Synthetic Backup|Childline|Emergency services', 'their city’s contact first, then the backup, then the public numbers');
reset role;
update public.volunteers set city = 'Delhi' where volunteer_id = 'VOL-KP20';
set role authenticated;
select test.ok(jsonb_array_length(api.kipo() -> 'contacts') = 2 and not (api.kipo())::text ~ '98765', 'another city’s contacts are not shown');
select test.as_user(2);
select test.ok((api.kipo_remove_contact(c ->> 'id') ->> 'ok')::boolean, 'a contact can be removed') from jsonb_array_elements(api.kipo_desk() -> 'contacts') c where c ->> 'phone' = '1098';
select test.expect_error(format('select api.kipo_remove_contact(%L)', c ->> 'id'), 'KIPO_LAST_CONTACT') from jsonb_array_elements(api.kipo_desk() -> 'contacts') c where c ->> 'phone' = '112';

-- ---- Who may do what ----
select test.as_user(23);
select test.ok(jsonb_array_length(api.kipo() -> 'contacts') >= 1, 'an under-18 without consent still gets answers and contacts');
select test.as_user(21);
select test.expect_error('select api.kipo()', 'VOLUNTEER_NOT_APPROVED');
select test.expect_error($q$select api.kipo_send_question('Synthetic question')$q$, 'VOLUNTEER_NOT_APPROVED');
select test.as_user(22);
select test.expect_error('select api.kipo()', 'VOLUNTEER_NOT_APPROVED');
select test.expect_error('select api.kipo_desk()', 'NOT_AN_ACTIVE_MEMBER');
select test.as_user(3);
select test.expect_error('select api.kipo()', 'NOT_A_VOLUNTEER');
select test.expect_error('select api.kipo_desk()', 'VOLUNTEERS_NOT_AUTHORISED');
select test.expect_error($q$select api.kipo_save_entry(null, 'Synthetic?', '', 'Synthetic', null, 'Source', null, false, current_date + 9)$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(5);
select test.ok(api.kipo_desk() ->> 'access' = 'totals' and api.kipo_desk() -> 'questions' = 'null'::jsonb and api.kipo_desk() -> 'contacts' = 'null'::jsonb, 'Programs and Education heads write drafts, and see no questions or contacts');
select test.expect_error($q$select api.kipo_save_contact(null, null, 'Synthetic', '', '112', false)$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.as_user(6);
select test.ok(api.kipo_desk() ->> 'access' = 'read', 'Integrated Operations can look');
select test.expect_error($q$select api.kipo_save_entry(null, 'Synthetic?', '', 'Synthetic', null, 'Source', null, false, current_date + 9)$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.expect_error(format('select api.kipo_decide_entry(%L, ''retire'')', :'e1'), 'VOLUNTEERS_NOT_AUTHORISED');
select test.expect_error($q$select api.kipo_close_question('x')$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.expect_error($q$select api.kipo_remove_contact('x')$q$, 'VOLUNTEERS_NOT_AUTHORISED');
select test.expect_error('select * from public.kipo_entries', 'permission denied');
select test.expect_error('select * from public.kipo_questions', 'permission denied');
select test.expect_error('select * from public.kipo_contacts', 'permission denied');
select test.expect_error('select app.kipo_tick()', 'permission denied');
select test.as_user(2);
select test.ok((api.kipo_decide_entry(:'e1', 'retire') ->> 'ok')::boolean and (api.kipo_decide_entry(:'seed', 'discard') ->> 'ok')::boolean, 'an answer can be retired and a draft thrown away');
select set_config('request.jwt.claims', '', false);
set role anon;
select test.expect_error('select api.kipo()', 'permission denied');
select test.expect_error('select api.kipo_desk()', 'permission denied');
reset role;
select test.ok(not exists (select 1 from public.audit_log where event_type like 'kipo.%' and details::text || coalesce(reason, '') ~* '98765|synthetic'), 'the audit log holds no names or numbers');
