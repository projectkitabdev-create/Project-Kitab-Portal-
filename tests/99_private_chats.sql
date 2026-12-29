-- =============================================================================
-- Migration 20270128000100: private chats, groups and department groups. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('pc_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('pc_div', 'pc_a', 'Department A', 'active'), ('pc_div', 'pc_b', 'Department B', 'active'), ('pc_div', 'pc_c', 'Department C', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97009700-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'pc' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 9) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('97009700-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'pc' || n || '@example.org', t, 'active', tier, d
from (values (1, 'PK-PC-A1', 'regular_member', 'tier_1', 'pc_a'), (2, 'PK-PC-A2', 'regular_member', 'tier_2', 'pc_a'),
             (3, 'PK-PC-B1', 'regular_member', 'tier_1', 'pc_b'), (4, 'PK-PC-MGA', 'appointed_role', null, 'pc_a'),
             (5, 'PK-PC-MGB', 'appointed_role', null, 'pc_b'), (6, 'PK-PC-HR', 'appointed_role', null, 'pc_c'),
             (7, 'PK-PC-HR2', 'appointed_role', null, 'pc_c'), (8, 'PK-PC-EC', 'appointed_role', null, 'pc_c'),
             (9, 'PK-PC-C1', 'regular_member', 'tier_1', 'pc_c')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id) select member_id, primary_department_id from public.members where member_id like 'PK-PC-%';
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-PC-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-PC-MGA', 'department_manager', 'pc_a'), ('PK-PC-MGB', 'department_manager', 'pc_b'),
  ('PK-PC-HR', 'hr_admin', null), ('PK-PC-HR2', 'hr_admin', null), ('PK-PC-EC', 'executive_council', null);

\set a1  '{"sub":"97009700-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"97009700-0000-0000-0000-000000000002"}'
\set b1  '{"sub":"97009700-0000-0000-0000-000000000003"}'
\set mga '{"sub":"97009700-0000-0000-0000-000000000004"}'
\set mgb '{"sub":"97009700-0000-0000-0000-000000000005"}'
\set hr  '{"sub":"97009700-0000-0000-0000-000000000006"}'
\set hr2 '{"sub":"97009700-0000-0000-0000-000000000007"}'
\set ec  '{"sub":"97009700-0000-0000-0000-000000000008"}'
\set c1  '{"sub":"97009700-0000-0000-0000-000000000009"}'

-- ---------------------------------------------------------------- private chats
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error($q$select api.start_direct_chat('PK-PC-A1')$q$, 'MEMBER_NOT_FOUND');
select test.expect_error($q$select api.start_direct_chat('PK-NOPE')$q$, 'MEMBER_NOT_FOUND');
select api.start_direct_chat('PK-PC-B1') ->> 'channelId' as dm \gset
select test.ok(api.start_direct_chat('PK-PC-B1') ->> 'channelId' = :'dm', 'opening the same chat twice gives the same chat');
select test.ok((select c ->> 'label' = 'Synthetic PK-PC-B1' and c ->> 'notify' = 'all' and c ->> 'withId' = 'PK-PC-B1'
                  from jsonb_array_elements(api.my_channels()) c where c ->> 'channelId' = :'dm'),
               'the chat is named after the other person and notifies by default');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.ok(not exists (select 1 from jsonb_array_elements(api.my_channels()) c where c ->> 'channelId' = :'dm'),
               'an empty chat does not appear for the other person');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.send_message(:'dm', 'Hello from A1, zebra plans.') ->> 'messageId' as m1 \gset
reset role;
select test.ok((select title from public.notifications where recipient_member_id = 'PK-PC-B1' and related_record_id = :'dm')
               = 'New message in your chat with Synthetic PK-PC-A1', 'the other person is told, with the sender''s name');
select test.ok(not exists (select 1 from public.notifications where related_record_id = :'dm' and recipient_member_id <> 'PK-PC-B1'), 'nobody else is told');

select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.ok((api.channel_messages(:'dm') -> 'messages' -> 0 ->> 'text') = 'Hello from A1, zebra plans.', 'the other person reads it');
select test.ok(api.start_direct_chat('PK-PC-A1') ->> 'channelId' = :'dm', 'from their side it is the same chat');
select test.ok((api.message_alert(:'m1') ->> 'title') = 'New message in your chat with Synthetic PK-PC-A1', 'the pop-up names the sender');
select api.send_message(:'dm', 'A rude synthetic line.') ->> 'messageId' as rude \gset
select test.ok((api.pin_message(:'m1') ->> 'ok')::boolean, 'either person can pin');
reset role;

-- ---------------------------------------------------------------- nobody else can read it
create or replace function test.pc_sees(p_channel text) returns int language sql as $$
  select (select count(*) from public.channels where channel_id = p_channel)::int + (select count(*) from public.messages where channel_id = p_channel)::int
       + (select count(*) from public.chat_members where channel_id = p_channel)::int $$;
grant execute on function test.pc_sees(text) to authenticated;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error(format($q$select api.channel_messages(%L)$q$, :'dm'), 'CHANNEL_NOT_FOUND');
select test.expect_error(format($q$select api.send_message(%L, 'Hi')$q$, :'dm'), 'CHANNEL_NOT_FOUND');
select test.expect_error(format($q$select api.chat_details(%L)$q$, :'dm'), 'CHANNEL_NOT_FOUND');
select test.expect_error(format($q$select api.flag_message(%L, 'Not okay')$q$, :'m1'), 'MESSAGE_NOT_FOUND');
select test.expect_error(format($q$select api.toggle_decision(%L)$q$, :'m1'), 'MESSAGE_NOT_FOUND');
select test.ok(test.pc_sees(:'dm') = 0, 'RLS: another member reads nothing of it');
select test.ok(api.search_messages('zebra')::text not like '%zebra plans%', 'search does not find it');
reset role;
select set_config('request.jwt.claims', :'ec', false);
set role authenticated;
select test.ok(test.pc_sees(:'dm') = 0, 'RLS: nor does the Council');
select test.expect_error(format($q$select api.channel_messages(%L)$q$, :'dm'), 'CHANNEL_NOT_FOUND');
reset role;

-- ---------------------------------------------------------------- HR: only with a written reason
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.edit_message(:'m1', 'Hello from A1, edited.');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(test.pc_sees(:'dm') = 0, 'RLS: HR reads nothing of it either');
select test.ok((select count(*) from public.message_edits where message_id = :'m1') = 0, 'RLS: nor its earlier versions');
select test.expect_error(format($q$select api.channel_messages(%L)$q$, :'dm'), 'CHANNEL_NOT_FOUND');
select test.expect_error(format($q$select api.hide_message(%L, 'No reason to')$q$, :'m1'), 'MESSAGE_NOT_FOUND');
select test.ok(api.audit_channels()::text not like '%' || :'dm' || '%', 'private chats are not in the audit list');
select test.expect_error($q$select api.audit_private_chats('PK-PC-A1', 'short')$q$, 'AUDIT_REASON_REQUIRED');
select test.ok((select c ->> 'label' = 'Private chat: Synthetic PK-PC-A1 and Synthetic PK-PC-B1'
                  from jsonb_array_elements(api.audit_private_chats('PK-PC-A1', 'A written synthetic concern')) c where c ->> 'channelId' = :'dm'),
               'with a reason, HR sees which private chats a member has');
select test.expect_error(format($q$select api.open_audit(%L, 'short')$q$, :'dm'), 'AUDIT_REASON_REQUIRED');
select api.open_audit(:'dm', 'A written synthetic concern') ->> 'auditId' as aud \gset
select test.ok(api.audit_messages(:'aud')::text like '%Hello from A1, zebra plans.%', 'the audit shows the chat with earlier versions');
select api.close_audit(:'aud');
select api.begin_chat_export() ->> 'exportId' as exp \gset
select test.ok(api.chat_export_page(:'exp')::text not like '%Hello from A1%', 'the yearly log leaves private chats out');
reset role;
select test.ok((select count(*) from public.audit_log where event_type in ('audit.private_lookup', 'audit.opened') and actor_member_id = 'PK-PC-HR') = 2,
               'both the look-up and the audit are on record');
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.audit_private_chats('PK-PC-A1', 'A written synthetic concern')$q$, 'AUDIT_NOT_AUTHORISED');
reset role;

