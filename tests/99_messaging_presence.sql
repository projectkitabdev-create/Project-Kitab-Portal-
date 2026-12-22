-- =============================================================================
-- Migration 20261219000100: presence, typing, @here, read ticks, status, profile card.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mc_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mc_div', 'mc_a', 'Department A', 'active'), ('mc_div', 'mc_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MC-A1', 'regular_member', 'tier_1', 'mc_a'), (2, 'PK-MC-A2', 'regular_member', 'tier_2', 'mc_a'),
             (3, 'PK-MC-MGR', 'appointed_role', null, 'mc_a'), (4, 'PK-MC-HR', 'appointed_role', null, 'mc_b'),
             (5, 'PK-MC-B1', 'regular_member', 'tier_2', 'mc_b'), (6, 'PK-MC-MGB', 'appointed_role', null, 'mc_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MC-MGR', 'department_manager', 'mc_a'), ('PK-MC-HR', 'hr_admin', null), ('PK-MC-MGB', 'department_manager', 'mc_b');

\set a1  '{"sub":"95049504-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95049504-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95049504-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95049504-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95049504-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95049504-0000-0000-0000-000000000006"}'

-- A1 runs the department (lead); A2 is a tier 1 volunteer; B1 is outside it.
update public.members set tier = 'tier_1' where member_id = 'PK-MC-A2';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MC-A1', 'department_director', 'mc_a')
  on conflict do nothing;
update public.member_departments set department_role = 'lead' where member_id = 'PK-MC-A1' and department_id = 'mc_a';
update public.member_departments set department_role = 'volunteer' where member_id = 'PK-MC-A2' and department_id = 'mc_a';

-- ---------------------------------------------------------------- rules
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.set_channel_rules('dep:mc_a', 'moderators', 'default', 'default', 0)$q$, 'CHANNEL_EDIT_NOT_ALLOWED');

-- ---------------------------------------------------------------- beats and typing
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.presence_ping('dep:mc_a');
select test.expect_error($q$select * from public.member_presence$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.channel_presence('dep:mc_a') as pres \gset
reset role;
select test.ok((select (p ->> 'online')::boolean and (p ->> 'typing')::boolean
                  from jsonb_array_elements(:'pres'::jsonb -> 'people') p where p ->> 'memberId' = 'PK-MC-A2'), 'online and typing are seen by the conversation');
-- Outsiders learn nothing about this conversation, and cannot mark themselves typing in it.
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error($q$select api.channel_presence('dep:mc_a')$q$, 'CHANNEL_NOT_FOUND');
select api.presence_ping('dep:mc_a');
reset role;
select test.ok((select typing_channel is null from public.member_presence where member_id = 'PK-MC-B1'), 'no typing in a conversation you are not in');

-- ---------------------------------------------------------------- status
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.set_status(repeat('x', 61))$q$, 'STATUS_INVALID');
select test.expect_error($q$select api.set_status('Busy', 1)$q$, 'STATUS_INVALID');
select api.set_status('At the library', 60);
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok(api.member_profile_card('PK-MC-A2') ->> 'status' = 'At the library', 'the card shows the status');
select test.ok((api.member_profile_card('PK-MC-A2') ->> 'mine')::boolean is false, 'not my own card');
select test.ok((api.member_profile_card('PK-MC-A1') ->> 'mine')::boolean and api.member_profile_card('PK-MC-A2') ->> 'cardStyle' = 'sun_halo', 'my own card, with a design');
select test.expect_error($q$select api.member_profile_card('PK-MC-NOBODY')$q$, 'MEMBER_NOT_FOUND');
reset role;
update public.member_presence set status_until = now() - interval '1 minute' where member_id = 'PK-MC-A2';
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok(api.member_profile_card('PK-MC-A2') ->> 'status' is null, 'an expired status is gone');

-- ---------------------------------------------------------------- read ticks
select api.send_message('dep:mc_a', 'Read me') ->> 'messageId' as msg \gset
select test.ok(api.channel_presence('dep:mc_a') ->> 'readTo' is null, 'one tick until everyone has read');
select test.ok(api.message_reads(:'msg') -> 'read' = '[]'::jsonb, 'nobody has read it yet');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error(format('select api.message_reads(%L)', :'msg'), 'MESSAGE_NOT_FOUND');
reset role;
insert into public.channel_settings (member_id, channel_id, last_read_at)
select m.member_id, 'dep:mc_a', now() + interval '1 second' from public.members m
 where m.member_id <> 'PK-MC-A1' and app.is_channel_member(m.member_id, 'dep:mc_a')
on conflict (member_id, channel_id) do update set last_read_at = excluded.last_read_at;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok((api.channel_presence('dep:mc_a') ->> 'readTo') is not null, 'two ticks once everyone has read');
select test.ok(api.message_reads(:'msg') -> 'notYet' = '[]'::jsonb and api.message_reads(:'msg') -> 'read' ? 'Synthetic PK-MC-A2', 'the author sees who read it');

-- ---------------------------------------------------------------- @here
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.send_message('dep:mc_a', '@here now', array['here']) ->> 'messageId' as h1 \gset
reset role;
select test.ok((select 'PK-MC-A2' = any (mentions) and not ('PK-MC-HR' = any (mentions)) from public.messages where message_id = :'h1'),
  '@here reaches only the members online');
-- A tier 1 volunteer cannot use it.
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.presence_ping();
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.send_message('dep:mc_a', '@here too', array['here']) ->> 'messageId' as h2 \gset
reset role;
select test.ok((select mentions = '{}' from public.messages where message_id = :'h2'), '@here from Tier 1 mentions nobody');
