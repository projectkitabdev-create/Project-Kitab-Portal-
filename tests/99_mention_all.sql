-- =============================================================================
-- Migration 7000: @all mentions everyone in the conversation.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mal_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mal_div', 'mal_a', 'Department A', 'active'), ('mal_div', 'mal_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('70007000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'a' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('70007000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'a' || n || '@example.org',
       'regular_member', 'active', 'tier_1', d
from (values (1, 'PK-AL-A1', 'mal_a'), (2, 'PK-AL-A2', 'mal_a'), (3, 'PK-AL-A3', 'mal_a'), (4, 'PK-AL-B1', 'mal_b')) v(n, m, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-AL-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-AL-%';

\set a1 '{"sub":"70007000-0000-0000-0000-000000000001"}'
\set a2 '{"sub":"70007000-0000-0000-0000-000000000002"}'
\set a3 '{"sub":"70007000-0000-0000-0000-000000000003"}'

-- A3 chose Nothing for the conversation: still marked, never notified.
select set_config('request.jwt.claims', :'a3', false);
set role authenticated;
select api.set_channel_notify('dep:mal_a', 'none');
reset role;

select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select (api.send_message('dep:mal_a', '@all the room is booked', '{all}') ->> 'messageId') as msg \gset
reset role;
select test.ok((select mentions = '{PK-AL-A2,PK-AL-A3}' from public.messages where message_id = :'msg'),
               '@all mentions everyone in the conversation except the author, and nobody outside it');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-AL-A2' and event_type = 'message.mention'
                         and body not like '%booked%' and title not like '%booked%'),
               'members are told they were mentioned, without the text');
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-AL-A3' and event_type = 'message.mention'),
               'a member who chose Nothing is not notified');
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-AL-B1' and event_type = 'message.mention'),
               'a member of another department is not notified');

select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok((select (m ->> 'mentionsMe')::boolean from jsonb_array_elements(api.channel_messages('dep:mal_a') -> 'messages') m
                 where m ->> 'messageId' = :'msg'), 'the message shows as a mention for each member');
-- Named mentions still work and still drop people outside the conversation.
select (api.send_message('dep:mal_a', 'over to you', '{PK-AL-A1,PK-AL-B1}') ->> 'messageId') as named \gset
reset role;
select test.ok((select mentions = '{PK-AL-A1}' from public.messages where message_id = :'named'),
               'named mentions keep only people in the conversation');

-- Six @all an hour, then RATE_LIMITED.
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.send_message('dep:mal_a', '@all ' || n, '{all}') from generate_series(1, 5) n;
select test.expect_error($q$select api.send_message('dep:mal_a', '@all once more', '{all}')$q$, 'RATE_LIMITED');
reset role;
