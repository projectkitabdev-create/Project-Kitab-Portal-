-- =============================================================================
-- Founding Council bootstrap tests (fresh database, synthetic identities only).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values ('programmes', 'dept_a', 'Department A');
insert into public.onboarding_templates (template_id, scope_type, scope_id, title) values
  ('organisation_v1', 'organisation', 'project_kitab', 'Project Kitab induction');
insert into public.onboarding_template_items (template_id, item_id, title, description, estimated_minutes) values
  ('organisation_v1', 'org_purpose', 'Understand Project Kitab', 'Read the introduction.', 5);

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
  ('22222222-0000-0000-0000-000000000001', 'founder.one@example.org', now(), '{"provider":"google"}'),
  ('22222222-0000-0000-0000-000000000002', 'founder.two@example.org', now(), '{"provider":"google"}'),
  ('22222222-0000-0000-0000-000000000003', 'new.member@example.org',  now(), '{"provider":"google"}'),
  ('22222222-0000-0000-0000-000000000004', 'third.councillor@example.org', now(), '{"provider":"google"}'),
  ('22222222-0000-0000-0000-000000000005', 'fourth.councillor@example.org', now(), '{"provider":"google"}');

-- ------------------------------------------------ cannot run from the website --
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($$select app.bootstrap_founding_council('[{"displayName":"A B","email":"a@example.org"},{"displayName":"C D","email":"c@example.org"}]')$$,
                         'permission denied');
select test.ok((api.claim_invitation() ->> 'code') = 'NOT_PROVISIONED', 'before bootstrap, a founder has nothing to claim');
reset role;
select set_config('request.jwt.claims', '', false);

-- ------------------------------------------------------- input validation --
select test.expect_error($$select app.bootstrap_founding_council('[{"displayName":"FOUNDER ONE FULL NAME","email":"REPLACE_WITH_FOUNDER_ONE_GOOGLE_EMAIL"},{"displayName":"FOUNDER TWO FULL NAME","email":"REPLACE_WITH_FOUNDER_TWO_GOOGLE_EMAIL"}]')$$,
                         'BOOTSTRAP_EMAIL_INVALID');
select test.expect_error($$select app.bootstrap_founding_council('[{"displayName":"Only One","email":"founder.one@example.org"}]')$$,
                         'BOOTSTRAP_NEEDS_2_TO_5_MEMBERS');
select test.expect_error($$select app.bootstrap_founding_council('[{"displayName":"Founder One","email":"founder.one@example.org"},{"displayName":"Founder Dup","email":"Founder.One@example.org"}]')$$,
                         'BOOTSTRAP_DUPLICATE_EMAIL');

-- ------------------------------------------------------------- happy path --
select test.ok((app.bootstrap_founding_council(
  '[{"displayName":"Founder One","email":"founder.one@example.org"},{"displayName":"Founder Twoo","email":"founder.two@example.org"}]') ->> 'ok')::boolean,
  'bootstrap creates founding invitations');
-- Fix a typo before anyone signs in: re-running replaces the earlier invitations.
select test.ok((app.bootstrap_founding_council(
  '[{"displayName":"Founder One","email":"founder.one@example.org"},{"displayName":"Founder Two","email":"founder.two@example.org"}]') ->> 'ok')::boolean,
  're-run before sign-in is allowed (typo correction)');
select test.ok((select count(*) from public.member_invitations where is_founding and status = 'invited') = 2, 'exactly 2 pending founding invitations');
select test.ok((select display_name from public.members where email_lower = 'founder.two@example.org') = 'Founder Two', 'typo corrected on the placeholder member');
select test.expect_error($$insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id, reason, expires_at, created_by_member_id, role_codes)
                          values ((select member_id from public.members limit 1), 'x@example.org', 'X', 'tier_1', '{dept_a}', 'dept_a', 'Sneaky council invite', now() + interval '1 day', 'X', '{regular_member,executive_council}')$$,
                         'invitation_shape');

-- -------------------------------------------------- founder 1 signs in --
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'linked')::boolean, 'founder 1 links on first Google sign-in');
select test.ok(app.is_council_voter(), 'founder 1 is an Executive Council voter');
select test.ok(app.has_capability('hr.members.manage') and app.has_capability('hr.onboarding.review'), 'Council covers HR capabilities');
select test.ok(app.has_capability('work.submit.self'), 'founder keeps self-service capabilities');
select test.ok((select member_type = 'appointed_role' and tier is null from public.members where member_id = app.current_member_id()), 'founder is an appointed role with no tier');
reset role;
select set_config('request.jwt.claims', '', false);
select test.expect_error($$select app.bootstrap_founding_council('[{"displayName":"Late One","email":"late.one@example.org"},{"displayName":"Late Two","email":"late.two@example.org"}]')$$,
                         'BOOTSTRAP_ALREADY_COMPLETED');

