-- =============================================================================
-- Migration 6100: messaging, phase 2 (threads, reactions, pins, edits, unread).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mth_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mth_div', 'mth_a', 'Department A', 'active'), ('mth_div', 'mth_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('61006100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 't' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 5) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('61006100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 't' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-TH-T1', 'regular_member', 'tier_1', 'mth_a'), (2, 'PK-TH-T3', 'regular_member', 'tier_3', 'mth_a'),
             (3, 'PK-TH-MGR', 'appointed_role', null, 'mth_a'), (4, 'PK-TH-HR', 'appointed_role', null, 'mth_b'),
             (5, 'PK-TH-OUT', 'regular_member', 'tier_2', 'mth_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-TH-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-TH-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-TH-MGR', 'department_manager', 'mth_a'), ('PK-TH-HR', 'hr_admin', null);

\set t1  '{"sub":"61006100-0000-0000-0000-000000000001"}'
\set t3  '{"sub":"61006100-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"61006100-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"61006100-0000-0000-0000-000000000004"}'
\set out '{"sub":"61006100-0000-0000-0000-000000000005"}'

-- ---------------------------------------------------------------- threads
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
-- The three-argument call the deployed site makes still works.
select (api.send_message(p_channel => 'dep:mth_a', p_body => 'Who has the keys?', p_mentions => '{}') ->> 'messageId') as root \gset
select test.expect_error($q$select api.send_message('dep:mth_b', 'Not my department')$q$, 'CHANNEL_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select (api.send_message('dep:mth_a', 'I do, at the desk.', '{}', :'root') ->> 'messageId') as reply \gset
select test.expect_error(format($q$select api.send_message('dep:mth_a', 'Nested', '{}', %L)$q$, :'reply'), 'THREAD_PARENT_NOT_FOUND');
select test.expect_error($q$select api.send_message('dep:mth_a', 'Ghost', '{}', 'MSG-NOPE')$q$, 'THREAD_PARENT_NOT_FOUND');
select test.ok(jsonb_array_length(api.thread_messages(:'root') -> 'replies') = 1, 'a thread lists its reply');
select test.ok(not exists (select 1 from jsonb_array_elements(api.channel_messages('dep:mth_a') -> 'messages') m
                            where m ->> 'messageId' = :'reply'), 'replies stay out of the main conversation');
select test.ok((select (m ->> 'replies')::int from jsonb_array_elements(api.channel_messages('dep:mth_a') -> 'messages') m
                 where m ->> 'messageId' = :'root') = 1, 'the top-level message shows its reply count');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-TH-T1' and event_type = 'message.reply'
                         and body not like '%keys%' and body not like '%desk%'),
               'the thread author is told about the reply, without its text');

select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.thread_messages(%L)$q$, :'root'), 'MESSAGE_NOT_FOUND');
select test.expect_error(format($q$select api.send_message('dep:mth_a', 'Hi', '{}', %L)$q$, :'root'), 'CHANNEL_NOT_FOUND');
reset role;

-- A second top-level message, used for mark unread below.
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select (api.send_message('dep:mth_a', 'Second topic', '{}') ->> 'messageId') as other \gset
reset role;

-- ---------------------------------------------------------------- reactions
select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select test.ok((api.toggle_reaction(:'root', '👍') ->> 'on')::boolean, 'a reaction is added');
select test.ok((select (r ->> 'count')::int = 1 and (r ->> 'mine')::boolean
                  from jsonb_array_elements((select m -> 'reactions' from jsonb_array_elements(api.channel_messages('dep:mth_a') -> 'messages') m
                                              where m ->> 'messageId' = :'root')) r), 'the reaction shows with its count');
select test.ok(not (api.toggle_reaction(:'root', '👍') ->> 'on')::boolean, 'the same reaction again removes it');
select api.toggle_reaction(:'root', '🎉');
select test.expect_error(format($q$select api.toggle_reaction(%L, 'hello')$q$, :'root'), 'REACTION_INVALID');
reset role;
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error(format($q$select api.toggle_reaction(%L, '👍')$q$, :'root'), 'MESSAGE_NOT_FOUND');
select test.ok((select count(*) from public.message_reactions) = 0, 'RLS: reactions in other channels are not visible');
reset role;

-- ---------------------------------------------------------------- pins
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.expect_error(format($q$select api.pin_message(%L)$q$, :'root'), 'PIN_NOT_ALLOWED');
select test.ok(not (api.channel_messages('dep:mth_a') ->> 'canPin')::boolean, 'Tier 1 is not offered pinning');
reset role;
select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select api.pin_message(:'root');
select test.ok(jsonb_array_length(api.channel_messages('dep:mth_a') -> 'pins') = 1, 'Tier 3 pins a message');
select test.expect_error(format($q$select api.pin_message(%L)$q$, :'reply'), 'MESSAGE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.expect_error(format($q$select api.unpin_message(%L)$q$, :'root'), 'PIN_NOT_ALLOWED');
reset role;
-- Ten pins is the most a channel holds.
insert into public.messages (message_id, channel_id, author_member_id, body)
select 'MSG-PIN-' || n, 'dep:mth_a', 'PK-TH-MGR', 'Pin me ' || n from generate_series(1, 10) n;
insert into public.message_pins (message_id, channel_id, pinned_by_member_id)
select 'MSG-PIN-' || n, 'dep:mth_a', 'PK-TH-MGR' from generate_series(1, 9) n;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error($q$select api.pin_message('MSG-PIN-10')$q$, 'PIN_LIMIT_REACHED');
select api.unpin_message(:'root');
select test.ok(jsonb_array_length(api.channel_messages('dep:mth_a') -> 'pins') = 9, 'a manager unpins');
reset role;

-- ---------------------------------------------------------------- edits
select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select test.expect_error(format($q$select api.edit_message(%L, 'Changed')$q$, :'root'), 'MESSAGE_EDIT_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok((api.edit_message(:'root', 'Who has the hall keys? @Synthetic PK-TH-MGR', array['PK-TH-MGR']) ->> 'changed')::boolean,
               'the author edits within 24 hours');
select test.ok((select (m ->> 'edited')::boolean from jsonb_array_elements(api.channel_messages('dep:mth_a') -> 'messages') m
                 where m ->> 'messageId' = :'root'), 'an edited message is marked edited');
select test.ok((select count(*) from public.message_edits) = 0, 'RLS: members cannot read earlier versions');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-TH-MGR' and event_type = 'message.mention'),
               'someone newly mentioned by an edit is told');
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select body from public.message_edits where message_id = :'root') = 'Who has the keys?', 'HR reads the earlier text');
reset role;
update public.messages set created_at = now() - interval '2 days' where message_id = :'root';
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.expect_error(format($q$select api.edit_message(%L, 'Too late')$q$, :'root'), 'MESSAGE_EDIT_WINDOW_PASSED');
reset role;

-- ---------------------------------------------------------------- unread count and mark unread
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select api.mark_channel_read('dep:mth_a');
select test.ok((api.messages_unread() ->> 'unread')::int = 0, 'nothing unread after reading the channel');
select api.mark_channel_unread(:'other');
select test.ok((api.messages_unread() ->> 'unread')::int >= 1, 'mark unread brings the channel back');
select test.ok((select (c ->> 'unread')::int >= 1 from jsonb_array_elements(api.my_channels()) c where c ->> 'channelId' = 'dep:mth_a'),
               'the conversation list agrees');
select api.set_channel_notify('dep:mth_a', 'none');
select test.ok((api.messages_unread() ->> 'unread')::int = 0, 'channels set to Nothing do not count');
reset role;
