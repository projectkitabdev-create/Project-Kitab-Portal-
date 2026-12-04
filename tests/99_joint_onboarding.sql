-- =============================================================================
-- Migration 3500: joint onboarding sessions.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values ('programmes', 'cd', 'Curriculum Development', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('5a5a5a5a-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'io@example.org'), (2, 'm1@example.org'), (3, 'm2@example.org'), (4, 'm3@example.org'), (5, 'cl@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-IO', '5a5a5a5a-0000-0000-0000-000000000001', 'Synthetic Operations', 'io@example.org', 'appointed_role', 'active', null,     'cd', now()),
  ('PK-M1', '5a5a5a5a-0000-0000-0000-000000000002', 'Synthetic Member 1',   'm1@example.org', 'regular_member', 'active', 'tier_1', 'cd', now()),
  ('PK-M2', '5a5a5a5a-0000-0000-0000-000000000003', 'Synthetic Member 2',   'm2@example.org', 'regular_member', 'active', 'tier_1', 'cd', now()),
  ('PK-M3', '5a5a5a5a-0000-0000-0000-000000000004', 'Synthetic Member 3',   'm3@example.org', 'regular_member', 'active', 'tier_1', 'cd', now()),
  ('PK-CL', '5a5a5a5a-0000-0000-0000-000000000005', 'Synthetic Campaigns',  'cl@example.org', 'appointed_role', 'active', null,     'cd', now());
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-IO', 'PK-M1', 'PK-M2', 'PK-M3', 'PK-CL']) m;
insert into public.role_assignments (member_id, role_code) values ('PK-IO', 'integrated_operations'), ('PK-CL', 'campaigns_leadership');

-- ============================================================== WHO HOSTS ==
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.joint_session_open()$q$, 'JOINT_NOT_AUTHORISED');
reset role;
-- Campaigns leadership is at the level of Integrated Operations: it hosts too (migration 3600).
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((select api.joint_session_end(api.joint_session_open() ->> 'sessionId') ->> 'status' = 'ended'), 'joint: Campaigns leadership opens and ends a session');
reset role;

-- Integrated Operations opens one; opening again returns the same session.
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000001"}', false);
set role authenticated;
create temporary table s1 as select api.joint_session_open() j;
select test.ok((select j ->> 'status' = 'open' and (j ->> 'isHost')::boolean and jsonb_array_length(j -> 'people') = 0 from s1), 'joint: host opens an empty open session');
select test.ok((select api.joint_session_open() ->> 'sessionId' = j ->> 'sessionId' from s1), 'joint: a host has one open session');
select test.expect_error(format($q$select api.joint_session_start(%L)$q$, (select j ->> 'sessionId' from s1)), 'JOINT_SESSION_EMPTY');
reset role;
grant select on s1 to authenticated;

-- ================================================================ JOINING ==
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.joint_session_join('JNT-NOPE')$q$, 'JOINT_SESSION_NOT_FOUND');
select test.ok(api.joint_session_current() is null, 'joint: nobody waiting has no current session');
select test.ok((select jsonb_array_length(api.joint_session_join(lower(j ->> 'sessionId')) -> 'people') = 1 from s1), 'joint: a member joins from the link (any case)');
select test.ok((select jsonb_array_length(api.joint_session_join(j ->> 'sessionId') -> 'people') = 1 from s1), 'joint: joining twice is harmless');
select test.ok((select api.joint_session_current() ->> 'sessionId' = j ->> 'sessionId' from s1), 'joint: a reload finds the lobby again');
select test.ok((select not (api.joint_session_current() ->> 'isHost')::boolean
                   and (api.joint_session_current() -> 'people' -> 0 ->> 'you')::boolean), 'joint: the member is marked as you, not host');
