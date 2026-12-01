-- =============================================================================
-- Migration 1500: token-guarded, read-only Member Registry export. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values
  ('programmes', 'dept_a', 'Department A'), ('programmes', 'dept_b', 'Department B');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95959595-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'm1@example.org'), (2, 'm2@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-M1', '95959595-0000-0000-0000-000000000001', 'Synthetic Member',    'm1@example.org', 'regular_member', 'active',  'tier_2', 'dept_b'),
  ('PK-M2', '95959595-0000-0000-0000-000000000002', 'Synthetic Mismatch',  'm2@example.org', 'regular_member', 'active',  'tier_1', 'dept_a'),
  ('PK-M3', null,                                   'Synthetic Invitee',   'm3@example.org', 'regular_member', 'invited', null,     null),
  ('PK-M4', null,                                   'Synthetic Orphan',    'm4@example.org', 'regular_member', 'invited', null,     null);
insert into public.member_departments (member_id, department_id) values ('PK-M1', 'dept_a'), ('PK-M1', 'dept_b'), ('PK-M2', 'dept_a');
insert into public.role_assignments (member_id, role_code) values ('PK-M1', 'regular_member'), ('PK-M2', 'regular_member');
insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id, reason, expires_at, created_by_member_id)
values ('PK-M3', 'm3@example.org', 'Synthetic Invitee', 'tier_1', array['dept_b'], 'dept_b', 'Synthetic invitation for tests', '2027-01-15 12:00+05:30', 'PK-M1');
-- PK-M2's Google account email no longer matches the member record.
update auth.users set email = 'changed@example.org' where id = '95959595-0000-0000-0000-000000000002';

-- Tokens are created by the database owner (SQL Editor); only a hash is stored.
select app.create_member_registry_token('Master Registry sheet') as token \gset
select test.ok(:'token' ~ '^pkreg_[0-9a-f]{64}$', 'a token is a long random value');
select test.ok((select count(*) = 1 and bool_and(token_hash <> :'token' and length(token_hash) = 64) from app.member_registry_tokens),
               'only the token''s hash is stored');
select test.expect_error($q$select app.create_member_registry_token('x')$q$, 'REGISTRY_TOKEN_LABEL_INVALID');

-- The Sheet's script calls as anon.
set role anon;
select test.expect_error($q$select api.member_registry_export('pkreg_wrong')$q$, 'REGISTRY_NOT_AUTHORISED');
select test.expect_error($q$select api.member_registry_export(null)$q$, 'REGISTRY_NOT_AUTHORISED');
select test.expect_error($q$select api.member_registry_export('')$q$, 'REGISTRY_NOT_AUTHORISED');
select api.member_registry_export(:'token') as export \gset
reset role;

select test.ok((:'export'::jsonb ->> 'ok')::boolean and :'export'::jsonb ->> 'schemaVersion' = '2.0', 'a valid token gets the export');
select test.ok(jsonb_array_length(:'export'::jsonb -> 'members') = 4, 'every member is exported');
select test.ok((select bool_and(not (m ? 'authUserId') and not (m::text ~ '95959595')) from jsonb_array_elements(:'export'::jsonb -> 'members') m),
               'no raw sign-in IDs leave the database');
select test.ok((select m ->> 'email' = 'm1@example.org' and m -> 'departmentIds' = '["dept_a","dept_b"]'::jsonb
                   and m ->> 'primaryDepartmentId' = 'dept_b' and m ->> 'primaryDepartmentName' = 'Department B'
                   and m ->> 'tier' = 'tier_2' and (m ->> 'linked')::boolean and m ->> 'syncError' is null
                from jsonb_array_elements(:'export'::jsonb -> 'members') m where m ->> 'memberId' = 'PK-M1'),
               'a linked member: departments, primary department, tier, no sync error');
select test.ok((select m ->> 'syncError' from jsonb_array_elements(:'export'::jsonb -> 'members') m where m ->> 'memberId' = 'PK-M2')
                 = 'LINKED_IDENTITY_ACCESS_MISMATCH', 'a linked account with a different email is flagged');
select test.ok((select m -> 'departmentIds' = '["dept_b"]'::jsonb and m ->> 'tier' = 'tier_1' and not (m ->> 'linked')::boolean
                   and (m ->> 'invitationExpiresAt')::timestamptz = '2027-01-15 12:00+05:30' and m ->> 'syncError' is null
                from jsonb_array_elements(:'export'::jsonb -> 'members') m where m ->> 'memberId' = 'PK-M3'),
               'an invitee: departments and tier from the invitation, with its expiry');
select test.ok((select m ->> 'syncError' from jsonb_array_elements(:'export'::jsonb -> 'members') m where m ->> 'memberId' = 'PK-M4')
                 = 'INVITATION_RECORD_MISSING', 'an invited member with no live invitation is flagged');
select test.ok((select last_used_at is not null from app.member_registry_tokens), 'token use is recorded');

-- Nothing else is open to anon, and signed-in members cannot use the export.
set role anon;
select test.expect_error($q$select api.mark_all_notifications_read()$q$, 'permission denied');
select test.expect_error($q$select * from app.member_registry_tokens$q$, 'permission denied');
select test.expect_error($q$select app.create_member_registry_token('Sneaky token')$q$, 'permission denied');
select test.expect_error($q$select * from public.members$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format('select api.member_registry_export(%L)', :'token'), 'permission denied');
select test.ok((api.mark_all_notifications_read() ->> 'updated') is not null, 'signed-in members keep their usual api functions');
reset role;

-- Revoking stops the token at once; the export never changes data.
select test.ok(app.revoke_member_registry_tokens() = 1, 'all tokens can be revoked');
set role anon;
select test.expect_error(format('select api.member_registry_export(%L)', :'token'), 'REGISTRY_NOT_AUTHORISED');
reset role;
select test.ok((select count(*) from public.members where status = 'invited') = 2 and (select count(*) from public.audit_log) = 0,
               'the export is read only');

\echo ALL TESTS PASSED
