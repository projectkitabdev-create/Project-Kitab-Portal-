-- =============================================================================
-- Permission and workflow tests with SYNTHETIC identities only.
-- Run after the shim, all migrations and seed.sql (see tests/run_local.sh).
-- Each block switches to the `authenticated` role with a different JWT `sub`,
-- exactly as PostgREST does on Supabase.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- ---------------------------------------------------------------- fixtures --
insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values
  ('programmes', 'dept_a', 'Department A'), ('programmes', 'dept_b', 'Department B');

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('11111111-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'mgr@example.org'), (3, 'mem1@example.org'), (4, 'mem2@example.org'),
             (5, 'ec1@example.org'), (6, 'ec2@example.org'), (7, 'ec3@example.org'), (8, 'mt@example.org'),
             (9, 'outsider@example.org'), (10, 'invitee@example.org')) v(n, e);

insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR',  '11111111-0000-0000-0000-000000000001', 'Synthetic HR',      'hr@example.org',   'appointed_role', 'active', null,     'dept_a'),
  ('PK-MGR', '11111111-0000-0000-0000-000000000002', 'Synthetic Manager', 'mgr@example.org',  'appointed_role', 'active', null,     'dept_a'),
  ('PK-M1',  '11111111-0000-0000-0000-000000000003', 'Synthetic Member 1','mem1@example.org', 'regular_member', 'active', 'tier_1', 'dept_a'),
  ('PK-M2',  '11111111-0000-0000-0000-000000000004', 'Synthetic Member 2','mem2@example.org', 'regular_member', 'active', 'tier_2', 'dept_b'),
  ('PK-EC1', '11111111-0000-0000-0000-000000000005', 'Synthetic Council 1','ec1@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-EC2', '11111111-0000-0000-0000-000000000006', 'Synthetic Council 2','ec2@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-EC3', '11111111-0000-0000-0000-000000000007', 'Synthetic Council 3','ec3@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-MT',  '11111111-0000-0000-0000-000000000008', 'Synthetic Trustee', 'mt@example.org',   'appointed_role', 'active', null,     'dept_a');

insert into public.member_departments (member_id, department_id) values
  ('PK-HR', 'dept_a'), ('PK-MGR', 'dept_a'), ('PK-M1', 'dept_a'), ('PK-M2', 'dept_b'),
  ('PK-EC1', 'dept_a'), ('PK-EC2', 'dept_a'), ('PK-EC3', 'dept_a'), ('PK-MT', 'dept_a');

insert into public.role_assignments (member_id, role_code, department_id)
select m, 'regular_member', null from unnest(array['PK-HR','PK-MGR','PK-M1','PK-M2','PK-EC1','PK-EC2','PK-EC3','PK-MT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-HR', 'hr_admin', null), ('PK-MGR', 'department_manager', 'dept_a'),
  ('PK-EC1', 'executive_council', null), ('PK-EC2', 'executive_council', null), ('PK-EC3', 'executive_council', null),
  ('PK-MT', 'managing_trustee', null);

insert into public.onboarding_templates (template_id, scope_type, scope_id, title) values
  ('organisation_v1', 'organisation', 'project_kitab', 'Project Kitab induction'),
  ('department_dept_a_v1', 'department', 'dept_a', 'Department A induction');
insert into public.onboarding_template_items (template_id, item_id, title, description, estimated_minutes) values
  ('organisation_v1', 'org_purpose', 'Understand Project Kitab', 'Read the introduction.', 5),
  ('organisation_v1', 'org_portal', 'Navigate the portal', 'Open your profile page.', 5),
  ('department_dept_a_v1', 'dept_intro', 'Meet your department', 'Read the department brief.', 10);

-- =============================================================== OUTSIDER ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000009"}', false);
set role authenticated;
select test.ok((api.my_profile() ->> 'code') = 'NOT_PROVISIONED', 'outsider Google account is not provisioned');
select test.ok((select count(*) from public.departments) = 0, 'outsider cannot read departments (SEC-005 fixed)');
select test.ok((select count(*) from public.members) = 0, 'outsider cannot read members');
select test.ok((api.claim_invitation() ->> 'code') = 'NOT_PROVISIONED', 'outsider has no invitation to claim');
reset role;

-- ========================================================= DIRECT WRITES ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($$update public.members set tier = 'tier_3' where member_id = 'PK-M1'$$, 'permission denied');
select test.expect_error($$insert into public.role_assignments (member_id, role_code) values ('PK-M1', 'hr_admin')$$, 'permission denied');
select test.expect_error($$insert into public.notifications (recipient_member_id, module, event_type, title, body) values ('PK-M2','x','x','x','x')$$, 'permission denied');
select test.expect_error($$select app.notify('PK-M2', 'x', 'x', 'spoof', 'spoof')$$, 'permission denied');
select test.expect_error($$select app.apply_appointment('EAP-X')$$, 'permission denied');
select test.ok((select count(*) from public.members) = 1, 'regular member sees only own member row');
select test.ok((select count(*) from public.member_invitations) = 0, 'regular member cannot see invitations');
select test.ok((select count(*) from public.departments) = 2, 'active member can read departments');
select test.expect_error($$select api.hr_set_member_status('PK-M2', 'suspended', 'Trying without permission')$$, 'HR_NOT_AUTHORISED');
reset role;

-- ============================================================= INVITATION ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.admin_create_invitation('Synthetic Invitee', 'Invitee@Example.org', 'tier_1', array['dept_a'], 'dept_a',
                'Approved recruitment for synthetic test') ->> 'ok')::boolean, 'HR creates invitation');
