-- =============================================================================
-- Migration 1300: HR review of a member's completed onboarding. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values ('programmes', 'dept_a', 'Department A');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('88888888-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'm1@example.org'), (3, 'm2@example.org'), (4, 'mgr@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR',  '88888888-0000-0000-0000-000000000001', 'Synthetic HR',       'hr@example.org',  'appointed_role', 'active', null,     'dept_a'),
  ('PK-M1',  '88888888-0000-0000-0000-000000000002', 'Synthetic Member',   'm1@example.org',  'regular_member', 'active', 'tier_1', 'dept_a'),
  ('PK-M2',  '88888888-0000-0000-0000-000000000003', 'Synthetic Member 2', 'm2@example.org',  'regular_member', 'active', 'tier_1', 'dept_a'),
  ('PK-MGR', '88888888-0000-0000-0000-000000000004', 'Synthetic Manager',  'mgr@example.org', 'appointed_role', 'active', null,     'dept_a');
insert into public.member_departments (member_id, department_id) select m, 'dept_a' from unnest(array['PK-HR', 'PK-M1', 'PK-M2', 'PK-MGR']) m;
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-HR', 'PK-M1', 'PK-M2', 'PK-MGR']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-HR', 'hr_admin', null), ('PK-MGR', 'department_manager', 'dept_a');
insert into public.onboarding_runs (member_id) select m from unnest(array['PK-HR', 'PK-M1', 'PK-M2', 'PK-MGR']) m;
insert into public.onboarding_templates (template_id, scope_type, scope_id, title) values ('organisation_v1', 'organisation', 'project_kitab', 'Project Kitab induction');
insert into public.onboarding_template_items (template_id, item_id, title, description, estimated_minutes) values
  ('organisation_v1', 'read_code', 'Read the code', 'Read and accept the code.', 10),
  ('organisation_v1', 'meet_team', 'Meet the team', 'Join an introduction call.', 20);

-- Member 1 finishes everything; Member 2 finishes half.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.set_onboarding_item('organisation_v1', 'read_code', true);
select api.set_onboarding_item('organisation_v1', 'meet_team', true);
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.set_onboarding_item('organisation_v1', 'read_code', true);
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_review_onboarding('PK-M1', 'approve', '')$q$, 'HR_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_review_onboarding('PK-HR', 'approve', '')$q$, 'HR_SELF_ONBOARDING_REVIEW_NOT_ALLOWED');
select test.expect_error($q$select api.hr_review_onboarding('PK-M1', 'maybe', '')$q$, 'HR_ONBOARDING_DECISION_INVALID');
select test.expect_error($q$select api.hr_review_onboarding('PK-M1', 'request_changes', 'redo')$q$, 'HR_ONBOARDING_NOTE_REQUIRED');
select test.expect_error($q$select api.hr_review_onboarding('PK-M2', 'approve', '')$q$, 'HR_ONBOARDING_NOT_READY');
select test.expect_error($q$select api.hr_review_onboarding('PK-NOBODY', 'approve', '')$q$, 'HR_MEMBER_NOT_FOUND');
select test.ok((api.hr_review_onboarding('PK-M1', 'request_changes', 'Please rewatch the safeguarding video') ->> 'reviewStatus') = 'changes_requested',
               'HR requests changes with a note');
select test.expect_error($q$select api.hr_review_onboarding('PK-M1', 'approve', '')$q$, 'HR_ONBOARDING_NOT_READY');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-M1' and event_type = 'onboarding.changes_requested' and priority = 'high'),
               'the member is told, as high priority');

-- The member re-ticks a step to resubmit; HR then approves.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.set_onboarding_item('organisation_v1', 'meet_team', false);
select test.ok((api.set_onboarding_item('organisation_v1', 'meet_team', true) ->> 'pendingReview')::boolean, 'the member resubmits by completing the steps again');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.hr_review_onboarding('PK-M1', 'approve', '') ->> 'status') = 'completed', 'HR approves the resubmitted induction');
reset role;
select test.ok((select status = 'completed' and review_status = 'approved' and reviewed_by_member_id = 'PK-HR' from public.onboarding_runs where member_id = 'PK-M1'),
               'the run is completed and approved');
select test.ok((select count(*) from public.onboarding_reviews where member_id = 'PK-M1') = 2, 'both reviews are on record');
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.set_onboarding_item('organisation_v1', 'meet_team', false)$q$, 'ONBOARDING_ALREADY_APPROVED');
reset role;
select test.ok((select count(*) from public.audit_log where event_type in ('hr.onboarding_approved', 'hr.onboarding_changes_requested')) = 2, 'reviews are audited');

\echo ALL TESTS PASSED
