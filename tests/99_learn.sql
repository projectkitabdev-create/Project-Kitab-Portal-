-- Learn: modules and instructions, two people, versions, a module on a drive, reading and feedback. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programs_education', 'Programs and Education'), ('lr_other', 'Other Division') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('programs_education', 'curriculum_development', 'Curriculum Development', 'active'), ('lr_other', 'lr_x', 'Department X', 'active') on conflict do nothing;
update public.departments set division_id = 'programs_education' where department_id in ('volunteer_management', 'curriculum_development');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97189718-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'lr' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 30) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-LR-' || r, ('97189718-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'lr' || n || '@example.org',
       case when r in ('WRITER', 'WRITER2', 'VMPLAIN', 'POC', 'PLAIN') then 'regular_member' else 'appointed_role' end, 'active', case when r in ('WRITER', 'WRITER2', 'VMPLAIN', 'POC', 'PLAIN') then 'tier_1' end, d
from (values (1, 'WRITER', 'curriculum_development'), (2, 'WRITER2', 'curriculum_development'), (3, 'CDHEAD', 'curriculum_development'), (4, 'DIRECTOR', 'curriculum_development'),
             (5, 'VMHEAD', 'volunteer_management'), (6, 'VMPLAIN', 'volunteer_management'), (7, 'HR', 'lr_x'), (8, 'IO', 'lr_x'), (9, 'POC', 'volunteer_management'), (10, 'PLAIN', 'lr_x'), (11, 'OTHERDIR', 'lr_x')) v(n, r, d);
insert into public.member_departments (member_id, department_id) select member_id, primary_department_id from public.members where member_id like 'PK-LR-%';
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-LR-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-LR-CDHEAD', 'department_manager', 'curriculum_development'), ('PK-LR-DIRECTOR', 'division_director', 'curriculum_development'),
  ('PK-LR-VMHEAD', 'department_manager', 'volunteer_management'), ('PK-LR-HR', 'hr_admin', null), ('PK-LR-IO', 'integrated_operations', null), ('PK-LR-OTHERDIR', 'division_director', 'lr_x');
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id) values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-LR-VMHEAD');
insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, guidelines_version)
select 'VOL-LR' || n, ('97189718-0000-0000-0000-0000000000' || n)::uuid, 'Synthetic Volunteer ' || n, 'Pune', 'Aundh', 'friend', false, st, 'not_needed', '2026-12'
from (values (20, 'approved'), (21, 'approved'), (22, 'waiting'), (23, 'paused'), (24, 'declined')) v(n, st);
insert into public.volunteer_private (volunteer_id, email_lower) select volunteer_id, lower(volunteer_id) || '@example.org' from public.volunteers where volunteer_id like 'VOL-LR%';

create function test.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"97189718-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
-- A complete module, with anything in p changed.
create function test.module(p jsonb default '{}') returns jsonb language sql as $$
  select '{"title":"Synthetic reading","topic":"Reading","ageGroup":"5-7","goal":"Children read one line aloud.","bring":"Picture books","driveUrl":"https://drive.google.com/file/d/synthetic","ownWords":true,
    "steps":[{"minutes":5,"text":"Read aloud."},{"minutes":10,"text":"Read together."},{"minutes":10,"text":"Each child reads."},{"minutes":5,"text":"Ask what they liked."}]}'::jsonb || p $$;