select test.expect_error($$select api.admin_create_invitation('Dup', 'invitee@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Duplicate invitation attempt')$$,
                         'ADMIN_INVITATION_ALREADY_EXISTS');
select test.ok((select count(*) from public.members) >= 9, 'HR sees the whole directory');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000010"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'linked')::boolean, 'invitee links on first sign-in');
select test.ok((api.claim_invitation() ->> 'linked')::boolean = false, 'claim is idempotent');
select test.ok(app.has_capability('work.submit.self'), 'linked member receives regular self-service capabilities');
select test.ok(not app.has_capability('hr.members.read'), 'linked member receives no admin capability');
select test.ok((select count(*) from public.notifications) = 1, 'welcome notification delivered to own inbox');
reset role;

-- ================================================ SEC-001: SCOPE SEPARATION ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.hr_update_member_departments('PK-MGR', array['dept_a','dept_b'], 'dept_a', 'Joins department B as a member') ->> 'ok')::boolean,
               'HR may change department MEMBERSHIP of an appointed member');
select test.expect_error($$select api.hr_update_member_departments('PK-HR', array['dept_b'], 'dept_b', 'Changing my own departments')$$, 'HR_SELF_CHANGE_NOT_ALLOWED');
select test.expect_error($$select api.hr_set_member_status('PK-MGR', 'suspended', 'Suspend an appointed member')$$, 'HR_APPOINTED_MEMBER_STATUS_CHANGE_NOT_ALLOWED');
select test.expect_error($$select api.hr_change_member_tier('PK-M1', 'tier_3', 'Skipping a tier level')$$, 'HR_TIER_STEP_INVALID');
reset role;

-- ==================================================================== WORK ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok(not app.has_department_capability('work.assign.department', 'dept_b'),
               'membership of dept_b did NOT grant management authority there (SEC-001 fixed)');
select test.expect_error($$select api.create_work_assignment('dept_b', 'PK-M2', 'Prepare report', 'Prepare the monthly report.', null)$$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select test.expect_error($$select api.create_work_assignment('dept_a', 'PK-M2', 'Prepare report', 'Prepare the monthly report.', null)$$, 'WORK_MEMBER_OUT_OF_DEPARTMENT');
select test.expect_error($$select api.create_work_assignment('dept_a', 'PK-MGR', 'Self task', 'Assigning to myself here.', null)$$, 'CANNOT_ASSIGN_TO_SELF');
select api.create_work_assignment('dept_a', 'PK-M1', 'Prepare reading list', 'Prepare the reading list for next week.', current_date + 7, 'high');
select test.ok((select count(*) from api.department_roster('dept_a')) >= 2, 'manager reads limited roster for own department');
select test.expect_error($$select * from api.department_roster('dept_b')$$, 'DEPARTMENT_OUT_OF_SCOPE');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) from public.work_assignments) = 0, 'member 2 cannot see member 1 assignment');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.start_my_work((select assignment_id from public.work_assignments limit 1));
select test.expect_error($$select api.submit_my_work((select assignment_id from public.work_assignments limit 1), 'Done', 'http://insecure.example')$$, 'INVALID_WORK_EVIDENCE_URL');
select api.submit_my_work((select assignment_id from public.work_assignments limit 1), 'List attached.', 'https://docs.example.org/list');
select test.expect_error($$select api.submit_my_work((select assignment_id from public.work_assignments limit 1), 'Double click', null)$$, 'WORK_STATUS_NOT_SUBMITTABLE');
select test.expect_error($$select api.review_work_submission((select submission_id from public.work_submissions limit 1), 'approve', '')$$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.review_work_submission((select submission_id from public.work_submissions limit 1), 'approve', 'Looks good') ->> 'status') = 'approved',
               'manager approves submission in own department');
