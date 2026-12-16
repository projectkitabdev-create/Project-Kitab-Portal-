-- =============================================================================
-- Migration 9400: "Flag to a manager". SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mf_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mf_div', 'mf_a', 'Department A', 'active'), ('mf_div', 'mf_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('94009400-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'f' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('94009400-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MF-A1', 'regular_member', 'tier_1', 'mf_a'), (2, 'PK-MF-A2', 'regular_member', 'tier_2', 'mf_a'),
             (3, 'PK-MF-MGR', 'appointed_role', null, 'mf_a'), (4, 'PK-MF-HR', 'appointed_role', null, 'mf_b'),
             (5, 'PK-MF-B1', 'regular_member', 'tier_2', 'mf_b'), (6, 'PK-MF-MGB', 'appointed_role', null, 'mf_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MF-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MF-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MF-MGR', 'department_manager', 'mf_a'), ('PK-MF-HR', 'hr_admin', null), ('PK-MF-MGB', 'department_manager', 'mf_b');

\set a1  '{"sub":"94009400-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"94009400-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"94009400-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"94009400-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"94009400-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"94009400-0000-0000-0000-000000000006"}'

select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.send_message('dep:mf_a', 'A rude synthetic message.') ->> 'messageId' as bad \gset
select api.send_message('dep:mf_a', 'A second synthetic message.') ->> 'messageId' as other \gset
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.send_message('dep:mf_a', 'A manager message.') ->> 'messageId' as mgrmsg \gset
reset role;

-- ---------------------------------------------------------------- flagging: blocked cases
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.expect_error(format($q$select api.flag_message(%L, 'Not okay')$q$, :'bad'), 'FLAG_OWN_MESSAGE');
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error(format($q$select api.flag_message(%L, 'Not okay')$q$, :'bad'), 'MESSAGE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error(format($q$select api.flag_message(%L, 'Not okay')$q$, :'bad'), 'FLAG_USE_HIDE');
reset role;
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error(format($q$select api.flag_message(%L, 'no')$q$, :'bad'), 'FLAG_REASON_REQUIRED');
select test.expect_error($q$select api.flag_message('MSG-NOPE', 'Not okay')$q$, 'MESSAGE_NOT_FOUND');

-- ---------------------------------------------------------------- flagging: allowed
select test.ok(api.flag_message(:'bad', 'Rude to a newcomer') ->> 'ok' = 'true', 'a member flags a message in their conversation');
select test.expect_error(format($q$select api.flag_message(%L, 'Still rude')$q$, :'bad'), 'FLAG_ALREADY_SENT');
select test.ok(api.flag_message(:'mgrmsg', 'Wrong date given') ->> 'ok' = 'true', 'a manager''s message can be flagged too');
select test.ok((api.message_flag_queue() ->> 'canReview')::boolean = false, 'a member does not get the review queue');
select test.ok(jsonb_array_length(api.message_flag_queue() -> 'messages') = 0, 'and sees no flags in it');
select test.ok((select count(*) from public.message_flags) = 2, 'RLS: the member reads their own flags');
reset role;

select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok((select count(*) from public.message_flags) = 0, 'RLS: the author cannot read flags on their message');
select test.ok(api.channel_messages('dep:mf_a')::text not like '%Rude to a newcomer%', 'the conversation is not told');
reset role;

select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-MF-MGR' and event_type = 'message.flagged'
                         and body like 'Synthetic PK-MF-A1 flagged it: Rude to a newcomer%'), 'the moderator is told, with the flagger''s name');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-MF-HR' and event_type = 'message.flagged'),
               'HR is told');
select test.ok(not exists (select 1 from public.notifications where event_type = 'message.flagged'
                             and recipient_member_id in ('PK-MF-A1', 'PK-MF-A2', 'PK-MF-B1', 'PK-MF-MGB')),
               'nobody else is told: not the flagger, the author, other members or another department''s manager');
select test.ok((select count(*) from public.notifications where event_type = 'message.flagged' and recipient_member_id = 'PK-MF-MGR') = 1,
               'the manager is not told about the flag on their own message');
select test.ok(exists (select 1 from public.audit_log where event_type = 'message.flagged' and target_id = :'bad'), 'the flag is in the audit log');

-- ---------------------------------------------------------------- the review queue
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.ok((api.message_flag_queue() ->> 'canReview')::boolean, 'the department manager reviews flags');
select test.ok((select q ->> 'messageId' = :'bad' and q -> 'flags' -> 0 ->> 'by' = 'Synthetic PK-MF-A1'
                       and q -> 'flags' -> 0 ->> 'reason' = 'Rude to a newcomer'
                  from jsonb_array_elements(api.message_flag_queue() -> 'messages') q where q ->> 'messageId' = :'bad'),
               'the queue shows the message, who flagged it and why');
select test.expect_error(format($q$select api.resolve_message_flags(%L, 'hidden')$q$, :'bad'), 'FLAG_NOT_HIDDEN');
select test.expect_error(format($q$select api.resolve_message_flags(%L, 'deleted')$q$, :'bad'), 'FLAG_OUTCOME_INVALID');
select test.expect_error(format($q$select api.resolve_message_flags(%L, 'kept')$q$, :'other'), 'FLAG_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', :'mgb', false);
set role authenticated;
select test.ok(jsonb_array_length(api.message_flag_queue() -> 'messages') = 0, 'another department''s manager sees none of these flags');
select test.expect_error(format($q$select api.resolve_message_flags(%L, 'kept')$q$, :'bad'), 'FLAG_NOT_FOUND');
select test.ok((select count(*) from public.message_flags) = 0, 'RLS: nor can they read them');
reset role;

select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error(format($q$select api.resolve_message_flags(%L, 'kept')$q$, :'bad'), 'FLAG_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.hide_message(:'bad', 'Rude to a newcomer');
select test.ok((api.resolve_message_flags(:'bad', 'hidden') ->> 'closed')::int = 1, 'hiding then closing resolves the flag');
select test.ok(not exists (select 1 from jsonb_array_elements(api.message_flag_queue() -> 'messages') q where q ->> 'messageId' = :'bad'),
               'a resolved message leaves the queue');
reset role;

select set_config('request.jwt.claims', :'hr', false);
set role authenticated;
select test.ok((select count(*) from jsonb_array_elements(api.message_flag_queue() -> 'messages')) = 1, 'HR sees the flag on the manager''s message');
select test.ok((api.resolve_message_flags(:'mgrmsg', 'kept') ->> 'closed')::int = 1, 'HR keeps it');
reset role;

select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error(format($q$select api.flag_message(%L, 'Rude again')$q$, :'bad'), 'MESSAGE_NOT_FOUND');
select test.ok(api.flag_message(:'mgrmsg', 'Date is still wrong') ->> 'ok' = 'true', 'a kept message can be flagged again');
reset role;
select test.ok(exists (select 1 from public.message_flags where message_id = :'bad' and outcome = 'hidden' and resolved_by = 'PK-MF-MGR'),
               'the outcome and who decided are kept');
select test.ok(exists (select 1 from public.audit_log where event_type = 'message.flags_resolved' and target_id = :'mgrmsg'),
               'closing flags is in the audit log');
