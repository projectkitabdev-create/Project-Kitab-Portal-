-- =============================================================================
-- Migration 20261217000100: quote, forward, delete for everyone, any-emoji reactions,
-- pinned conversations, conversation description. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mq_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mq_div', 'mq_a', 'Department A', 'active'), ('mq_div', 'mq_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95019501-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'q' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95019501-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MQ-A1', 'regular_member', 'tier_1', 'mq_a'), (2, 'PK-MQ-A2', 'regular_member', 'tier_2', 'mq_a'),
             (3, 'PK-MQ-MGR', 'appointed_role', null, 'mq_a'), (4, 'PK-MQ-HR', 'appointed_role', null, 'mq_b'),
             (5, 'PK-MQ-B1', 'regular_member', 'tier_2', 'mq_b'), (6, 'PK-MQ-MGB', 'appointed_role', null, 'mq_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MQ-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MQ-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MQ-MGR', 'department_manager', 'mq_a'), ('PK-MQ-HR', 'hr_admin', null), ('PK-MQ-MGB', 'department_manager', 'mq_b');

\set a1  '{"sub":"95019501-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95019501-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95019501-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95019501-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95019501-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95019501-0000-0000-0000-000000000006"}'

select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.send_message('dep:mq_a', 'A first synthetic message.') ->> 'messageId' as first \gset
reset role;

-- ---------------------------------------------------------------- quote
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.send_quote('dep:mq_a', 'Replying to you.', :'first') ->> 'messageId' as reply \gset
select test.ok((api.channel_messages('dep:mq_a') -> 'messages' -> 1 -> 'quote' ->> 'text') = 'A first synthetic message.', 'quote carries the quoted text');
select test.ok((api.channel_messages('dep:mq_a') -> 'messages' -> 1 -> 'mentions') ? 'PK-MQ-A1', 'the quoted author is mentioned');
select test.expect_error($q$select api.send_quote('dep:mq_a', 'x', 'MSG-NOPE')$q$, 'QUOTE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error(format($q$select api.send_quote('dep:mq_b', 'x', %L)$q$, :'first'), 'QUOTE_NOT_FOUND');

-- ---------------------------------------------------------------- forward
select test.expect_error(format($q$select api.forward_message(%L, 'dep:mq_b')$q$, :'first'), 'MESSAGE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.forward_message(:'first', 'dep:mq_a') ->> 'messageId' as fwd \gset
select test.ok((select forwarded from public.messages where message_id = :'fwd'), 'forwarded copy is marked');
select test.expect_error(format($q$select api.forward_message(%L, 'dep:mq_b')$q$, :'first'), 'CHANNEL_NOT_FOUND');
select test.expect_error(format($q$select api.forward_message(%L, 'dep:mq_a', array['PK-MQ-A2/x.jpg'])$q$, :'first'), 'IMAGE_NOT_UPLOADED');

-- ---------------------------------------------------------------- reactions: any emoji, never text
select api.toggle_reaction(:'first', '🦒');
select api.toggle_reaction(:'first', '👍🏽');
select api.toggle_reaction(:'first', '🇮🇳');
select test.ok((select count(*) from public.message_reactions where message_id = :'first') = 3, 'any emoji is accepted');
select test.expect_error(format($q$select api.toggle_reaction(%L, 'hello')$q$, :'first'), 'REACTION_INVALID');
select test.expect_error(format($q$select api.toggle_reaction(%L, '7')$q$, :'first'), 'REACTION_INVALID');
select test.expect_error(format($q$select api.toggle_reaction(%L, 'अ')$q$, :'first'), 'REACTION_INVALID');

-- ---------------------------------------------------------------- delete for everyone
select test.expect_error(format($q$select api.delete_message(%L)$q$, :'first'), 'MESSAGE_DELETE_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error(format($q$select api.delete_message(%L)$q$, :'first'), 'MESSAGE_DELETE_NOT_ALLOWED');
reset role;
update public.messages set created_at = now() - interval '30 days' where message_id = :'first';
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.delete_message(:'first');
select test.ok((select body from public.messages where message_id = :'first') = 'Message deleted', 'the row keeps no text, even after 30 days');
select test.ok(not exists (select 1 from public.message_hidden where message_id = :'first'), 'the author cannot read the kept text');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok((api.channel_messages('dep:mq_a') -> 'messages' -> 0 ->> 'text') is null, 'other members get no text');
select test.ok((api.channel_messages('dep:mq_a') -> 'messages' -> 0 ->> 'deleted')::boolean, 'marked deleted');
select test.expect_error(format($q$select api.forward_message(%L, 'dep:mq_a')$q$, :'first'), 'MESSAGE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select body from public.message_hidden where message_id = :'first') = 'A first synthetic message.', 'HR reads the kept text');
reset role;

-- ---------------------------------------------------------------- pinned conversations
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.set_channel_pinned('dep:mq_a', true);
select test.ok((select pinned_at from public.channel_settings where channel_id = 'dep:mq_a') is not null, 'conversation pinned');
select api.set_channel_pinned('dep:mq_a', false);
select test.ok((select pinned_at from public.channel_settings where channel_id = 'dep:mq_a') is null, 'and unpinned');
select test.expect_error($q$select api.set_channel_pinned('dep:mq_b', true)$q$, 'CHANNEL_NOT_FOUND');

-- ---------------------------------------------------------------- description and icon
select test.expect_error($q$select api.set_channel_info('dep:mq_a', 'Hi', '📚')$q$, 'CHANNEL_EDIT_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.set_channel_info('dep:mq_a', 'Synthetic description', '📚');
select test.ok((select description || icon from public.channels where channel_id = 'dep:mq_a') = 'Synthetic description📚', 'moderator sets description and icon');
select test.expect_error($q$select api.set_channel_info('dep:mq_a', 'x', 'abc')$q$, 'REACTION_INVALID');
select test.expect_error(format($q$select api.set_channel_info('dep:mq_a', %L)$q$, repeat('a', 301)), 'CHANNEL_DESCRIPTION_TOO_LONG');
reset role;