select test.expect_error(format($q$select api.joint_session_start(%L)$q$, (select j ->> 'sessionId' from s1)), 'JOINT_SESSION_NOT_FOUND');
select test.expect_error(format($q$select api.joint_session_end(%L)$q$, (select j ->> 'sessionId' from s1)), 'JOINT_SESSION_NOT_FOUND');
select test.expect_error($q$insert into public.joint_session_members (session_id, member_id) select j ->> 'sessionId', 'PK-M2' from s1$q$, 'permission denied');
select test.expect_error($q$update public.joint_sessions set status = 'started'$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.joint_session_join(j ->> 'sessionId') from s1;
create temporary table st2 as select api.joint_session_state(j ->> 'sessionId') j from s1;
select test.ok((select jsonb_array_length(j -> 'people') = 2 and j -> 'host' ->> 'name' = 'Synthetic Operations' from st2), 'joint: everyone waiting sees everyone, and the host');
select test.ok((select position('example.org' in j::text) = 0 from st2), 'joint: the lobby shows no email addresses');
reset role;

-- Someone who has not joined sees nothing.
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format($q$select api.joint_session_state(%L)$q$, (select j ->> 'sessionId' from s1)), 'JOINT_SESSION_NOT_FOUND');
select test.ok(not exists (select 1 from public.joint_sessions) and not exists (select 1 from public.joint_session_members), 'joint: outsiders cannot read sessions');
reset role;

-- =============================================================== STARTING ==
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000001"}', false);
set role authenticated;
create temporary table started as select api.joint_session_start(j ->> 'sessionId') j from s1;
select test.ok((select j ->> 'status' = 'started' and (j ->> 'startsAt')::timestamptz > (j ->> 'serverNow')::timestamptz from started),
               'joint: start sets one shared moment a few seconds ahead');
select test.expect_error(format($q$select api.joint_session_start(%L)$q$, (select j ->> 'sessionId' from s1)), 'JOINT_SESSION_CLOSED');
select test.expect_error(format($q$select api.joint_session_end(%L)$q$, (select j ->> 'sessionId' from s1)), 'JOINT_SESSION_CLOSED');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'onboarding.joint_session_started'), 'joint: the start is audited');

-- A late joiner within 10 minutes goes straight in; after that the session is closed.
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select api.joint_session_join(j ->> 'sessionId') ->> 'status' = 'started' from s1), 'joint: a late joiner still goes in');
reset role;
update public.joint_sessions set starts_at = now() - interval '11 minutes';
delete from public.joint_session_members where member_id = 'PK-M3';
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format($q$select api.joint_session_join(%L)$q$, (select j ->> 'sessionId' from s1)), 'JOINT_SESSION_CLOSED');
reset role;
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok(api.joint_session_current() is null, 'joint: a finished session is no longer current');
reset role;

-- ================================================================= ENDING ==
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000001"}', false);
set role authenticated;
create temporary table s2 as select api.joint_session_open() j;
select test.ok((select s2.j ->> 'sessionId' <> s1.j ->> 'sessionId' from s1, s2), 'joint: after a start the host can open a new session');
select test.ok((select api.joint_session_end(j ->> 'sessionId') ->> 'status' = 'ended' from s2), 'joint: the host ends a session');
reset role;
grant select on s2 to authenticated;
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.joint_session_join(%L)$q$, (select j ->> 'sessionId' from s2)), 'JOINT_SESSION_CLOSED');
reset role;

-- An open session past 24 hours reads as ended, cannot be joined, and gives way to a new one.
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000001"}', false);
set role authenticated;
create temporary table s3 as select api.joint_session_open() j;
reset role;
grant select on s3 to authenticated;
update public.joint_sessions set expires_at = now() - interval '1 minute' where session_id = (select j ->> 'sessionId' from s3);
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.joint_session_join(%L)$q$, (select j ->> 'sessionId' from s3)), 'JOINT_SESSION_CLOSED');
reset role;
select set_config('request.jwt.claims', '{"sub":"5a5a5a5a-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select api.joint_session_state(j ->> 'sessionId') ->> 'status' = 'ended' from s3), 'joint: an expired session reads as ended');
select test.ok((select api.joint_session_open() ->> 'sessionId' <> j ->> 'sessionId' from s3), 'joint: an expired session gives way to a new one');
reset role;
