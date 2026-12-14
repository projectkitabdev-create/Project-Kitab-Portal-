-- =============================================================================
-- Migration 3200: the Executive Council can appoint a member who has been invited
-- but has not signed in yet. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values
  ('programmes', 'dept_a', 'Department A'), ('programmes', 'dept_b', 'Department B');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('99999999-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'ec1@example.org'), (2, 'ec2@example.org'), (3, 'ec3@example.org'), (4, 'm1@example.org'),
             (5, 'new.manager@example.org'), (6, 'new.council@example.org'), (7, 'lapsed@example.org'),
             (8, 'withdrawn@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-EC1', '99999999-0000-0000-0000-000000000001', 'Synthetic Council 1', 'ec1@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-EC2', '99999999-0000-0000-0000-000000000002', 'Synthetic Council 2', 'ec2@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-EC3', '99999999-0000-0000-0000-000000000003', 'Synthetic Council 3', 'ec3@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-M1',  '99999999-0000-0000-0000-000000000004', 'Synthetic Member',    'm1@example.org',  'regular_member', 'active', 'tier_1', 'dept_a');
insert into public.member_departments (member_id, department_id) values
  ('PK-EC1', 'dept_a'), ('PK-EC2', 'dept_a'), ('PK-EC3', 'dept_a'), ('PK-M1', 'dept_a');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-EC1', 'PK-EC2', 'PK-EC3', 'PK-M1']) m;
insert into public.role_assignments (member_id, role_code) values
  ('PK-EC1', 'executive_council'), ('PK-EC2', 'executive_council'), ('PK-EC3', 'executive_council');

-- Governance policy: one approval for ordinary roles, two for Council roles.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.council_propose_policy('{"appointmentApprovalsRequired":1,"councilAppointmentApprovalsRequired":2,"decisionQuorumPercent":50,"decisionApprovalPercent":51,"minimumVotingDays":0}',
                                  'Initial governance policy for synthetic test');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.council_review_policy((select proposal_id from public.governance_policy_proposals limit 1), 'approve', 'Agreed initial policy');
reset role;
-- Every Council voter votes on policy (migration 8300).
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.council_review_policy((select proposal_id from public.governance_policy_proposals limit 1), 'approve', 'Agreed initial policy');
reset role;

-- Council member 1 invites two people.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.admin_create_invitation('Synthetic New Manager', 'new.manager@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Joining to lead Department B') ->> 'memberId') as mgr \gset
select (api.admin_create_invitation('Synthetic New Council', 'new.council@example.org', 'tier_2', array['dept_a'], 'dept_a', 'Joining the Executive Council') ->> 'memberId') as ncl \gset
reset role;

-- ------------------------------------------------------------------ blocked --
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format($q$select api.council_request_appointment('appoint', %L, 'department_manager', array['dept_b'], 'A member tries to appoint')$q$, :'mgr'),
                         'EXEC_MANAGE_NOT_AUTHORISED');
reset role;

-- ------------------------------------------------- allowed: appoint invited --
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.council_request_appointment('appoint', :'mgr', 'department_manager', array['dept_b'], 'Lead Department B from day one') ->> 'ok')::boolean,
               'Council can request a role for an invited member who has not signed in');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = :'mgr'), 'approve', 'Good candidate for B')
                ->> 'status') = 'applied', 'a second Council voter approves and the role is applied');
reset role;
select test.ok((select status = 'invited' and member_type = 'appointed_role' and tier is null from public.members where member_id = :'mgr'),
               'the invited member is still invited, now as an appointed role');
select test.ok(exists (select 1 from public.role_assignments where member_id = :'mgr' and role_code = 'department_manager'
                       and department_id = 'dept_b' and revoked_at is null), 'the role is recorded with its department');

-- A Council role for an invited person: needs two approvals, and they do not vote until they sign in.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.council_request_appointment('appoint', :'ncl', 'executive_council', null, 'Council seat for the new member');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = :'ncl'), 'approve', 'Agree with the seat')
                ->> 'status') = 'pending_approval', 'a Council role for an invited member still needs the full number of approvals');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = :'ncl'), 'approve', 'Also agree with the seat')
                ->> 'status') = 'applied', 'the second approval applies the Council role');
reset role;
select test.ok(not exists (select 1 from app.council_member_ids() c where c = :'ncl'), 'an invited Council appointee does not count as a voter before signing in');
select test.ok(not app.is_council_voter(:'ncl'), 'and cannot vote before signing in');

-- ----------------------------------------------------- first sign-in keeps it --
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'linked')::boolean, 'the appointed invitee can still sign in');
select test.ok(app.has_department_capability('work.assign.department', 'dept_b'), 'and holds Department B authority straight away');
select test.ok(app.has_role('regular_member'), 'and keeps the regular member role (D4)');
reset role;
select test.ok((select status = 'active' and member_type = 'appointed_role' and tier is null from public.members where member_id = :'mgr'),
               'they sign in as an appointed role, not with the invitation tier');

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'linked')::boolean, 'the invited Council appointee signs in');
reset role;
select test.ok(app.is_council_voter(:'ncl'), 'and now counts as a Council voter');

-- An ordinary invitee with no appointment still gets the invitation's tier.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.admin_create_invitation('Synthetic Lapsed', 'lapsed@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Joining the reading programme') ->> 'memberId') as lapsed \gset
reset role;

-- ------------------------------------------------- blocked: expired invite --
update public.member_invitations set expires_at = now() - interval '1 day' where member_id = :'lapsed';
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format($q$select api.council_request_appointment('appoint', %L, 'department_manager', array['dept_a'], 'Invitation already expired')$q$, :'lapsed'),
                         'EXEC_TARGET_MEMBER_UNAVAILABLE');
reset role;

-- --------------------------------- cancelling the invitation ends everything --
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.admin_create_invitation('Synthetic Withdrawn', 'withdrawn@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Joining Integrated Operations') ->> 'memberId') as wd \gset
select api.council_request_appointment('appoint', :'wd', 'integrated_operations', null, 'Integrated Operations from day one');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = :'wd'), 'approve', 'Good fit for operations');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.council_request_appointment('appoint', :'wd', 'department_manager', array['dept_a'], 'Also manage Department A');
select test.ok((api.admin_cancel_member_invitation(:'wd', 'Candidate withdrew before joining') ->> 'status') = 'cancelled', 'the invitation can still be cancelled');
reset role;
select test.ok(not exists (select 1 from public.role_assignments ra join public.role_definitions rd using (role_code)
                           where ra.member_id = :'wd' and ra.revoked_at is null and rd.member_type = 'appointed_role'),
               'cancelling ends the roles given while invited');
select test.ok((select status = 'withdrawn' from public.appointment_requests where target_member_id = :'wd' and role_code = 'department_manager'),
               'and withdraws their pending appointment request');
select test.ok((select status = 'inactive' and member_type = 'regular_member' from public.members where member_id = :'wd'),
               'and the record goes back to an inactive regular member');
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = %L and role_code = 'department_manager'), 'approve', 'Approving after the cancel')$q$, :'wd'),
                         'EXEC_APPOINTMENT_NOT_PENDING');
select test.expect_error(format($q$select api.council_request_appointment('appoint', %L, 'department_manager', array['dept_a'], 'Trying again after the cancel')$q$, :'wd'),
                         'EXEC_TARGET_MEMBER_UNAVAILABLE');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'executive.appointment_appoint_applied' and target_member_id = :'mgr'),
               'the appointment of an invited member is audited');

\echo ALL TESTS PASSED
