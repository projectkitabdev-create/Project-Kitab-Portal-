-- =============================================================================
-- Migration 2200: issue tracker and escalation ladder (feature E).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('operations', 'Operations'), ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values
  ('operations', 'vm', 'Volunteer Management', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97979797-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'i' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-HEAD', '97979797-0000-0000-0000-000000000001', 'Synthetic VM Head',   'i1@example.org', 'appointed_role', 'active', null,     'vm', now()),
  ('PK-GDH',  '97979797-0000-0000-0000-000000000002', 'Synthetic GD Head',   'i2@example.org', 'appointed_role', 'active', null,     'gd', now()),
  ('PK-IO',   '97979797-0000-0000-0000-000000000003', 'Synthetic IO',        'i3@example.org', 'appointed_role', 'active', null,     'vm', now()),
  ('PK-EC',   '97979797-0000-0000-0000-000000000004', 'Synthetic Councillor','i4@example.org', 'appointed_role', 'active', null,     'vm', now()),
  ('PK-MT',   '97979797-0000-0000-0000-000000000005', 'Synthetic Trustee',   'i5@example.org', 'appointed_role', 'active', null,     'vm', now()),
  ('PK-HR',   '97979797-0000-0000-0000-000000000006', 'Synthetic HR',        'i6@example.org', 'appointed_role', 'active', null,     'vm', now()),
  ('PK-V1',   '97979797-0000-0000-0000-000000000007', 'Synthetic Volunteer', 'i7@example.org', 'regular_member', 'active', 'tier_1', 'vm', now()),
  ('PK-IOD',  '97979797-0000-0000-0000-000000000008', 'Synthetic IO Director','i8@example.org', 'appointed_role', 'active', null,     'vm', now());
insert into public.member_departments (member_id, department_id)
select m, 'vm' from unnest(array['PK-HEAD', 'PK-IO', 'PK-EC', 'PK-MT', 'PK-HR', 'PK-V1', 'PK-IOD']) m union all select 'PK-GDH', 'gd';
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-HEAD', 'PK-GDH', 'PK-IO', 'PK-EC', 'PK-MT', 'PK-HR', 'PK-V1', 'PK-IOD']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-HEAD', 'department_manager', 'vm'), ('PK-GDH', 'department_director', 'gd'), ('PK-IO', 'integrated_operations', null),
  ('PK-EC', 'executive_council', null), ('PK-MT', 'managing_trustee', null), ('PK-HR', 'hr_admin', null),
  -- The IO Director holds the Integrated Operations role and the director rung.
  ('PK-IOD', 'integrated_operations', null), ('PK-IOD', 'integrated_operations_director', null);

-- ================================================================ RAISING ==
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.expect_error($q$select api.raise_issue('vm', 'operations', 'Turnout was low', 'Only four volunteers came to the drive.')$q$, 'ISSUE_RAISE_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.raise_issue('vm', 'operations', 'Not my department', 'A head raising for another department.')$q$, 'ISSUE_RAISE_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.raise_issue('vm', 'gossip', 'Bad category', 'This category does not exist.')$q$, 'ISSUE_CATEGORY_INVALID');
select test.expect_error($q$select api.raise_issue('vm', 'operations', 'Hi', 'Too short a title for an issue.')$q$, 'ISSUE_TITLE_REQUIRED');
select test.expect_error($q$select api.raise_issue('vm', 'operations', 'Short details', 'short')$q$, 'ISSUE_DETAILS_REQUIRED');
select test.expect_error($q$select api.raise_issue('xx', 'operations', 'Unknown department', 'No such department exists.')$q$, 'ISSUE_DEPARTMENT_INVALID');
select test.expect_error($q$select api.raise_issue('vm', 'operations', 'Drive clash', 'Two drives booked at the same site.', true)$q$, 'ISSUE_NOT_FOR_BOARD');
-- Money may go straight to the board.
select (api.raise_issue('vm', 'money', 'Venue deposit dispute', 'The venue wants a deposit above the agreed amount.', true) ->> 'issueId') as money_id \gset
-- A people issue starts with the department head and also reaches HR.
select (api.raise_issue('vm', 'people', 'Conflict between two leads', 'Two sector leads disagree about drive roles.') ->> 'issueId') as people_id \gset
reset role;
select test.ok((select level = 'board' and went_direct_to_board from public.issues where issue_id = :'money_id'), 'a money issue goes straight to the board');
select test.ok((select count(*) = 2 from public.notifications where related_record_id = :'money_id' and event_type = 'issue.raised'
                and recipient_member_id in ('PK-EC', 'PK-MT')), 'the Executive Council and trustees are told');
