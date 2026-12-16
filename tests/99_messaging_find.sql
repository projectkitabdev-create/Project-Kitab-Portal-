-- =============================================================================
-- Migration 20261217000200: search, saved, mentions, gallery, anchors.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('ms_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('ms_div', 'ms_a', 'Department A', 'active'), ('ms_div', 'ms_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95029502-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 's' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95029502-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MS-A1', 'regular_member', 'tier_1', 'ms_a'), (2, 'PK-MS-A2', 'regular_member', 'tier_2', 'ms_a'),
             (3, 'PK-MS-MGR', 'appointed_role', null, 'ms_a'), (4, 'PK-MS-HR', 'appointed_role', null, 'ms_b'),
             (5, 'PK-MS-B1', 'regular_member', 'tier_2', 'ms_b'), (6, 'PK-MS-MGB', 'appointed_role', null, 'ms_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MS-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MS-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MS-MGR', 'department_manager', 'ms_a'), ('PK-MS-HR', 'hr_admin', null), ('PK-MS-MGB', 'department_manager', 'ms_b');

\set a1  '{"sub":"95029502-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95029502-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95029502-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95029502-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95029502-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95029502-0000-0000-0000-000000000006"}'

select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.send_message('dep:ms_a', 'A synthetic zebra plan: https://example.org/plan 100% ready') ->> 'messageId' as z \gset
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.send_quote('dep:ms_a', 'Quoting the zebra.', :'z') ->> 'messageId' as q \gset
select api.send_message('dep:ms_a', 'A thread reply.', '{}', :'z') ->> 'messageId' as r \gset
reset role;

-- ---------------------------------------------------------------- search
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok(jsonb_array_length(api.search_messages('ZEBRA')) = 2, 'search finds both, ignoring case');
select test.ok(jsonb_array_length(api.search_messages('100%')) = 1, 'a percent sign is plain text');
select test.ok(jsonb_array_length(api.search_messages('__')) = 0, 'an underscore is plain text');
select test.expect_error($q$select api.search_messages('z')$q$, 'SEARCH_TOO_SHORT');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.ok(jsonb_array_length(api.search_messages('zebra')) = 0, 'another department finds nothing');
select test.ok(jsonb_array_length(api.search_messages('zebra', 'dep:ms_a')) = 0, 'even when naming the conversation');

-- ---------------------------------------------------------------- saved
select test.expect_error(format($q$select api.toggle_saved(%L)$q$, :'z'), 'MESSAGE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.toggle_saved(:'z');
select test.ok(jsonb_array_length(api.saved_messages()) = 1, 'saved message is listed');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok(jsonb_array_length(api.saved_messages()) = 0, 'saved lists are personal');
select test.ok(not exists (select 1 from public.message_saved), 'and so are the rows');

-- ---------------------------------------------------------------- mentions, replies, quotes
select test.ok(jsonb_array_length(api.my_mentions()) = 2, 'the quote and the thread reply reach the author');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.ok(jsonb_array_length(api.my_mentions()) = 0, 'nothing for an outsider');

-- ---------------------------------------------------------------- gallery and anchors
select test.expect_error($q$select api.channel_media('dep:ms_a')$q$, 'CHANNEL_NOT_FOUND');
select test.expect_error(format($q$select api.message_anchor('dep:ms_a', %L)$q$, :'z'), 'CHANNEL_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok(api.channel_media('dep:ms_a') -> 'links' -> 0 ->> 'url' = 'https://example.org/plan', 'the link is listed');
select test.ok(api.message_anchor('dep:ms_a', :'r') ->> 'messageId' = :'z', 'a reply anchors at its thread starter');
select test.ok(api.message_anchor('dep:ms_a', :'z') ->> 'before' is null, 'a recent message is on the latest page');
select test.ok(api.message_anchor('dep:ms_a', null, current_date - 1) ->> 'messageId' = :'z', 'a date opens its first message');
select test.expect_error($q$select api.message_anchor('dep:ms_a', null, current_date + 5)$q$, 'MESSAGE_NOT_FOUND');
reset role;
insert into public.messages (message_id, channel_id, author_member_id, body, created_at)
select 'MSG-SYNOLD' || n, 'dep:ms_a', 'PK-MS-A1', 'Synthetic filler ' || n, now() + n * interval '1 second' from generate_series(1, 40) n;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok(api.message_anchor('dep:ms_a', :'z') ->> 'before' is not null, 'an older message gets an anchor');
select test.ok((select count(*) from jsonb_array_elements(api.channel_messages('dep:ms_a', (api.message_anchor('dep:ms_a', :'z') ->> 'before')::timestamptz) -> 'messages') e
                 where e ->> 'messageId' = :'z') = 1, 'and that page holds it');

-- ---------------------------------------------------------------- hidden and deleted never appear
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.delete_message(:'z');
select test.ok(jsonb_array_length(api.search_messages('100%')) = 0, 'deleted text is not searchable');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok(jsonb_array_length(api.saved_messages()) = 0, 'nor listed as saved');
select test.ok(jsonb_array_length(api.channel_media('dep:ms_a') -> 'links') = 0, 'nor in the gallery');
reset role;
