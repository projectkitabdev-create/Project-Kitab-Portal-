-- =============================================================================
-- Migration 6000: messaging, phase 1. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('msg_div', 'Synthetic division'), ('msg_other', 'Other division');
insert into public.departments (division_id, department_id, name, status) values
  ('msg_div', 'msg_a', 'Department A', 'active'), ('msg_other', 'msg_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('60006000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'm' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 7) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('60006000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'm' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MS-T1', 'regular_member', 'tier_1', 'msg_a'), (2, 'PK-MS-T3', 'regular_member', 'tier_3', 'msg_a'),
             (3, 'PK-MS-MGR', 'appointed_role', null, 'msg_a'), (4, 'PK-MS-HR', 'appointed_role', null, 'msg_b'),
             (5, 'PK-MS-CNL', 'appointed_role', null, 'msg_b'), (6, 'PK-MS-OUT', 'regular_member', 'tier_2', 'msg_b'),
             (7, 'PK-MS-IO', 'appointed_role', null, 'msg_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MS-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MS-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MS-MGR', 'department_manager', 'msg_a'), ('PK-MS-HR', 'hr_admin', null),
  ('PK-MS-CNL', 'executive_council', null), ('PK-MS-IO', 'integrated_operations', null);

-- Drives: one this weekend (open), one next month (not open yet), one that ended 5 days ago (read-only).
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, status, closed_at, created_by_member_id) values
  ('DRV-MSG-SOON', 'msg_a', 'Story hour', 'Synthetic library', now() + interval '1 day', now() + interval '1 day 3 hours', 'PK-MS-MGR', 'open', null, 'PK-MS-MGR'),
  ('DRV-MSG-LATER', 'msg_a', 'Reading camp', 'Synthetic school', now() + interval '30 days', now() + interval '30 days 3 hours', 'PK-MS-MGR', 'open', null, 'PK-MS-MGR'),
  ('DRV-MSG-PAST', 'msg_a', 'Book sort', 'Synthetic hall', now() - interval '5 days 3 hours', now() - interval '5 days', 'PK-MS-MGR', 'completed', now() - interval '5 days', 'PK-MS-MGR');
insert into public.drive_rsvps (drive_id, member_id, status) values
  ('DRV-MSG-SOON', 'PK-MS-T1', 'going'), ('DRV-MSG-PAST', 'PK-MS-T1', 'going');

select test.ok((select count(*) from public.channels where channel_id in ('dep:msg_a', 'dep:msg_b', 'div:msg_div', 'drv:DRV-MSG-SOON')) = 4,
               'channels are created for new departments, divisions and drives');

\set t1  '{"sub":"60006000-0000-0000-0000-000000000001"}'
\set t3  '{"sub":"60006000-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"60006000-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"60006000-0000-0000-0000-000000000004"}'
\set cnl '{"sub":"60006000-0000-0000-0000-000000000005"}'
\set out '{"sub":"60006000-0000-0000-0000-000000000006"}'
\set io  '{"sub":"60006000-0000-0000-0000-000000000007"}'

-- ---------------------------------------------------------------- who is in which channel
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c)
                 @> '["announce", "dep:msg_a", "drv:DRV-MSG-SOON"]', 'Tier 1 sees Announcements, their department and the drive they are going to');
select test.ok(not (select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c)
                 ?| array['dep:msg_b', 'drv:DRV-MSG-LATER', 'grp:mentors', 'grp:hr', 'div:msg_div'],
               'Tier 1 does not see another department, a drive not open yet, mentors, HR or the division');
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c) ? 'drv:DRV-MSG-PAST',
               'a drive that ended 5 days ago is still listed, read-only');
select test.expect_error($q$select api.channel_messages('dep:msg_b')$q$, 'CHANNEL_NOT_FOUND');
select test.expect_error($q$select api.channel_messages('drv:DRV-MSG-LATER')$q$, 'CHANNEL_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c) ? 'grp:mentors', 'Tier 3 is in the mentors channel');
select test.ok(not (select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c) ? 'drv:DRV-MSG-SOON', 'not going: no drive channel');
reset role;

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c)
                 @> '["dep:msg_a", "div:msg_div", "grp:mentors", "drv:DRV-MSG-SOON"]', 'a manager sees their division, the mentors channel and their drives');
reset role;

select set_config('request.jwt.claims', :'io', false);
set role authenticated;
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c)
                 @> '["drv:DRV-MSG-SOON", "grp:operations"]', 'Integrated Operations sees every open drive channel');
reset role;

select set_config('request.jwt.claims', :'cnl', false);
set role authenticated;
select test.ok((select jsonb_agg(c ->> 'channelId') from jsonb_array_elements(api.my_channels()) c)
                 @> '["grp:board", "grp:campaigns"]', 'the Council is in the board and campaigns leadership channels');