-- The yearly deletion skips them too.
insert into public.messages (message_id, channel_id, author_member_id, body, created_at) values
  ('MSG-PC-OLDDM', :'dm', 'PK-PC-A1', 'Old private', now() - interval '2 years'), ('MSG-PC-OLDTEAM', 'dep:pc_a', 'PK-PC-A1', 'Old team', now() - interval '2 years');
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select api.purge_old_messages(:'exp', 'DELETE');
reset role;
select test.ok(exists (select 1 from public.messages where message_id = 'MSG-PC-OLDDM')
               and not exists (select 1 from public.messages where message_id = 'MSG-PC-OLDTEAM'), 'the yearly deletion keeps private chats, removes old team messages');
delete from public.messages where message_id = 'MSG-PC-OLDDM';

-- ---------------------------------------------------------------- reports
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok((api.flag_message(:'rude', 'Rude to me') ->> 'ok')::boolean, 'a private message can be reported');
reset role;
select test.ok((select array_agg(recipient_member_id order by recipient_member_id) from public.notifications where event_type = 'message.flagged')
               = array['PK-PC-HR', 'PK-PC-HR2'], 'the report goes to HR and nobody else');
select test.ok((select bool_and(related_record_id = 'flags' and title = 'A message was flagged in a private chat') from public.notifications where event_type = 'message.flagged'),
               'the notice opens the reports list and names no chat');
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(api.message_flag_queue()::text like '%A rude synthetic line.%' and api.message_flag_queue()::text not like '%Hello from A1%',
               'HR sees the reported message, not the chat around it');