-- -------------------------------------------------- founder 2 signs in --
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.claim_invitation() ->> 'linked')::boolean, 'founder 2 links on first Google sign-in');
select test.ok((select count(*) from public.system_bootstrap_runs) = 2, 'Council can read the bootstrap history (2 runs incl. typo fix)');
reset role;

-- ------------------------------------- Council acting as HR invites a member --
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.admin_create_invitation('Synthetic New Member', 'new.member@example.org', 'tier_1', array['dept_a'], 'dept_a',
                'First synthetic regular member') ->> 'ok')::boolean, 'Council (as HR) invites a regular member');
reset role;
select test.ok((select role_codes = '{regular_member}' and not is_founding from public.member_invitations where email_lower = 'new.member@example.org'),
               'regular invitations carry only the regular_member role');

select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.claim_invitation();
select test.ok(not app.has_capability('admin.members.read'), 'regular member gets no Council or admin capability');
select test.ok((api.set_onboarding_item('organisation_v1', 'org_purpose', true) ->> 'pendingReview')::boolean, 'member completes onboarding');
reset role;
select test.ok((select count(*) from public.notifications where event_type = 'onboarding.member_completed') = 2,
               'both Council members are told onboarding awaits review (Council covers HR)');

-- ------------------------------------------------ governance with 2 councillors --
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.council_propose_policy('{"appointmentApprovalsRequired":1,"councilAppointmentApprovalsRequired":2,"decisionQuorumPercent":50,"decisionApprovalPercent":51}',
                                  'Initial governance policy (synthetic)');
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000002"}', false);
select test.ok((api.council_review_policy((select proposal_id from public.governance_policy_proposals limit 1), 'approve', 'Agreed initial policy') ->> 'status') = 'approved',
               '2 councillors can adopt the first governance policy');
reset role;

-- D8 option (b): while the Council has fewer than 3 voters, a Council appointment needs 1 approval.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier) values
  ('PK-THIRD',  '22222222-0000-0000-0000-000000000004', 'Third Councillor',  'third.councillor@example.org',  'regular_member', 'active', 'tier_1'),
  ('PK-FOURTH', '22222222-0000-0000-0000-000000000005', 'Fourth Councillor', 'fourth.councillor@example.org', 'regular_member', 'active', 'tier_1');
insert into public.role_assignments (member_id, role_code) values ('PK-THIRD', 'regular_member'), ('PK-FOURTH', 'regular_member');

select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.council_request_appointment('appoint', 'PK-THIRD', 'executive_council', null, 'Grow the Council to three members');
select test.expect_error($$select api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = 'PK-THIRD'), 'approve', 'Approving my own request')$$,
                         'EXEC_SELF_REVIEW_BLOCKED');
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000002"}', false);
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = 'PK-THIRD'), 'approve', 'Support growing the Council') ->> 'status') = 'applied',
               'D8(b): with 2 councillors, 1 approval from the other councillor appoints a 3rd');
reset role;
select test.ok((select count(*) from app.council_member_ids()) = 3, 'Council now has 3 voting members');
select test.ok((select (details ->> 'smallCouncilRule')::boolean from public.audit_log
                 where event_type = 'executive.appointment_approval_recorded' order by created_at desc limit 1),
               'audit records that the small-Council rule was used');

-- With 3 councillors the normal policy threshold (2) applies again.
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.council_request_appointment('appoint', 'PK-FOURTH', 'executive_council', null, 'Grow the Council to four members');
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000002"}', false);
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = 'PK-FOURTH'), 'approve', 'First approval for the fourth') ->> 'status') = 'pending_approval',
               'with 3 councillors, one approval is no longer enough');
select set_config('request.jwt.claims', '{"sub":"22222222-0000-0000-0000-000000000004"}', false);
select test.ok((api.council_review_appointment((select request_id from public.appointment_requests where target_member_id = 'PK-FOURTH'), 'approve', 'Second approval for the fourth') ->> 'status') = 'applied',
               'second approval reaches the normal threshold of 2');
reset role;

\echo ALL TESTS PASSED