select test.expect_error($$select api.review_work_submission((select submission_id from public.work_submissions limit 1), 'approve', '')$$, 'WORK_SUBMISSION_NOT_CURRENT');
reset role;

-- ============================================================= ONBOARDING ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($$select api.set_onboarding_item('department_dept_b_v1', 'x', true)$$, 'ONBOARDING_SCOPE_DENIED');
select api.set_onboarding_item('organisation_v1', 'org_purpose', true);
select api.set_onboarding_item('organisation_v1', 'org_portal', true);
select test.ok((api.set_onboarding_item('department_dept_a_v1', 'dept_intro', true) ->> 'pendingReview')::boolean, 'all items complete → pending review');
select api.set_onboarding_item('department_dept_a_v1', 'dept_intro', false);
select api.set_onboarding_item('department_dept_a_v1', 'dept_intro', true);
reset role;
select test.ok((select count(*) = 5 and min(n) = 2 and max(n) = 2 from (
                 select recipient_member_id, count(*) n from public.notifications
                 where event_type = 'onboarding.member_completed' group by 1) x),
               'HR + 3 Council reviewers + the Managing Trustee (migration 6900) each notified once per transition into pending review (not on every tick)');
-- DATA-002: dept_b and tier templates do not exist, yet member 2's plan still resolves
-- (organisation items only) instead of failing the whole onboarding page.
select test.ok((select total = 2 from app.onboarding_counts('PK-M2')), 'missing department/tier templates do not break onboarding (DATA-002 fixed)');

-- ============================================================= GOVERNANCE ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.council_propose_policy('{"appointmentApprovalsRequired":1,"councilAppointmentApprovalsRequired":2,"decisionQuorumPercent":50,"decisionApprovalPercent":51,"minimumVotingDays":0}',
                                  'Initial governance policy for synthetic test');
select test.expect_error($$select api.council_review_policy((select proposal_id from public.governance_policy_proposals limit 1), 'approve', 'Approving my own proposal')$$, 'EXEC_POLICY_ALREADY_VOTED');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000008"}', false);
set role authenticated;
select test.ok(app.can_read_council(), 'Managing Trustee can read the Council centre');
select test.ok((api.council_review_policy((select proposal_id from public.governance_policy_proposals limit 1), 'approve', 'Trustee approving policy') ->> 'status') = 'pending_approval',
               'Managing Trustee votes on policy (migration 9000)');
-- The Managing Trustee has the Council's member powers, so can invite (migration 6900).
select test.ok((api.admin_create_invitation('X Person', 'x@example.org', 'tier_1', array['dept_a'], 'dept_a', 'Trustee inviting a member')) is not null, 'Managing Trustee can invite a member');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((api.council_review_policy((select proposal_id from public.governance_policy_proposals limit 1), 'approve', 'Agreed initial policy') ->> 'status') = 'pending_approval',
               'a policy waits until every Council voter has voted (migration 8300)');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((api.council_review_policy((select proposal_id from public.governance_policy_proposals limit 1), 'approve', 'Agreed initial policy') ->> 'status') = 'approved',
               'the last Council voter settles the policy');
reset role;

-- Appoint member 2 as Department Manager of dept_b (1 approval required by policy).
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.council_request_appointment('appoint', 'PK-M2', 'department_manager', array['dept_b'], 'Appoint a manager for Department B');
select test.expect_error($$select api.council_request_appointment('appoint', 'PK-EC1', 'hr_admin', null, 'Appointing myself to HR')$$, 'EXEC_SELF_APPOINTMENT_BLOCKED');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) from public.appointment_requests) = 1, 'target can see their own pending appointment');
select test.expect_error($$select api.council_review_appointment((select request_id from public.appointment_requests limit 1), 'approve', 'Approving my own appointment')$$, 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where status = 'pending_approval'), 'approve', 'Qualified candidate') ->> 'status') = 'applied',
               'appointment applied after required approvals');
reset role;
select test.ok((select member_type = 'appointed_role' and tier is null from public.members where member_id = 'PK-M2'), 'appointee is now an appointed role');

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok(app.has_department_capability('work.assign.department', 'dept_b'), 'new manager holds dept_b authority');
select test.ok(not app.has_department_capability('work.assign.department', 'dept_a'), 'new manager holds no dept_a authority');
reset role;

-- SEC-002: revocation in-app. Without a return tier the last-role revocation is refused (and rolls back).
begin;
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.council_request_appointment('revoke', 'PK-M2', 'department_manager', null, 'Manager stepping down this month');
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000007"}', false);
select test.expect_error($$select api.council_review_appointment((select request_id from public.appointment_requests where status = 'pending_approval'), 'approve', 'Agree with stepping down')$$,
                         'EXEC_RETURN_TIER_REQUIRED');