create function test.instruction() returns jsonb language sql as $$ select '{"title":"Synthetic instructions","goal":"What to know before you go.","ownWords":true,"steps":[{"name":"Arrive","text":"Come ten minutes early."}]}'::jsonb $$;
create function test.item(p text) returns jsonb language sql as $$ select x from jsonb_array_elements(api.learn_desk() -> 'items') x where x ->> 'itemId' = p $$;
create function test.seen_at(p text) returns timestamptz language sql as $$ select (test.item(p) #>> '{open,writtenAt}')::timestamptz $$;
create function test.titles() returns text language sql as $$ select coalesce(string_agg(x ->> 'title', '|' order by x ->> 'title'), '') from jsonb_array_elements(api.learn() -> 'items') x $$;
grant execute on function test.as_user(int), test.module(jsonb), test.instruction(), test.item(text), test.seen_at(text), test.titles() to authenticated;

-- ---- Nobody reads the tables, and strangers get nothing ----
set role authenticated;
select test.as_user(3);
select test.expect_error('select * from public.learn_versions', 'permission denied');
select test.expect_error('select * from public.learn_items', 'permission denied');
select test.expect_error('select * from public.learn_reads', 'permission denied');
select test.as_user(10);
select test.expect_error('select api.learn_desk()', 'LEARN_NOT_AUTHORISED');
select test.expect_error($q$select api.learn_save(null, 'module', test.module(), false)$q$, 'LEARN_NOT_AUTHORISED');
select test.as_user(8);
select test.expect_error($q$select api.learn_save(null, 'module', test.module(), false)$q$, 'LEARN_NOT_AUTHORISED');
select test.as_user(6);
select test.expect_error($q$select api.learn_save(null, 'module', test.module(), false)$q$, 'LEARN_NOT_AUTHORISED');
select test.as_user(20);
select test.expect_error('select api.learn_desk()', 'NOT_AN_ACTIVE_MEMBER');
select test.expect_error($q$select api.learn_save(null, 'module', test.module(), false)$q$, 'NOT_AN_ACTIVE_MEMBER');

-- ---- What a module must have ----
select test.as_user(1);
select test.expect_error($q$select api.learn_save(null, 'instruction', test.instruction(), false)$q$, 'LEARN_NOT_AUTHORISED');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"driveUrl":"https://example.org/x"}'), false)$q$, 'LEARN_LINK_INVALID');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"driveUrl":"https://drive.google.com.evil.example/x"}'), false)$q$, 'LEARN_LINK_INVALID');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"driveUrl":"javascript:alert(1)"}'), false)$q$, 'LEARN_LINK_INVALID');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"steps":[{"minutes":5,"text":"Only one."}]}'), false)$q$, 'LEARN_STEPS_INCOMPLETE');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"steps":"none"}'), false)$q$, 'LEARN_STEPS_INCOMPLETE');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"topic":""}'), false)$q$, 'LEARN_INCOMPLETE');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"ageGroup":"3-4"}'), false)$q$, 'LEARN_INCOMPLETE');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"hindi":{"title":"पढ़ना","goal":"बच्चे पढ़ें","steps":["एक कदम"]}}'), false)$q$, 'LEARN_HINDI_INCOMPLETE');
select test.expect_error($q$select api.learn_save(null, 'module', test.module('{"ownWords":false}'), true)$q$, 'LEARN_OWN_WORDS');
select test.ok(api.learn_desk() -> 'items' = '[]'::jsonb, 'a refused save leaves nothing behind');