reset role;

-- ---------------------------------------------------------------- posting
select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select (api.send_message('dep:msg_a', 'Synthetic hello to the team', array['PK-MS-T3', 'PK-MS-OUT']) ->> 'messageId') as m1 \gset
select test.ok((select (m -> 'mentions') = '["PK-MS-T3"]'::jsonb from jsonb_array_elements(api.channel_messages('dep:msg_a') -> 'messages') m
                 where m ->> 'messageId' = :'m1'), 'mentions keep only people in the channel');
select test.expect_error($q$select api.send_message('dep:msg_b', 'Not my team')$q$, 'CHANNEL_NOT_FOUND');
select test.expect_error($q$select api.send_message('announce', 'Only leadership posts here')$q$, 'CHANNEL_POST_NOT_ALLOWED');
select test.expect_error($q$select api.send_message('drv:DRV-MSG-PAST', 'Too late')$q$, 'CHANNEL_READ_ONLY');
select test.expect_error($q$select api.send_message('dep:msg_a', '   ')$q$, 'MESSAGE_REQUIRED');
select test.expect_error($q$select api.set_channel_notify('dep:msg_a', 'loud')$q$, 'NOTIFY_LEVEL_INVALID');
select test.expect_error($q$delete from public.messages$q$, 'permission denied');
select test.expect_error($q$update public.messages set body = 'changed'$q$, 'permission denied');
select test.expect_error($q$insert into public.messages (message_id, channel_id, author_member_id, body) values ('X', 'dep:msg_a', 'PK-MS-T1', 'direct')$q$, 'permission denied');
reset role;

select test.ok((select count(*) = 1 from public.notifications where recipient_member_id = 'PK-MS-T3' and event_type = 'message.mention'
                 and body not like '%Synthetic hello%'), 'a mention notifies, without the message text');
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-MS-OUT' and module = 'messages'),
               'someone outside the channel gets nothing, even when named');

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((api.send_message('announce', 'Synthetic announcement') ->> 'ok')::boolean, 'HR posts in Announcements');
reset role;

-- ---------------------------------------------------------------- "every message" channels, read state
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.send_message('drv:DRV-MSG-SOON', 'Gate opens at 9:45');
select api.send_message('drv:DRV-MSG-SOON', 'Bring the story cards');
reset role;
select test.ok((select count(*) = 1 from public.notifications where recipient_member_id = 'PK-MS-T1'
                 and related_record_id = 'drv:DRV-MSG-SOON' and not is_read), 'two drive messages raise one unread notification, not two');

select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok((select (c ->> 'unread')::int = 2 from jsonb_array_elements(api.my_channels()) c where c ->> 'channelId' = 'drv:DRV-MSG-SOON'),
               'the drive channel shows 2 unread');
select test.ok(exists (select 1 from public.messages where channel_id = 'drv:DRV-MSG-SOON'), 'RLS: a member reads the drive messages directly');
select api.mark_channel_read('drv:DRV-MSG-SOON');
select test.ok((select (c ->> 'unread')::int = 0 from jsonb_array_elements(api.my_channels()) c where c ->> 'channelId' = 'drv:DRV-MSG-SOON'),
               'opening the channel clears its unread count');
select api.set_channel_notify('drv:DRV-MSG-SOON', 'none');
reset role;
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-MS-T1'
                            and related_record_id = 'drv:DRV-MSG-SOON' and not is_read), 'and its Inbox notification');

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.send_message('drv:DRV-MSG-SOON', 'One more thing', array['PK-MS-T1']);
reset role;
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-MS-T1'
                            and related_record_id = 'drv:DRV-MSG-SOON' and not is_read), 'Nothing means nothing, even for a mention');

-- ---------------------------------------------------------------- RLS for outsiders
select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.ok(not exists (select 1 from public.messages where channel_id in ('dep:msg_a', 'drv:DRV-MSG-SOON')),
               'RLS: an outsider cannot read another department''s or drive''s messages');
select test.ok(exists (select 1 from public.messages where channel_id = 'announce'), 'RLS: everyone reads Announcements');
select test.expect_error($q$select api.channel_people('dep:msg_a')$q$, 'CHANNEL_NOT_FOUND');
reset role;

-- A member who leaves a department loses its channel at once.
delete from public.member_departments where member_id = 'PK-MS-T3' and department_id = 'msg_a';
select set_config('request.jwt.claims', :'t3', false);
set role authenticated;
select test.ok(not exists (select 1 from public.messages where channel_id = 'dep:msg_a'), 'leaving the department removes access to its channel');
reset role;

select set_config('request.jwt.claims', :'t1', false);
set role authenticated;
select test.ok(jsonb_array_length(api.channel_people('dep:msg_a')) = 5, 'channel people are the current members (T1, the manager and the organisation leads)');
reset role;