rollback;

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.council_request_appointment('revoke', 'PK-M2', 'department_manager', null, 'Manager stepping down this month', 'tier_2');
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000007"}', false);
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where status = 'pending_approval'), 'approve', 'Agree with stepping down') ->> 'status') = 'applied',
               'revocation applied in-app (SEC-002 fixed)');
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000004"}', false);
select test.ok(not app.has_department_capability('work.assign.department', 'dept_b'), 'revoked manager lost dept_b authority immediately');
reset role;
select test.ok((select member_type = 'regular_member' and tier = 'tier_2' from public.members where member_id = 'PK-M2'), 'member returns to regular tier_2');

-- Resolutions and voting
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000005"}', false);
set role authenticated;
select api.council_create_decision('Adopt reading programme', 'Adopt the synthetic reading programme for the next quarter.', 'strategic', false);
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000006"}', false);
select api.council_vote((select decision_id from public.council_decisions limit 1), 'approve', 'Supports our mission');
select test.expect_error($$select api.council_vote((select decision_id from public.council_decisions limit 1), 'reject', 'Changing my mind now')$$, 'EXEC_VOTE_ALREADY_RECORDED');
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000005"}', false);
select test.expect_error($$select api.council_resolve_decision((select decision_id from public.council_decisions limit 1), 'Closing with one vote')$$, 'EXEC_DECISION_QUORUM_NOT_MET');
-- The Managing Trustee votes on resolutions too (migration 9000).
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000008"}', false);
select test.ok((api.council_vote((select decision_id from public.council_decisions limit 1), 'approve', 'Trustee supports it') ->> 'ok')::boolean,
               'Managing Trustee votes on a resolution (migration 9000)');
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000007"}', false);
select api.council_vote((select decision_id from public.council_decisions limit 1), 'approve', 'Agree with proposal');
select test.ok((api.council_resolve_decision((select decision_id from public.council_decisions limit 1), 'Recorded at synthetic meeting') ->> 'status') = 'approved',
               'resolution approved once quorum and threshold met');
reset role;

-- =========================================================== VOLUNTEERING ==
-- (submission RPC not yet ported; insert a pending entry as the owner)
insert into public.volunteering_entries (entry_id, member_id, department_id, rule_group, activity_id, activity_label, rule_version,
  activity_date, activity_completed_at, calculated_hours, max_awarded_hours, output_description, review_route, late_band, review_due_at)
values ('VH-TEST1', 'PK-M1', 'dept_a', 'content_writing', 'article', 'Article', 'PK-VOLUNTEERING-2025-v1',
  current_date, now(), 16, 16, 'Wrote a synthetic article for testing.', 'department_manager', 'on_time', now() + interval '5 days');

select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) from public.volunteering_entries) = 0, 'other member cannot see the entry');
select test.expect_error($$select api.review_volunteering_entry('VH-TEST1', 'approve', null, '', true)$$, 'VOLUNTEERING_REVIEW_NOT_AUTHORISED');
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000002"}', false);
select test.expect_error($$select api.review_volunteering_entry('VH-TEST1', 'adjust', 20, 'Raising the award', true)$$, 'VOLUNTEERING_AWARD_OUT_OF_RANGE');
select test.ok((api.review_volunteering_entry('VH-TEST1', 'approve', null, '', true) ->> 'approvedHours')::numeric = 16, 'department manager approves 16 hours');
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000003"}', false);
select test.ok((select total_approved_hours = 16 and highest_milestone_level = 1 from public.volunteering_ledgers), 'derived ledger shows 16 hours and milestone level 1');
select test.ok((select count(*) from public.volunteering_ledgers) = 1, 'member sees only own ledger row');
reset role;

-- =========================================================== NOTIFICATIONS ==
select set_config('request.jwt.claims', '{"sub":"11111111-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from public.notifications where is_read = false) >= 2, 'member 1 has unread notifications');
select test.ok((api.mark_notification_read((select notification_id from public.notifications where recipient_member_id = 'PK-EC1' limit 1)) ->> 'updated')::int = 0,
               'cannot mark another member''s notification');
select api.mark_all_notifications_read();
select test.ok((select count(*) from public.notifications where is_read = false) = 0, 'mark all read clears every unread item');
reset role;

-- ================================================================= AUDIT ==
select test.ok((select count(*) from public.audit_log) > 20, 'workflow steps wrote audit events');
select test.expect_error($$update public.audit_log set reason = 'tampered'$$, 'AUDIT_LOG_IS_APPEND_ONLY');
select test.expect_error($$delete from public.audit_log$$, 'AUDIT_LOG_IS_APPEND_ONLY');

\echo ALL TESTS PASSED