select test.ok((select level = 'department' from public.issues where issue_id = :'people_id'), 'a people issue starts with the department head');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'people_id' and event_type = 'issue.people'
                and recipient_member_id = 'PK-HR'), 'HR hears about a people issue');

-- Integrated Operations raises an ordinary issue for VM: it starts with the VM head.
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000003"}', false);
set role authenticated;
select (api.raise_issue('vm', 'operations', 'Sector B drive keeps slipping', 'The Sector B drive moved three weeks running.') ->> 'issueId') as ops_id \gset
reset role;
select test.ok((select level = 'department' and status = 'open' and first_response_at is null from public.issues where issue_id = :'ops_id'),
               'an ordinary issue starts with the department head, open, no response yet');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'ops_id' and recipient_member_id = 'PK-HEAD'),
               'the department head is told');
select test.ok((select count(*) = 1 from public.issue_events where issue_id = :'ops_id' and kind = 'raised'), 'the raise is in the history');

-- ============================================================= VISIBILITY ==
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.issues), 'a volunteer sees no issues');
reset role;
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.issues), 'another department''s head sees none of VM''s issues');
select test.expect_error(format('select api.respond_to_issue(%L, %L)', :'ops_id', 'Looking into it.'), 'ISSUE_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000006"}', false);
set role authenticated;
-- HR is an organisation lead (migration 8400): it reads every department's issues, people issues included.
select test.ok((select count(*) = 2 from public.issues where issue_id in (:'people_id', :'ops_id')), 'HR sees the people issue and, as an organisation lead, the operations issue');
select test.expect_error(format('select api.respond_to_issue(%L, %L)', :'ops_id', 'Looking into it as HR.'), 'ISSUE_NOT_YOUR_LEVEL');
reset role;
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) = 3 from public.issues), 'the VM head sees the three VM issues');
select test.expect_error(format('update public.issues set status = %L where issue_id = %L', 'settled', :'ops_id'), 'permission denied');
reset role;

-- ================================================================ THE LADDER ==
-- Integrated Operations can't act while the issue is with the department head.
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format('select api.respond_to_issue(%L, %L)', :'ops_id', 'Jumping the ladder.'), 'ISSUE_NOT_YOUR_LEVEL');
reset role;

select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.respond_to_issue(:'ops_id', 'Checking with the sector lead today.') ->> 'ok')::boolean, 'the head responds');
reset role;
select test.ok((select first_response_by_member_id = 'PK-HEAD' and first_response_at is not null from public.issues where issue_id = :'ops_id'),
               'the first response is timed');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'ops_id' and recipient_member_id = 'PK-IO'
                and event_type = 'issue.response'), 'the person who raised it hears the reply');

select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format('select api.escalate_issue(%L, %L)', :'ops_id', 'help'), 'ISSUE_RECOMMENDATION_REQUIRED');
select test.ok((api.escalate_issue(:'ops_id', 'Move the drive to Saturdays and give the sector a second POC.') ->> 'level') = 'operations',
               'the head sends it up with a recommendation');
select test.expect_error(format('select api.respond_to_issue(%L, %L)', :'ops_id', 'Still here.'), 'ISSUE_NOT_YOUR_LEVEL');
reset role;
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'ops_id' and recipient_member_id = 'PK-IO'
                and event_type = 'issue.escalated'), 'the IO Manager is told, with the recommendation');
