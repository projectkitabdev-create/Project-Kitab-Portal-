-- =============================================================================
-- Migration 0700: divisions/departments, onboarding template publishing and
-- Trustee sign-off on major decisions. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- ---------------------------------------------------------------- fixtures --
-- Starting structure is created as the database owner; everything after uses the api.
insert into public.divisions (division_id, name) values ('seed_division', 'Seed Division');
insert into public.departments (division_id, department_id, name) values ('seed_division', 'seed_dept', 'Seed Department');

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('33333333-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'mem1@example.org'), (3, 'ec1@example.org'), (4, 'mt@example.org')) v(n, e);

insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR', '33333333-0000-0000-0000-000000000001', 'Synthetic HR',       'hr@example.org',   'appointed_role', 'active', null,     'seed_dept'),
  ('PK-M1', '33333333-0000-0000-0000-000000000002', 'Synthetic Member',   'mem1@example.org', 'regular_member', 'active', 'tier_1', 'seed_dept'),
  ('PK-EC', '33333333-0000-0000-0000-000000000003', 'Synthetic Council',  'ec1@example.org',  'appointed_role', 'active', null,     'seed_dept'),
  ('PK-MT', '33333333-0000-0000-0000-000000000004', 'Synthetic Trustee',  'mt@example.org',   'appointed_role', 'active', null,     'seed_dept');
insert into public.member_departments (member_id, department_id)
select m, 'seed_dept' from unnest(array['PK-HR', 'PK-M1', 'PK-EC', 'PK-MT']) m;
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-HR', 'PK-M1', 'PK-EC', 'PK-MT']) m;
insert into public.role_assignments (member_id, role_code) values
  ('PK-HR', 'hr_admin'), ('PK-EC', 'executive_council'), ('PK-MT', 'managing_trustee');
insert into public.onboarding_runs (member_id) select m from unnest(array['PK-HR', 'PK-M1', 'PK-EC', 'PK-MT']) m;

-- ============================================================ STRUCTURE ==
select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_save_division('create', 'outreach', 'Outreach', 'division', 'active', 1, 'Member tries to add a division')$q$, 'ADMIN_GOV_NOT_AUTHORISED');
select test.expect_error($q$insert into public.divisions (division_id, name) values ('sneaky', 'Sneaky')$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.admin_save_division('create', 'Outreach', 'Outreach Division', 'division', 'active', 2, 'New division for outreach work') ->> 'id') = 'outreach',
               'HR creates a division (ID normalised to lower case)');
select test.expect_error($q$select api.admin_save_division('create', 'outreach', 'Outreach again', 'division', 'active', 2, 'Creating the same ID twice')$q$, 'ADMIN_STRUCTURE_ID_EXISTS');
select test.expect_error($q$select api.admin_save_division('update', 'nowhere', 'Nowhere', 'division', 'active', 0, 'Updating a missing division')$q$, 'ADMIN_STRUCTURE_RECORD_NOT_FOUND');
select test.expect_error($q$select api.admin_save_division('create', 'bad id', 'Bad', 'division', 'active', 0, 'Spaces are not allowed in IDs')$q$, 'ADMIN_STRUCTURE_ID_INVALID');
select test.expect_error($q$select api.admin_save_division('create', 'pr', 'PR Division', 'division', 'active', 0, 'short')$q$, 'ADMIN_REASON_REQUIRED');
select test.expect_error($q$select api.admin_save_division('create', 'pr', 'PR Division', 'division', 'active', 1000, 'Sort order out of range')$q$, 'ADMIN_SORT_ORDER_INVALID');
select test.expect_error($q$select api.admin_save_division('create', 'pr', 'PR Division', 'committee', 'active', 1, 'Unsupported grouping type')$q$, 'ADMIN_GROUPING_TYPE_INVALID');
select test.expect_error($q$select api.admin_save_division('create', 'pr', 'PR Division', 'division', 'archived', 1, 'Unsupported status value')$q$, 'ADMIN_STRUCTURE_STATUS_INVALID');

select test.ok((api.admin_save_department('create', 'outreach_events', 'Outreach Events', 'outreach', 'Runs book drives.', 'active', 1,
                'New department for outreach events') ->> 'status') = 'active', 'HR creates a department in an active division');
select test.expect_error($q$select api.admin_save_department('create', 'orphan', 'Orphan Dept', 'no_such_division', '', 'active', 0, 'Division does not exist')$q$, 'ADMIN_DIVISION_UNAVAILABLE');
select test.expect_error($q$select api.admin_save_division('update', 'outreach', 'Outreach Division', 'division', 'inactive', 2, 'Archive a division that has departments')$q$, 'ADMIN_DIVISION_HAS_ACTIVE_DEPARTMENTS');
select test.expect_error($q$select api.admin_save_department('update', 'seed_dept', 'Seed Department', 'seed_division', '', 'inactive', 0, 'Archive a department with members')$q$, 'ADMIN_DEPARTMENT_IN_USE');
select test.ok((api.admin_save_department('update', 'seed_dept', 'Seed Department', 'outreach', '', 'active', 0, 'Move a department with members')
                -> 'impact' ->> 'activeMembers')::int > 0, 'a department in use can move to another division (impact reported)');
