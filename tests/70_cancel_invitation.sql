-- =============================================================================
-- Migration 1100: cancel an unclaimed member invitation. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values ('programmes', 'dept_a', 'Department A');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('77777777-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'm1@example.org'), (3, 'invitee@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR', '77777777-0000-0000-0000-000000000001', 'Synthetic HR',     'hr@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-M1', '77777777-0000-0000-0000-000000000002', 'Synthetic Member', 'm1@example.org', 'regular_member', 'active', 'tier_1', 'dept_a');
insert into public.member_departments (member_id, department_id) values ('PK-HR', 'dept_a'), ('PK-M1', 'dept_a');
insert into public.role_assignments (member_id, role_code) values ('PK-HR', 'regular_member'), ('PK-M1', 'regular_member'), ('PK-HR', 'hr_admin');

select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.admin_create_invitation('Synthetic Invitee', 'invitee@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Recruited for the reading programme') ->> 'memberId') as invitee \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.admin_cancel_member_invitation(%L, 'Member tries to cancel')$q$, :'invitee'), 'ADMIN_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format($q$select api.admin_cancel_member_invitation(%L, 'short')$q$, :'invitee'), 'ADMIN_REASON_REQUIRED');
select test.expect_error($q$select api.admin_cancel_member_invitation('PK-M1', 'An already-linked member')$q$, 'ADMIN_INVITATION_ALREADY_CLAIMED');
select test.ok((api.admin_cancel_member_invitation(:'invitee', 'Candidate withdrew before joining') ->> 'status') = 'cancelled', 'HR cancels an unclaimed invitation');
select test.expect_error(format($q$select api.admin_cancel_member_invitation(%L, 'Cancelling it a second time')$q$, :'invitee'), 'ADMIN_INVITATION_ALREADY_CLAIMED');
reset role;
select test.ok((select status = 'cancelled' and cancelled_by_member_id = 'PK-HR' and cancellation_reason = 'Candidate withdrew before joining'
                  from public.member_invitations where member_id = :'invitee'), 'who, when and why are recorded');
select test.ok((select status = 'inactive' and auth_user_id is null from public.members where member_id = :'invitee'), 'the member record becomes inactive and stays unlinked (old build)');
select test.ok(not exists (select 1 from app.system_health_issues() where member_id = :'invitee'), 'System Health does not flag a cancelled invitation');

-- The invitee can no longer sign up with it ...
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'code') = 'NOT_PROVISIONED', 'a cancelled invitation cannot be claimed');
reset role;
-- ... and HR can reissue it later, which then works.
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.admin_create_invitation('Synthetic Invitee', 'invitee@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Candidate is back for the next term') ->> 'reissued')::boolean,
               'a cancelled invitation can be reissued');
reset role;
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'linked')::boolean, 'the reissued invitation can be claimed');
reset role;

-- An invited member with no live invitation (e.g. it expired and was marked so).
insert into public.members (member_id, display_name, email_lower, member_type, status) values ('PK-LAPSED', 'Synthetic Lapsed', 'lapsed@example.org', 'regular_member', 'invited');
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_cancel_member_invitation('PK-LAPSED', 'No live invitation to cancel')$q$, 'ADMIN_INVITATION_NOT_ACTIVE');
reset role;

-- Founding Council invitations belong to the bootstrap and cannot be cancelled here.
insert into public.members (member_id, display_name, email_lower, member_type, status) values ('PK-F1', 'Synthetic Founder', 'founder@example.org', 'appointed_role', 'invited');
insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id, reason, expires_at,
       created_by_member_id, member_type, role_codes, is_founding)
values ('PK-F1', 'founder@example.org', 'Synthetic Founder', null, '{}', null, 'Founding Executive Council member (one-time bootstrap).',
        now() + interval '90 days', 'SYSTEM-BOOTSTRAP', 'appointed_role', '{regular_member,executive_council}', true);
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_cancel_member_invitation('PK-F1', 'Trying to cancel a founder')$q$, 'ADMIN_FOUNDING_INVITATION_LOCKED');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'admin.member_invitation_cancelled' and reason = 'Candidate withdrew before joining'),
               'cancellation is audited');

\echo ALL TESTS PASSED
