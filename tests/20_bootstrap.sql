-- =============================================================================
-- Tests for supabase/bootstrap/first_admin.sql (synthetic identities only).
-- Runs in its OWN fresh database (no fixtures from 10_rls_and_workflows.sql), because
-- the bootstrap is meant for an empty project. tests/run_local.sh passes:
--   :boot      a copy of the script with the email set to bootstrap-admin@example.org
-- The failure cases (placeholder left in, second admin) are checked by run_local.sh.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- ------------------------------------------------------------ phase 1 --
\i :boot
select test.ok(exists (select 1 from public.divisions where division_id = 'sandbox'), 'phase 1 creates the sandbox division');
select test.ok(exists (select 1 from public.departments where department_id = 'sandbox_test' and status = 'active'),
               'phase 1 creates an active sandbox department');
select test.ok((select status from public.members where email_lower = 'bootstrap-admin@example.org') = 'invited',
               'phase 1 creates an invited member');
select test.ok((select count(*) from public.member_invitations
                 where email_lower = 'bootstrap-admin@example.org' and status = 'invited' and expires_at > now()) = 1,
               'phase 1 creates one live invitation');
select test.ok(exists (select 1 from public.audit_log where event_type = 'admin.bootstrap_invitation'), 'phase 1 is audited');

\i :boot
select test.ok((select count(*) from public.member_invitations where email_lower = 'bootstrap-admin@example.org') = 1,
               'phase 1 is idempotent: re-running adds no second invitation');
select test.ok((select count(*) from public.role_assignments) = 0, 'phase 1 grants no roles before sign-in');

-- ------------------------------------------------------- first sign-in --
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
values ('22222222-0000-0000-0000-000000000001', 'bootstrap-admin@example.org', now(), '{"provider":"google"}');
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'linked')::boolean, 'first Google sign-in claims the bootstrap invitation');
select test.ok(not (select bool_or(c ->> 'code' = 'admin.members.manage') from jsonb_array_elements(api.my_profile() -> 'capabilities') c),
               'before phase 2 the member has no admin capability');
reset role;

-- ------------------------------------------------------------ phase 2 --
\i :boot
select test.ok((select member_type from public.members where email_lower = 'bootstrap-admin@example.org') = 'appointed_role'
               and (select tier from public.members where email_lower = 'bootstrap-admin@example.org') is null,
               'phase 2 makes the member an appointed role with no tier');
select test.ok((select array_agg(role_code order by role_code) from public.role_assignments ra
                  join public.members m on m.member_id = ra.member_id
                 where m.email_lower = 'bootstrap-admin@example.org' and ra.revoked_at is null)
               = array['executive_council', 'regular_member'], 'phase 2 adds Executive Council and keeps regular_member (D4)');
select test.ok(exists (select 1 from public.audit_log where event_type = 'admin.bootstrap_council_appointment'), 'phase 2 is audited');

\i :boot
select test.ok((select count(*) from public.role_assignments where role_code = 'executive_council' and revoked_at is null) = 1,
               'phase 2 is idempotent: re-running adds no second Council role');

-- ------------------------------------------- the admin can now operate --
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select bool_or(c ->> 'code' = 'admin.members.manage') from jsonb_array_elements(api.my_profile() -> 'capabilities') c),
               'after phase 2 the member holds admin.members.manage');
select test.ok((api.admin_create_invitation('Second Tester', 'second-tester@example.org', 'tier_1', array['sandbox_test'], 'sandbox_test',
                'Bootstrap admin invites a second synthetic tester') ->> 'ok')::boolean,
               'the bootstrapped admin can invite the next member through the app');
reset role;

\echo ALL BOOTSTRAP TESTS PASSED