select test.ok((select division_id from public.departments where department_id = 'seed_dept') = 'outreach', 'the move took effect');
select api.admin_save_department('update', 'seed_dept', 'Seed Department', 'seed_division', '', 'active', 0, 'Move it back for the rest of the test');
select test.ok((api.admin_save_department('update', 'outreach_events', 'Outreach Events', 'outreach', 'Runs book drives.', 'inactive', 1,
                'No longer needed this term') -> 'impact' ->> 'activeMembers')::int = 0, 'an unused department can be archived (impact reported)');
select test.ok((api.admin_save_division('update', 'outreach', 'Outreach Division', 'division', 'inactive', 2,
                'Archive now that its department is inactive') ->> 'status') = 'inactive', 'a division with only inactive departments can be archived');
select test.expect_error($q$select api.admin_save_department('create', 'later', 'Later Dept', 'outreach', '', 'active', 0, 'Division is archived now')$q$,
                         'ADMIN_DIVISION_UNAVAILABLE');
reset role;
select test.ok((select count(*) from public.audit_log where event_type in ('admin.division_created', 'admin.department_created', 'admin.department_updated')) >= 3,
               'structure changes are audited');

-- =========================================================== ONBOARDING ==
select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_publish_onboarding_template('organisation', 'project_kitab', 'Induction', 'Everyone completes this.', '[{"id":"a","title":"Step","description":"Do the step.","estimatedMinutes":5}]', true, 'Member tries to publish')$q$, 'ADMIN_GOV_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_publish_onboarding_template('organisation', 'project_kitab', 'Induction', 'Everyone completes this.', '[{"id":"a","title":"Step","description":"Do the step.","estimatedMinutes":5}]', false, 'Content not yet approved')$q$, 'ADMIN_ONBOARDING_CONTENT_APPROVAL_REQUIRED');
select test.expect_error($q$select api.admin_publish_onboarding_template('organisation', 'everyone', 'Induction', 'Everyone completes this.', '[{"id":"a","title":"Step","description":"Do the step.","estimatedMinutes":5}]', true, 'Unsupported organisation scope')$q$, 'ADMIN_ONBOARDING_SCOPE_INVALID');
select test.expect_error($q$select api.admin_publish_onboarding_template('department', 'outreach_events', 'Dept induction', 'For the department.', '[{"id":"a","title":"Step","description":"Do the step.","estimatedMinutes":5}]', true, 'Department is archived')$q$, 'ADMIN_DEPARTMENT_UNAVAILABLE');
select test.expect_error($q$select api.admin_publish_onboarding_template('organisation', 'project_kitab', 'Induction', 'Everyone completes this.', '[]', true, 'No steps at all here')$q$, 'ADMIN_ONBOARDING_ITEMS_INVALID');
select test.expect_error($q$select api.admin_publish_onboarding_template('organisation', 'project_kitab', 'Induction', 'Everyone completes this.', '[{"id":"a","title":"Step","description":"Do the step.","estimatedMinutes":5},{"id":"a","title":"Again","description":"Same ID again.","estimatedMinutes":5}]', true, 'Duplicate step IDs here')$q$, 'ADMIN_ONBOARDING_DUPLICATE_ITEM');
select test.expect_error($q$select api.admin_publish_onboarding_template('organisation', 'project_kitab', 'Induction', 'Everyone completes this.', '[{"id":"a","title":"Step","description":"Do the step.","estimatedMinutes":0}]', true, 'Zero minutes is invalid')$q$, 'ADMIN_ONBOARDING_ITEM_INVALID');
select test.ok((api.admin_publish_onboarding_template('organisation', 'project_kitab', 'Project Kitab induction', 'Every member completes these steps.',
                '[{"id":"read_code","title":"Read the code of conduct","description":"Read and accept it.","estimatedMinutes":10},
                  {"id":"meet_team","title":"Meet your team","description":"Join an intro call.","estimatedMinutes":30}]', true,
                'First organisation-wide induction') ->> 'templateId') = 'organisation_v1', 'HR publishes the organisation template (old-build ID scheme)');
reset role;
select test.ok((select version from public.onboarding_templates where template_id = 'organisation_v1') = 1
               and (select count(*) from public.onboarding_template_items where template_id = 'organisation_v1') = 2, 'version 1 with two steps');