-- ---- Two people ----
select api.learn_save(null, 'module', test.module(), true) as made \gset
select :'made'::jsonb ->> 'itemId' as m1, :'made'::jsonb ->> 'versionId' as v1 \gset
select test.ok(test.item(:'m1') #>> '{open,status}' = 'submitted' and test.item(:'m1') #>> '{open,steps,0,name}' = 'Show', 'a module is sent for approval, its steps named');
select test.seen_at(:'m1') as seen \gset
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L)', :'v1', :'seen'), 'LEARN_NOT_AUTHORISED');
reset role;
select test.ok((select string_agg(recipient_member_id, ',' order by recipient_member_id) from public.notifications where event_type = 'learn.submitted') = 'PK-LR-CDHEAD,PK-LR-DIRECTOR', 'the head and the director are told, nobody else');
set role authenticated;
select test.as_user(5);
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L)', :'v1', :'seen'), 'LEARN_NOT_AUTHORISED');
select test.as_user(11);
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L)', :'v1', :'seen'), 'LEARN_NOT_AUTHORISED');
-- Changing a word makes the head a writer, so the head can no longer approve it.
select test.as_user(3);
select test.expect_error(format('select api.learn_decide(%L, ''return'', %L)', :'v1', :'seen'), 'LEARN_NOTE_REQUIRED');
select api.learn_save(:'m1', 'module', test.module('{"goal":"Children read two lines aloud."}'), true);
select test.seen_at(:'m1') as seen2 \gset
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L)', :'v1', :'seen2'), 'LEARN_OWN_VERSION');
select test.as_user(1);
select api.learn_save(:'m1', 'module', test.module(), true);
select test.seen_at(:'m1') as seen3 \gset
select test.as_user(3);
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L)', :'v1', :'seen3'), 'LEARN_OWN_VERSION');
select test.as_user(4);
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L::timestamptz - interval ''1 minute'')', :'v1', :'seen3'), 'LEARN_CHANGED');
select test.as_user(20);
select test.ok(test.titles() = '', 'a volunteer sees nothing before approval');
select test.as_user(4);
select test.ok((api.learn_decide(:'v1', 'approve', :'seen3') ->> 'ok')::boolean, 'the director, who wrote none of it, approves');
select test.expect_error(format('select api.learn_decide(%L, ''discard'', %L)', :'v1', :'seen3'), 'LEARN_NOT_FOUND');
reset role;
select test.expect_error(format('update public.learn_versions set decided_by_member_id = %L where version_id = %L', 'PK-LR-CDHEAD', :'v1'), 'learn_two_people');
set role authenticated;

-- ---- Instructions belong to Volunteer Management ----
select test.as_user(6);
select api.learn_save(null, 'instruction', test.instruction(), true) as made \gset
select :'made'::jsonb ->> 'itemId' as i1, :'made'::jsonb ->> 'versionId' as iv1 \gset
select test.seen_at(:'i1') as iseen \gset
select test.as_user(3);
select test.ok(test.item(:'i1') is null, 'Curriculum Development does not see unapproved instructions');
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L)', :'iv1', :'iseen'), 'LEARN_NOT_AUTHORISED');
select test.as_user(5);
select test.ok((api.learn_decide(:'iv1', 'approve', :'iseen') ->> 'ok')::boolean, 'the head of Volunteer Management approves instructions');

-- ---- Who reads what ----
select test.as_user(20);
select test.ok(test.titles() = 'Synthetic instructions|Synthetic reading', 'an approved volunteer reads both');
select test.ok(not (api.learn())::text ~ 'PK-LR|Synthetic (WRITER|DIRECTOR)', 'a volunteer never learns who wrote it');
select test.as_user(22);
select test.ok(test.titles() = 'Synthetic instructions', 'a waiting volunteer reads instructions only');
select test.expect_error(format('select api.learn_read(%L)', :'v1'), 'LEARN_NOT_FOUND');
select test.as_user(23);
select test.expect_error('select api.learn()', 'VOLUNTEER_NOT_APPROVED');
select test.as_user(24);
select test.expect_error('select api.learn()', 'VOLUNTEER_NOT_APPROVED');
select test.as_user(10);
select test.ok(test.titles() = 'Synthetic instructions|Synthetic reading', 'members read them too, for their own drives');