select test.ok((api.hide_message(:'rude', 'Rude to a member') ->> 'ok')::boolean, 'HR can hide a reported message');
select test.ok((api.resolve_message_flags(:'rude', 'hidden') ->> 'closed')::int = 1, 'and close the report');
select test.expect_error(format($q$select api.hide_message(%L, 'Another one')$q$, :'m1'), 'MESSAGE_NOT_FOUND');
select api.start_direct_chat('PK-PC-A1') ->> 'channelId' as hrdm \gset
select api.send_message(:'hrdm', 'A rude line from HR.') ->> 'messageId' as hrrude \gset
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.flag_message(:'hrrude', 'Rude, from HR');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(api.message_flag_queue()::text not like '%Rude, from HR%', 'HR does not see a report about their own message');
select test.expect_error(format($q$select api.resolve_message_flags(%L, 'kept')$q$, :'hrrude'), 'FLAG_NOT_FOUND');
select test.ok((select count(*) from public.message_flags where message_id = :'hrrude') = 0, 'RLS: nor can they read it');
reset role;
select set_config('request.jwt.claims', :'ec', false);
set role authenticated;
select test.ok((api.message_flag_queue() ->> 'canReview')::boolean and api.message_flag_queue()::text like '%A rude line from HR.%', 'the Council reviews it instead');
select test.ok((api.resolve_message_flags(:'hrrude', 'kept') ->> 'closed')::int = 1, 'and can close it');
select test.ok(not (api.message_flag_queue() ->> 'canReview')::boolean, 'with nothing left, the Council has no reports list');
reset role;

