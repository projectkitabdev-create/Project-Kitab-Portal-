-- =============================================================================
-- Migration 20261217000400: rules, slow mode, role mentions, scheduled send, polls, events.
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
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error($q$select api.set_channel_rules('dep:mc_a', 'moderators', 'default', 'default', 5)$q$, 'CHANNEL_RULE_INVALID');
select api.set_channel_rules('dep:mc_a', 'moderators', 'moderators', 'moderators', 0);
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.send_message('dep:mc_a', 'No')$q$, 'CHANNEL_POST_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.set_channel_rules('dep:mc_a', 'default', 'default', 'default', 600);
select api.send_message('dep:mc_a', 'Moderators are not slowed');
select api.send_message('dep:mc_a', 'Twice');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.send_message('dep:mc_a', 'First in ten minutes');
select test.expect_error($q$select api.send_message('dep:mc_a', 'Too soon')$q$, 'SLOW_MODE');
reset role;
update public.channels set slow_seconds = 0;

-- ---------------------------------------------------------------- role mentions
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select api.send_message('dep:mc_a', '@Volunteer please come', array['role:volunteer']) ->> 'messageId' as rm \gset
reset role;
select test.ok((select 'PK-MC-A2' = any (mentions) and not ('PK-MC-B1' = any (mentions)) from public.messages where message_id = :'rm'), 'a role mention reaches that role in this department');

-- ---------------------------------------------------------------- scheduled send
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.schedule_message('dep:mc_a', 'Later', now() - interval '1 minute')$q$, 'SCHEDULE_TIME_INVALID');
select test.expect_error($q$select api.schedule_message('dep:mc_a', 'Later', now() + interval '31 days')$q$, 'SCHEDULE_TIME_INVALID');
select api.schedule_message('dep:mc_a', 'Synthetic scheduled words', now() + interval '1 day') ->> 'scheduledId' as sch \gset
select api.schedule_message('dep:mc_a', 'Synthetic words that will fail', now() + interval '1 day') ->> 'scheduledId' as bad \gset
select api.schedule_message('dep:mc_a', 'Synthetic scheduled words, edited', now() + interval '2 days', '{}', :'sch');
select test.ok((select count(*) from public.scheduled_messages) = 2, 'my scheduled messages are listed');
select test.expect_error($q$select app.send_due_scheduled()$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.ok((select count(*) from public.scheduled_messages) = 0, 'RLS: nobody else sees them');
select test.expect_error(format($q$select api.cancel_scheduled(%L)$q$, :'sch'), 'SCHEDULE_NOT_FOUND');
reset role;
update public.scheduled_messages set send_at = now() where scheduled_id = :'sch';
select set_config('request.jwt.claims', '', false);
select test.ok(app.send_due_scheduled() = 1, 'a due message is sent');
select test.ok((select author_member_id from public.messages where body = 'Synthetic scheduled words, edited') = 'PK-MC-A2', 'as its author');
update public.channels set post_rule = 'moderators' where channel_id = 'dep:mc_a';
update public.scheduled_messages set send_at = now() where scheduled_id = :'bad';
select test.ok(app.send_due_scheduled() = 0, 'the rules are checked again at send time');
select test.ok((select failed_reason = 'CHANNEL_POST_NOT_ALLOWED' from public.scheduled_messages where scheduled_id = :'bad'), 'and the reason is kept');
update public.channels set post_rule = 'default';

-- ---------------------------------------------------------------- polls
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.create_poll('dep:mc_a', 'Which day?', array['Saturday'])$q$, 'POLL_OPTIONS_INVALID');
select api.create_poll('dep:mc_a', 'Which day?', array['Saturday', 'Sunday']) ->> 'messageId' as poll \gset
select test.expect_error(format($q$select api.vote_poll(%L, array[1, 2])$q$, :'poll'), 'POLL_OPTIONS_INVALID');
select test.expect_error(format($q$select api.vote_poll(%L, array[3])$q$, :'poll'), 'POLL_OPTIONS_INVALID');
select api.vote_poll(:'poll', array[1]);
select api.vote_poll(:'poll', array[2]);
select test.ok((select jsonb_array_length(e -> 'poll' -> 'options' -> 1 -> 'voters') = 1 and jsonb_array_length(e -> 'poll' -> 'options' -> 0 -> 'voters') = 0 and not (e ->> 'canEdit')::boolean
                  from jsonb_array_elements(api.channel_messages('dep:mc_a') -> 'messages') e where e ->> 'messageId' = :'poll'), 'one vote, moved; the question cannot be edited');
select test.expect_error(format($q$select api.edit_message(%L, 'Other')$q$, :'poll'), 'MESSAGE_EDIT_NOT_ALLOWED');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error(format($q$select api.vote_poll(%L, array[1])$q$, :'poll'), 'MESSAGE_NOT_FOUND');
reset role;

-- ---------------------------------------------------------------- events
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error($q$select api.create_chat_event('dep:mc_a', 'Past', now() - interval '1 day')$q$, 'EVENT_DETAILS_INVALID');
select api.create_chat_event('dep:mc_a', 'Synthetic planning meet', now() + interval '2 days', null, 'Room 1') ->> 'messageId' as ev \gset
select api.rsvp_chat_event(:'ev', 'going');
select test.expect_error(format($q$select api.rsvp_chat_event(%L, 'yes')$q$, :'ev'), 'EVENT_DETAILS_INVALID');
select api.reset_calendar_feed() ->> 'token' as tok \gset
reset role;
select test.ok(position('SUMMARY:Synthetic planning meet' in api.calendar_feed(:'tok')) > 0, 'a Going event is in my calendar');
set role authenticated;
select api.delete_message(:'ev');
reset role;
select test.ok(position('Synthetic planning meet' in api.calendar_feed(:'tok')) = 0, 'and leaves it when deleted');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error(format($q$select api.rsvp_chat_event(%L, 'going')$q$, :'ev'), 'MESSAGE_NOT_FOUND');
reset role;
