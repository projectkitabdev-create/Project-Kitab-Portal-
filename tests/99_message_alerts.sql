-- =============================================================================
-- Migration 6800: message pop-ups (api.message_alert). SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mal_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mal_div', 'mal_a', 'Department A', 'active'), ('mal_div', 'mal_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('68006800-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'a' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('68006800-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'a' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-AL-HR', 'appointed_role', null, 'mal_a'), (2, 'PK-AL-REC', 'regular_member', 'tier_1', 'mal_a'),
             (3, 'PK-AL-QUIET', 'regular_member', 'tier_1', 'mal_a'), (4, 'PK-AL-OUT', 'regular_member', 'tier_2', 'mal_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-AL-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-AL-%';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-AL-HR', 'hr_admin', null);

\set hr    '{"sub":"68006800-0000-0000-0000-000000000001"}'
\set rec   '{"sub":"68006800-0000-0000-0000-000000000002"}'
\set quiet '{"sub":"68006800-0000-0000-0000-000000000003"}'
\set out   '{"sub":"68006800-0000-0000-0000-000000000004"}'

-- ---------------------------------------------------------------- messages to ask about
select set_config('request.jwt.claims', :'quiet', false);
set role authenticated;
select api.set_channel_notify('dep:mal_a', 'none');
reset role;

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select (api.send_message('announce', E'  Drive on Saturday  \nBring water and a cap.') ->> 'messageId') as ann \gset
select (api.send_message('dep:mal_a', 'Plain team note') ->> 'messageId') as plain \gset
select (api.send_message('dep:mal_a', 'Can you two check this?', array['PK-AL-REC', 'PK-AL-QUIET']) ->> 'messageId') as ment \gset
select (api.send_message('dep:mal_a', repeat('x', 200)) ->> 'messageId') as long \gset
reset role;

select set_config('request.jwt.claims', :'rec', false);
set role authenticated;
select (api.send_message('dep:mal_a', 'My question for the team') ->> 'messageId') as root \gset
reset role;

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select (api.send_message('dep:mal_a', 'Here is the answer', '{}', :'root') ->> 'messageId') as reply \gset
select (api.send_message('dep:mal_a', 'To be hidden', array['PK-AL-REC']) ->> 'messageId') as hid \gset
select (api.send_message('dep:mal_a', 'Old news', array['PK-AL-REC']) ->> 'messageId') as old \gset
reset role;
update public.messages set hidden_at = now(), hidden_by_member_id = 'PK-AL-HR', hidden_reason = 'test' where message_id = :'hid';
update public.messages set created_at = now() - interval '1 hour' where message_id = :'old';

-- ---------------------------------------------------------------- allowed
select set_config('request.jwt.claims', :'rec', false);
set role authenticated;
select test.ok(api.message_alert(:'ann') ->> 'kind' = 'announcement', 'an announcement pops up for everyone');
select test.ok(api.message_alert(:'ann') ->> 'title' = 'New announcement', 'an announcement says so');
select test.ok(api.message_alert(:'ann') ->> 'sender' = 'Synthetic PK-AL-HR', 'the pop-up names the sender');
select test.ok(api.message_alert(:'ann') ->> 'firstLine' = 'Drive on Saturday Bring water and a cap.', 'the pop-up shows the start of the message, spaces tidied');
select test.ok(api.message_alert(:'ann') ->> 'channelId' = 'announce', 'the pop-up knows where to open');
select test.ok(api.message_alert(:'ment') ->> 'kind' = 'mention', 'a mention pops up');
select test.ok(api.message_alert(:'ment') ->> 'title' = 'You were mentioned in Department A', 'a mention says where');
select test.ok(api.message_alert(:'reply') ->> 'kind' = 'reply', 'a reply to my thread pops up');
select test.ok(api.message_alert(:'reply') ->> 'threadId' = :'root', 'a reply opens its thread');
reset role;

-- A member who asked for every message in the team gets the plain ones too.
select set_config('request.jwt.claims', :'rec', false);
set role authenticated;
select test.ok(api.message_alert(:'plain') is null, 'a plain team message does not pop up by default (mentions only)');
select api.set_channel_notify('dep:mal_a', 'all');
select test.ok(api.message_alert(:'plain') ->> 'kind' = 'message', 'a plain team message pops up with Every message');
select test.ok(char_length(api.message_alert(:'long') ->> 'firstLine') = 140
               and api.message_alert(:'long') ->> 'firstLine' like '%…', 'a long first line is cut at 140 characters');
reset role;

-- ---------------------------------------------------------------- blocked
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok(api.message_alert(:'ann') is null, 'my own message never pops up for me');
select test.ok(api.message_alert(:'root') is null, 'a plain message is not a reply to me');
reset role;

select set_config('request.jwt.claims', :'quiet', false);
set role authenticated;
select test.ok(api.message_alert(:'ment') is null, 'a channel set to Nothing never pops up, even for a mention');
select test.ok(api.message_alert(:'reply') is null, 'someone else''s thread does not pop up');
reset role;

select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok(api.message_alert(:'plain') is null, 'a message in a channel I am not in is not revealed');
select test.ok(api.message_alert(:'ment') is null, 'a mention in a channel I am not in is not revealed');
select test.ok(api.message_alert('MSG-NOPE') is null, 'an unknown message gives nothing');
reset role;

select set_config('request.jwt.claims', :'rec', false);
set role authenticated;
select test.ok(api.message_alert(:'hid') is null, 'a hidden message does not pop up');
select test.ok(api.message_alert(:'old') is null, 'an old message does not pop up');
reset role;

select set_config('request.jwt.claims', '', false);
set role authenticated;
select test.expect_error(format($q$select api.message_alert(%L)$q$, :'ann'), 'NOT_AN_ACTIVE_MEMBER');
reset role;
set role anon;
select test.expect_error(format($q$select api.message_alert(%L)$q$, :'ann'), 'permission denied');
reset role;

-- Nothing about pushes changes: an announcement still raises one notification per member,
-- never one for the sender, and never with the message text.
select test.ok((select count(*) from public.notifications where related_record_id = 'announce' and recipient_member_id = 'PK-AL-HR') = 0,
               'the sender is never notified of their own announcement');
select test.ok(not exists (select 1 from public.notifications where related_record_id = 'announce'
                             and (title like '%Saturday%' or body like '%Saturday%')), 'notifications never carry the message text');