-- A member completes one step, then HR publishes version 2: the member's run reopens.
select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.set_onboarding_item('organisation_v1', 'read_code', true);
reset role;
select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.admin_publish_onboarding_template('organisation', 'project_kitab', 'Project Kitab induction', 'Every member completes these steps.',
                '[{"id":"read_code","title":"Read the code of conduct","description":"Read and accept it.","estimatedMinutes":10},
                  {"id":"meet_team","title":"Meet your team","description":"Join an intro call.","estimatedMinutes":30},
                  {"id":"portal_tour","title":"Tour the portal","description":"Open each workspace.","estimatedMinutes":15}]', true,
                'Added the portal tour step') ->> 'reopenedRuns')::int = 4, 'version 2 reopens every active member''s run');
reset role;
select test.ok((select version from public.onboarding_templates where template_id = 'organisation_v1') = 2
               and (select count(*) from public.onboarding_template_items where template_id = 'organisation_v1') = 3, 'version 2 replaces the steps');
select test.ok((select status = 'in_progress' and reopen_reason like 'A new onboarding template version (2)%' from public.onboarding_runs where member_id = 'PK-M1'),
               'a member with progress is reopened as in progress with the old-build reason');
select test.ok(exists (select 1 from public.onboarding_item_completions where member_id = 'PK-M1' and item_id = 'read_code'),
               'completed steps are kept across versions (stable item IDs)');

select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.admin_publish_onboarding_template('tier', 'tier_1', 'Tier 1 foundations', 'Steps for Tier 1 members.',
                '[{"id":"buddy","title":"Meet your buddy","description":"Say hello to your buddy.","estimatedMinutes":15}]', true,
                'Tier 1 starter steps') ->> 'reopenedRuns')::int = 1, 'a tier template reopens only members of that tier');
select test.ok((api.admin_publish_onboarding_template('role', 'executive_council', 'Council induction', 'Steps for Council members.',
                '[{"id":"charter","title":"Read the charter","description":"Read the Council charter.","estimatedMinutes":20}]', true,
                'Council starter steps') ->> 'templateId') = 'role_executive_council_v1', 'role templates use the role_<code>_v1 ID');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'admin.onboarding_template_published'), 'publishing is audited');

-- ======================================================= TRUSTEE SIGN-OFF ==
insert into public.governance_policies (version, appointment_approvals_required, council_appointment_approvals_required,
       decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, proposal_id, approved_by_member_id)
values (1, 1, 2, 50, 51, true, 'EGP-SEED', 'PK-EC');
insert into public.council_decisions (decision_id, title, summary, category, is_major, status, policy_version, quorum_percent,
       approval_percent, founder_signoff_required, requested_by_member_id) values
  ('ECD-A', 'Open a second library', 'Open a second community library in the new district.', 'strategic', true,
   'awaiting_trustee_signoff', 1, 50, 51, true, 'PK-EC'),
  ('ECD-B', 'Partner with a school', 'Formal partnership with a local school for reading hours.', 'partnership', true,
   'awaiting_trustee_signoff', 1, 50, 51, true, 'PK-EC'),
  ('ECD-C', 'Trustee raised this one', 'A decision raised by the Trustee who cannot sign it off.', 'policy', true,
   'awaiting_trustee_signoff', 1, 50, 51, true, 'PK-MT');

select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.trustee_decide_decision('ECD-A', 'approve', 'Council member is not the Trustee')$q$, 'EXEC_TRUSTEE_SIGNOFF_REQUIRED');
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.trustee_decide_decision('ECD-A', 'approve', 'short')$q$, 'EXEC_REVIEW_NOTE_REQUIRED');
select test.expect_error($q$select api.trustee_decide_decision('ECD-C', 'approve', 'Signing off my own decision')$q$, 'EXEC_SELF_REVIEW_BLOCKED');
select test.ok((api.trustee_decide_decision('ECD-A', 'approve', 'Approved: fits the strategy') ->> 'status') = 'approved', 'Trustee signs off a major decision');
select test.expect_error($q$select api.trustee_decide_decision('ECD-A', 'approve', 'Signing off a second time')$q$, 'EXEC_TRUSTEE_SIGNOFF_NOT_PENDING');
select test.ok((api.trustee_decide_decision('ECD-B', 'reject', 'Not this year, revisit in spring') ->> 'status') = 'not_approved', 'Trustee can decline (DATA-005)');
reset role;
select test.ok((select trustee_signed_by_member_id = 'PK-MT' and trustee_signed_at is not null and trustee_note is not null
                  from public.council_decisions where decision_id = 'ECD-A'), 'sign-off records who, when and why');
select test.ok((select count(*) from public.notifications where recipient_member_id = 'PK-EC'
                  and event_type in ('executive.major_decision_approved', 'executive.major_decision_declined')) = 2, 'the requester is notified of each outcome');
select test.ok((select count(*) from public.audit_log where event_type like 'executive.major_decision_trustee_%') = 2, 'Trustee decisions are audited');

\echo ALL TESTS PASSED