select test.ok(not exists (select 1 from public.notifications where related_record_id = :'ops_id' and recipient_member_id = 'PK-IOD'
                and event_type = 'issue.escalated'), 'the IO Director is not told yet');

-- The IO Director can't act while it is with the IO Manager.
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.ok((select count(*) = 3 from public.issues), 'the IO Director sees the issues');
select test.expect_error(format('select api.respond_to_issue(%L, %L)', :'ops_id', 'Skipping the manager.'), 'ISSUE_NOT_YOUR_LEVEL');
reset role;

-- The IO Manager sends it to the IO Director, who sends it to the board (through the ladder, so any category may arrive).
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.escalate_issue(:'ops_id', 'Needs the Director: two sectors want different days.') ->> 'level') = 'io_director', 'the IO Manager sends it to the IO Director');
select test.expect_error(format('select api.respond_to_issue(%L, %L)', :'ops_id', 'Still the manager.'), 'ISSUE_NOT_YOUR_LEVEL');
reset role;
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'ops_id' and recipient_member_id = 'PK-IOD'
                and event_type = 'issue.escalated'), 'the IO Director is told');
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.ok((api.escalate_issue(:'ops_id', 'Ask the board whether drives may move to Saturdays.') ->> 'level') = 'board', 'the IO Director sends it to the board');
reset role;

-- The board tags it before settling; this one is not board business.
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format('select api.settle_issue(%L, %L)', :'ops_id', 'Settling without a tag.'), 'ISSUE_TAG_FIRST');
select test.expect_error(format('select api.escalate_issue(%L, %L)', :'ops_id', 'Nowhere higher to go.'), 'ISSUE_ALREADY_AT_BOARD');
select test.expect_error(format('select api.tag_board_issue(%L, %L, %L)', :'ops_id', 'maybe', 'Unsure.'), 'ISSUE_TAG_INVALID');
select test.expect_error(format('select api.tag_board_issue(%L, %L, %L)', :'ops_id', 'unauthorised', 'No.'), 'ISSUE_NOTE_REQUIRED');
select test.ok((api.tag_board_issue(:'ops_id', 'unauthorised', 'Scheduling is management''s call, not the board''s.') ->> 'tag') = 'unauthorised',
               'the board tags it unauthorised');
reset role;
select test.ok((select level = 'operations' and board_tag = 'unauthorised' from public.issues where issue_id = :'ops_id'),
               'an unauthorised issue goes back to Integrated Operations');
select test.ok((select count(*) = 1 from public.issue_events where issue_id = :'ops_id' and kind = 'sent_back'
                and note like 'Scheduling is%'), 'the cause is recorded');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'ops_id' and recipient_member_id = 'PK-IO'
                and event_type = 'issue.sent_back'), 'the IO Manager is told it came back');
select test.ok(not exists (select 1 from public.notifications where related_record_id = :'ops_id' and recipient_member_id = 'PK-IOD'
                and event_type = 'issue.sent_back'), 'an unauthorised issue goes back to the IO Manager, not the Director');

select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format('select api.settle_issue(%L, %L)', :'ops_id', 'short'), 'ISSUE_OUTCOME_REQUIRED');
select test.ok((api.settle_issue(:'ops_id', 'Drives move to Saturdays; a second POC named for Sector B.') ->> 'ok')::boolean,
               'Integrated Operations settles it');
select test.expect_error(format('select api.respond_to_issue(%L, %L)', :'ops_id', 'After settling.'), 'ISSUE_ALREADY_SETTLED');
reset role;

-- The money issue: allowed, then settled by a trustee.
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.tag_board_issue(:'money_id', 'allowed', 'Money above the limit.') ->> 'tag') = 'allowed', 'a trustee tags the money issue allowed');
select test.expect_error(format('select api.tag_board_issue(%L, %L, %L)', :'money_id', 'unauthorised', 'Changing my mind now.'), 'ISSUE_ALREADY_TAGGED');
select test.ok((api.settle_issue(:'money_id', 'Deposit paid at the agreed amount after a call with the venue.') ->> 'ok')::boolean, 'and settles it');
reset role;
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'money_id' and recipient_member_id = 'PK-HEAD'
                and event_type = 'issue.settled'), 'the person who raised it hears it is settled');