-- ---- A module on a drive ----
reset role;
select date_trunc('hour', now()) + interval '5 days' as t, test.ready_site('5 Synthetic Lane', 'Aundh', 'PK-LR-POC') as s1 \gset
set role authenticated;
select test.as_user(5);
select api.create_drive('volunteer_management', 'drive', 'Synthetic drive', '5 Synthetic Lane', :'t', :'t'::timestamptz + interval '2 hours', '', 10, 'PK-LR-POC', :'s1') ->> 'driveId' as d1 \gset
select test.as_user(20); select api.volunteer_join_drive(:'d1');
select test.as_user(10); select api.rsvp_drive(:'d1', true);
select test.expect_error(format('select api.set_drive_module(%L, %L)', :'d1', :'m1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format('select api.drive_learn(%L)', :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.as_user(9);
select test.expect_error(format('select api.set_drive_module(%L, %L)', :'d1', :'i1'), 'LEARN_NOT_FOUND');
select test.ok((api.set_drive_module(:'d1', :'m1') ->> 'ok')::boolean and (api.set_drive_module(:'d1', :'m1') ->> 'ok')::boolean, 'the drive lead chooses a module');
select test.ok((select count(*) = 2 and not bool_or((r ->> 'read')::boolean) from jsonb_array_elements(api.drive_learn(:'d1') -> 'readers') r), 'the lead sees that nobody has read it');
select test.as_user(8);
select test.expect_error(format('select api.drive_learn(%L)', :'d1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select test.ok((select count(*) from public.volunteer_notices where volunteer_id = 'VOL-LR20' and kind = 'module') = 1
  and (select count(*) from public.notifications where recipient_member_id = 'PK-LR-PLAIN' and event_type = 'drive.module') = 1, 'everyone with a place is told once');
set role authenticated;
select test.as_user(21);
select test.ok((select x -> 'module' = 'null'::jsonb from jsonb_array_elements(api.volunteer_drives() -> 'drives') x where x ->> 'driveId' = :'d1'), 'without a place, the drive says nothing of a module');
select test.as_user(20);
select test.ok((select x -> 'module' ->> 'versionId' = :'v1' and not (x #>> '{module,read}')::boolean from jsonb_array_elements(api.volunteer_drives() -> 'drives') x where x ->> 'driveId' = :'d1'), 'the ticket names the module');

-- ---- The evening before ----
reset role;
select app.learn_tick(((:'t'::timestamptz at time zone 'Asia/Kolkata')::date - 1 + time '12:00') at time zone 'Asia/Kolkata');
select test.ok((select count(*) from public.volunteer_notices where ref like 'eve %') = 0, 'nothing is sent at noon');
select app.learn_tick(((:'t'::timestamptz at time zone 'Asia/Kolkata')::date - 1 + time '18:35') at time zone 'Asia/Kolkata'), app.learn_tick(((:'t'::timestamptz at time zone 'Asia/Kolkata')::date - 1 + time '19:35') at time zone 'Asia/Kolkata');
select test.ok((select count(*) from public.volunteer_notices where ref like 'eve %') = 1, 'one reminder the evening before');
delete from public.volunteer_notices where ref like 'eve %';
set role authenticated;
select test.as_user(20);
select test.ok((api.learn_read(:'v1') ->> 'ok')::boolean and (api.learn_read(:'v1') ->> 'ok')::boolean, 'a volunteer says they have read it, twice without harm');
select test.as_user(10); select api.learn_read(:'v1');
reset role;
select app.learn_tick(((:'t'::timestamptz at time zone 'Asia/Kolkata')::date - 1 + time '18:35') at time zone 'Asia/Kolkata');
select test.ok((select count(*) from public.volunteer_notices where ref like 'eve %') = 0, 'and none once they have read it');
set role authenticated;
select test.as_user(5);
select test.ok((select bool_and((r ->> 'read')::boolean) from jsonb_array_elements(api.drive_learn(:'d1') -> 'readers') r), 'the head of Volunteer Management sees who has read it');

-- ---- A change is a new version ----
select test.as_user(1);
select api.learn_save(:'m1', 'module', test.module('{"title":"Synthetic reading, better"}'), true) ->> 'versionId' as v2 \gset
select test.seen_at(:'m1') as seen4 \gset
select test.ok(:'v2' <> :'v1', 'changing an approved module starts a new version');
select test.as_user(20);
select test.ok(test.titles() = 'Synthetic instructions|Synthetic reading', 'the old version stays in use meanwhile');
select test.expect_error(format('select api.learn_read(%L)', :'v2'), 'LEARN_NOT_FOUND');
select test.as_user(3);
select test.ok((api.learn_decide(:'v2', 'return', :'seen4', 'Synthetic note') ->> 'ok')::boolean, 'a head sends it back');
select test.as_user(1);
select test.ok(test.item(:'m1') #>> '{open,note}' = 'Synthetic note', 'the writer reads why');
select api.learn_save(:'m1', 'module', test.module('{"title":"Synthetic reading, better"}'), true);
select test.seen_at(:'m1') as seen5 \gset
select test.as_user(3);
select api.learn_decide(:'v2', 'approve', :'seen5');
select test.as_user(20);
select test.ok(test.titles() = 'Synthetic instructions|Synthetic reading, better', 'approval puts the new version in use');
select test.ok((select x #>> '{module,versionId}' = :'v2' and (x #>> '{module,read}')::boolean from jsonb_array_elements(api.volunteer_drives() -> 'drives') x where x ->> 'driveId' = :'d1'), 'a coming drive moves to it, and an earlier reading still counts');

-- ---- Out of use ----
select test.as_user(1);
select test.expect_error(format('select api.learn_retire(%L, true)', :'m1'), 'LEARN_NOT_AUTHORISED');
select test.as_user(3);
select api.learn_retire(:'m1', true);
select test.as_user(21);
select test.ok(test.titles() = 'Synthetic instructions', 'a module out of use is gone from Learn');
select test.as_user(20);
select test.ok(test.titles() = 'Synthetic instructions|Synthetic reading, better', 'but stays for the person whose drive uses it');
select test.as_user(9);
select test.ok(api.drive_learn(:'d1') -> 'choices' = '[]'::jsonb, 'and cannot be chosen again');

-- ---- Feedback ----
reset role;
alter table public.drives disable trigger user;
update public.drives set starts_at = now() - interval '4 hours', ends_at = now() - interval '1 hour' where drive_id = :'d1';
alter table public.drives enable trigger user;
insert into public.volunteer_attendance (drive_id, volunteer_id, arrived_at, left_at, recorded_by_member_id) values (:'d1', 'VOL-LR20', now() - interval '4 hours', now() - interval '1 hour', 'PK-LR-POC');
set role authenticated;
select test.as_user(9);
select test.expect_error(format('select api.set_drive_module(%L, null)', :'d1'), 'DRIVE_NOT_OPEN');
select test.as_user(20);
select test.expect_error(format('select api.volunteer_send_feedback(%L, 5, '''', '''', ''maybe'', '''')', :'d1'), 'DRIVE_FEEDBACK_RATING_INVALID');
select test.ok((api.volunteer_send_feedback(p_drive_id => :'d1', p_rating => 5, p_went_well => '', p_improve => '', p_module_worked => 'partly', p_module_hard => 'Synthetic hard part') ->> 'ok')::boolean, 'a volunteer says how the module went');
select test.as_user(1);
select test.ok(test.item(:'m1') #>> '{worked,partly}' = '1' and test.item(:'m1') #>> '{hard,0}' = 'Synthetic hard part' and not (test.item(:'m1'))::text ~ 'VOL-LR|Synthetic Volunteer', 'the writers read it without a name');
select test.as_user(8);
select test.ok(test.item(:'m1') ->> 'drives' = '1' and test.item(:'m1') -> 'open' = 'null'::jsonb and api.learn_desk() ->> 'modules' = 'see', 'Integrated Operations sees use and feedback, no drafts');

-- ---- Throwing a draft away ----
select test.as_user(1);
select api.learn_save(null, 'module', test.module('{"title":"Synthetic draft","ownWords":false}'), false) as made \gset
select :'made'::jsonb ->> 'itemId' as m3, :'made'::jsonb ->> 'versionId' as v3 \gset
select test.seen_at(:'m3') as seen6 \gset
select test.as_user(2);
select test.expect_error(format('select api.learn_decide(%L, ''discard'', %L)', :'v3', :'seen6'), 'LEARN_NOT_AUTHORISED');
select test.as_user(3);
select test.expect_error(format('select api.learn_decide(%L, ''approve'', %L)', :'v3', :'seen6'), 'LEARN_NOT_FOUND');
select test.as_user(1);
select test.ok((api.learn_decide(:'v3', 'discard', :'seen6') ->> 'ok')::boolean and test.item(:'m3') is null, 'a writer deletes their own draft');

reset role;
set role anon;
select test.expect_error('select api.learn()', 'permission denied');
select test.expect_error('select api.learn_desk()', 'permission denied');
reset role;