-- ---------------------------------------------------------------- blocking
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select api.set_member_block('PK-PC-A1', true);
select test.ok((api.channel_messages(:'dm') ->> 'iBlocked')::boolean and not (api.channel_messages(:'dm') ->> 'canPost')::boolean, 'the blocker sees the block');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error(format($q$select api.send_message(%L, 'Hello again')$q$, :'dm'), 'CHANNEL_POST_NOT_ALLOWED');
select test.ok(not (api.channel_messages(:'dm') ->> 'iBlocked')::boolean, 'the other person is not told they are blocked');
select test.ok((select count(*) from public.member_blocks) = 0, 'RLS: nor can they read the block');
select test.expect_error($q$select api.create_group('Synthetic group', array['PK-PC-B1'])$q$, 'CHAT_PERSON_UNAVAILABLE');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select api.set_member_block('PK-PC-A1', false);
select test.ok((api.send_message(:'dm', 'All fine now') ->> 'ok')::boolean, 'unblocking opens the chat again');
reset role;

-- ---------------------------------------------------------------- groups members start
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error($q$select api.create_group('Synthetic group')$q$, 'GROUP_NEEDS_PEOPLE');
select test.expect_error($q$select api.create_group('X', array['PK-PC-B1'])$q$, 'GROUP_TITLE_REQUIRED');
select test.expect_error($q$select api.create_group('Synthetic group', array['PK-NOPE'])$q$, 'MEMBER_NOT_FOUND');
select test.expect_error($q$select api.create_group('Both teams', '{}', array['pc_a','pc_b'])$q$, 'GROUP_DEPARTMENTS_NOT_ALLOWED');
select api.create_group('Synthetic tea', array['PK-PC-B1', 'PK-PC-C1']) ->> 'channelId' as grp \gset
select api.send_message(:'grp', 'Tea at five?') ->> 'messageId' as tea \gset
select test.ok(jsonb_array_length(api.channel_people(:'grp')) = 3, 'a member starts a group with people from any department');
select api.toggle_decision(:'tea');
select test.ok(api.channel_decisions(:'grp') -> 0 ->> 'text' = 'Tea at five?', 'a message is kept as a decision');
reset role;
select test.ok((select title from public.notifications where recipient_member_id = 'PK-PC-C1' and event_type = 'chat.added')
               = 'Synthetic PK-PC-A1 added you to Synthetic tea', 'people are told who added them');
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error(format($q$select api.add_group_people(%L, array['PK-PC-A2'])$q$, :'grp'), 'GROUP_ADMIN_ONLY');
select test.expect_error(format($q$select api.rename_group(%L, 'Mine now')$q$, :'grp'), 'GROUP_ADMIN_ONLY');
select test.expect_error(format($q$select api.close_group(%L)$q$, :'grp'), 'GROUP_ADMIN_ONLY');
select test.expect_error(format($q$select api.toggle_decision(%L)$q$, :'tea'), 'DECISION_NOT_YOURS');
select test.expect_error(format($q$select api.rename_group(%L, 'Not a group')$q$, :'dm'), 'CHANNEL_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok((api.add_group_people(:'grp', array['PK-PC-A2', 'PK-PC-B1']) ->> 'added')::int = 1, 'an admin adds one new person');
select test.ok((api.remove_group_person(:'grp', 'PK-PC-C1') ->> 'stillHere')::boolean = false, 'and removes one');
select test.expect_error(format($q$select api.set_group_departments(%L, array['pc_a'], 'everyone')$q$, :'grp'), 'GROUP_DEPARTMENTS_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'c1', false);
set role authenticated;
select test.ok(test.pc_sees(:'grp') = 0, 'RLS: someone removed can no longer read it');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.leave_group(:'grp');
select test.expect_error(format($q$select api.channel_messages(%L)$q$, :'grp'), 'CHANNEL_NOT_FOUND');
reset role;
select test.ok((select member_id from public.chat_members where channel_id = :'grp' and is_admin and left_at is null) = 'PK-PC-B1',
               'when the last admin leaves, the longest-standing person takes over');
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select api.close_group(:'grp');
select test.expect_error(format($q$select api.send_message(%L, 'Still here?')$q$, :'grp'), 'CHANNEL_READ_ONLY');
reset role;

-- ---------------------------------------------------------------- groups across departments
select set_config('request.jwt.claims', :'mga', false);
set role authenticated;
select test.expect_error($q$select api.create_group('Not my teams', '{}', array['pc_b','pc_c'])$q$, 'GROUP_DEPARTMENTS_NOT_ALLOWED');
select test.expect_error($q$select api.create_group('Teams', '{}', array['pc_a','nope'])$q$, 'DEPARTMENT_NOT_FOUND');
select api.create_group('A and B together', '{}', array['pc_a','pc_b']) ->> 'channelId' as both \gset
select test.ok(jsonb_array_length(api.channel_people(:'both')) = 5, 'a manager starts a group for everyone in two departments');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.ok((api.send_message(:'both', 'Hello both teams') ->> 'ok')::boolean, 'a member of the other department posts in it');
select test.expect_error(format($q$select api.leave_group(%L)$q$, :'both'), 'GROUP_LEAVE_DEPARTMENT');
reset role;
select set_config('request.jwt.claims', :'c1', false);
set role authenticated;
select test.expect_error(format($q$select api.channel_messages(%L)$q$, :'both'), 'CHANNEL_NOT_FOUND');
reset role;
insert into public.member_departments (member_id, department_id) values ('PK-PC-C1', 'pc_b');
select set_config('request.jwt.claims', :'c1', false);
set role authenticated;
select test.ok(test.pc_sees(:'both') > 0 and exists (select 1 from jsonb_array_elements(api.my_channels()) c where c ->> 'channelId' = :'both'),
               'joining a department joins its groups');
reset role;
delete from public.member_departments where member_id = 'PK-PC-C1' and department_id = 'pc_b';
select set_config('request.jwt.claims', :'c1', false);
set role authenticated;
select test.ok(test.pc_sees(:'both') = 0, 'and leaving the department leaves them');
reset role;
select set_config('request.jwt.claims', :'mga', false);
set role authenticated;
select api.set_group_departments(:'both', array['pc_a','pc_b'], 'heads');
select test.ok(jsonb_array_length(api.channel_people(:'both')) = 2, 'or only for the directors and managers');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select api.create_group('Everyone''s teams', '{}', array['pc_a','pc_b','pc_c']) ->> 'channelId' as hrgrp \gset
select test.ok(jsonb_array_length(api.channel_people(:'hrgrp')) = 9, 'HR may bring in any departments');
select test.expect_error(format($q$select api.channel_messages(%L)$q$, :'both'), 'CHANNEL_NOT_FOUND');
reset role;

-- ---------------------------------------------------------------- not for volunteers or signed-out people
select set_config('request.jwt.claims', '{"sub":"97009700-0000-0000-0000-000000000099"}', false);
set role authenticated;
select test.expect_error($q$select api.chat_directory()$q$, 'NOT_AN_ACTIVE_MEMBER');
select test.expect_error($q$select api.start_direct_chat('PK-PC-A1')$q$, 'NOT_AN_ACTIVE_MEMBER');
reset role;
select test.ok(not has_function_privilege('anon', 'api.start_direct_chat(text)', 'execute') and not has_function_privilege('anon', 'api.create_group(text, text[], text[], text)', 'execute'),
               'signed-out visitors cannot call them');

-- ---------------------------------------------------------------- who to ask about a task
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, assigned_by_member_id)
values ('WA-PC-1', 'PK-PC-A1', 'pc_a', 'Synthetic task', 'Synthetic description', 'PK-PC-MGA');
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok(api.task_contact('WA-PC-1') ->> 'memberId' = 'PK-PC-MGA', 'the person doing a task asks whoever gave it');
reset role;
select set_config('request.jwt.claims', :'mga', false);
set role authenticated;
select test.ok(api.task_contact('WA-PC-1') ->> 'memberId' = 'PK-PC-A1', 'the manager asks the person doing it');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error($q$select api.task_contact('WA-PC-1')$q$, 'WORK_NOT_FOUND');
reset role;

-- A member who leaves Project Kitab.
update public.members set status = 'inactive' where member_id = 'PK-PC-B1';
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok(api.channel_messages(:'dm') ->> 'state' = 'read_only', 'a chat with someone who has left is read-only');
reset role;