-- A board member logs a call that came to them directly; any category is allowed for them.
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000004"}', false);
set role authenticated;
select (api.raise_issue('vm', 'operations', 'Call about drive timings', 'A head called the Council about drive timings.', true) ->> 'issueId') as call_id \gset
reset role;
select test.ok((select level = 'board' from public.issues where issue_id = :'call_id'), 'the board can log a direct call at board level');

-- ================================================================== DIGEST ==
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.issue_digest()$q$, 'ISSUE_DIGEST_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.issue_digest() as digest \gset
reset role;
select test.ok((:'digest'::jsonb ->> 'unauthorised')::int = 1, 'the digest counts one unauthorised escalation');
select test.ok(jsonb_array_length(:'digest'::jsonb -> 'settled') = 2, 'the digest lists the two settled issues');
select test.ok((:'digest'::jsonb -> 'decisionsNeeded' -> 0 ->> 'issueId') = :'call_id', 'decisions needed: the open board issue');
select test.ok((:'digest'::jsonb -> 'open' -> 0 ->> 'issueId') = :'people_id', 'open: the people issue still with the head');
select test.ok((:'digest'::jsonb ->> 'raised')::int = 4 and (:'digest'::jsonb ->> 'respondedIn24h')::int = 2,
               'raised this week and answered within 24 hours');

-- ==================================================================== AUDIT ==
select test.ok((select count(*) = 4 from public.audit_log where event_type = 'issue.raised'), 'every raise is audited');
select test.ok((select count(*) = 3 from public.audit_log where event_type = 'issue.escalated'), 'every escalation is audited');
select test.ok((select count(*) = 1 from public.audit_log where event_type = 'issue.board_unauthorised'), 'the unauthorised tag is audited');
set role authenticated;
select test.expect_error($q$select app.handled_issue('x')$q$, 'permission denied');
select test.expect_error($q$select * from app.issue_handlers('board', 'vm')$q$, 'permission denied');
reset role;

-- ============================================================ DIGEST EMAIL ==
-- Migration 2400: the Friday digest script pulls with a token as anon; nothing else can.
select app.create_digest_token('Friday digest script') as digest_token \gset
set role anon;
select test.expect_error($q$select api.friday_digest_mail('pkdig_wrong')$q$, 'DIGEST_NOT_AUTHORISED');
select api.friday_digest_mail(:'digest_token') as mail \gset
select test.expect_error($q$select * from app.digest_tokens$q$, 'permission denied');
select test.expect_error($q$select api.issue_digest()$q$, 'permission denied');
reset role;
select test.ok((select array_agg(e order by e) from jsonb_array_elements_text(:'mail'::jsonb -> 'recipients') e)
                 = array['i3@example.org', 'i4@example.org', 'i5@example.org', 'i8@example.org'],
               'it goes to the board and Integrated Operations, nobody else');
select test.ok((:'mail'::jsonb -> 'digest' ->> 'unauthorised')::int = 1
               and (:'mail'::jsonb -> 'digest' -> 'decisionsNeeded' -> 0 ->> 'departmentName') = 'Volunteer Management',
               'the email carries the same digest, with department names');
select test.ok((select last_used_at is not null from app.digest_tokens), 'the token''s last use is recorded');
select test.ok((select count(*) = 1 from public.audit_log where event_type = 'issue.digest_mailed'), 'each pull is audited');
select set_config('request.jwt.claims', '{"sub":"97979797-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format('select api.friday_digest_mail(%L)', :'digest_token'), 'permission denied');
select test.expect_error($q$select app.create_digest_token('Trying from the portal')$q$, 'permission denied');
reset role;
select test.ok(app.revoke_digest_tokens() = 1, 'tokens can be revoked');
set role anon;
select test.expect_error(format('select api.friday_digest_mail(%L)', :'digest_token'), 'DIGEST_NOT_AUTHORISED');
reset role;
