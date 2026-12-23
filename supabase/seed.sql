-- =============================================================================
-- Seed: catalogues only (NO member data). Values copied from the current code:
--   AdministrationGovernance.gs PK_ADMIN_CAPABILITY_CATALOG / adminGovDefaultTemplates_
--   Volunteering.gs PK_VOLUNTEERING_MILESTONES
-- Departments/divisions are NOT seeded: they are imported from live Firestore.
-- =============================================================================

insert into public.capabilities (capability_code, label, capability_group, regular_allowed) values
  ('org.overview.read', 'View shared organisation overview', 'Member workspace', true),
  ('department.workspace.read', 'View assigned department workspace', 'Member workspace', true),
  ('onboarding.read.self', 'View own onboarding', 'Member workspace', true),
  ('onboarding.complete.self', 'Complete own onboarding', 'Member workspace', true),
  ('work.read.self', 'View own assignments', 'My Work', true),
  ('work.start.self', 'Start own assignments', 'My Work', true),
  ('work.submit.self', 'Submit own work', 'My Work', true),
  ('volunteer.hours.read.self', 'View own volunteering ledger', 'Volunteering', true),
  ('volunteer.hours.submit.self', 'Submit own volunteering hours', 'Volunteering', true),
  ('work.read.department', 'View work in appointed department scope', 'Department leadership', false),
  ('work.assign.department', 'Assign work in appointed department scope', 'Department leadership', false),
  ('work.review.department', 'Review work in appointed department scope', 'Department leadership', false),
  ('volunteer.hours.review.department', 'Review volunteering hours for appointed departments', 'Department leadership', false),
  ('work.read.all', 'View organisation-wide work aggregates', 'Integrated Operations', false),
  ('work.analytics.all', 'View organisation-wide work analytics', 'Integrated Operations', false),
  ('work.assign.all', 'Assign organisation-wide work', 'Executive authority', false),
  ('work.review.all', 'Review organisation-wide work', 'Executive authority', false),
  ('operations.read.all', 'Open Integrated Operations', 'Integrated Operations', false),
  ('operations.analytics.read', 'View cross-department analytics', 'Integrated Operations', false),
  ('volunteer.hours.review.managers', 'Review manager and director volunteering submissions', 'Integrated Operations', false),
  ('volunteer.hours.review.executive', 'Review Executive Council volunteering submissions', 'Executive Council', false),
  ('campaigns.read.all', 'View Campaigns portfolio', 'Campaigns Division', false),
  ('campaigns.manage', 'Manage campaigns and milestones', 'Campaigns Division', false),
  ('hr.members.read', 'View organisation-wide member records', 'Human Resources', false),
  ('hr.members.manage', 'Manage member records and invitations', 'Human Resources', false),
  ('hr.tiers.manage', 'Manage regular-member tiers', 'Human Resources', false),
  ('hr.onboarding.read', 'View organisation onboarding progress', 'Human Resources', false),
  ('hr.onboarding.review', 'Review member onboarding', 'Human Resources', false),
  ('hr.audit.read', 'View HR and operational audit history', 'Human Resources', false),
  ('hr.volunteering.read', 'View volunteering programme records', 'Human Resources', false),
  ('hr.volunteering.manage', 'Administer legacy window, programme removal and certificates', 'Human Resources', false),
  ('hr.department.members', 'HR for appointed departments: their members'' records, leave, onboarding and conduct', 'Human Resources', false),
  ('admin.members.read', 'View administration records', 'Executive Council', false),
  ('admin.members.manage', 'Manage administration and approve privileged access requests', 'Executive Council', false),
  ('executive.major_decision.signoff', 'Provide Managing Trustee sign-off on major Council decisions', 'Managing Trustee', false);

insert into public.role_definitions (role_code, name, description, member_type, scope_kind, is_protected, is_council_role) values
  ('regular_member', 'Member', 'Self-service member workspace. Tier changes interface complexity, not authority.', 'regular_member', 'organisation', false, false),
  ('department_manager', 'Department Manager', 'Appointed, department-scoped assignment and review access.', 'appointed_role', 'department', true, false),
  ('department_director', 'Department Director', 'Appointed, department-scoped leadership and review access.', 'appointed_role', 'department', true, false),
  ('division_director', 'Division Director', 'Appointed leadership across one division. Appoint it to each department in the division.', 'appointed_role', 'department', true, false),
  ('acting_manager', 'Acting Manager', 'Temporary, explicitly appointed department management access.', 'appointed_role', 'department', true, false),
  ('hr_admin', 'HR Lead (organisation-wide)', 'Organisation-wide HR: held by the HR Director and the HR Manager.', 'appointed_role', 'organisation', true, false),
  ('department_hr', 'Department HR', 'HR for the departments it is appointed to: their members'' records, leave, onboarding, volunteering and conduct.', 'appointed_role', 'department', true, false),
  ('integrated_operations', 'Integrated Operations', 'Cross-department analytics and manager-hours review.', 'appointed_role', 'organisation', true, false),
  ('integrated_operations_director', 'Integrated Operations Director', 'The IO Director step of the escalation ladder. Held together with the Integrated Operations role.', 'appointed_role', 'organisation', true, false),
  ('campaigns_leadership', 'Campaigns Leadership', 'Organisation-wide Campaigns Division authority.', 'appointed_role', 'organisation', true, false),
  ('executive_council', 'Executive Council', 'Highest organisational authority; Council votes and approvals.', 'appointed_role', 'organisation', true, true),
  ('managing_trustee', 'Founder / Managing Trustee', 'Trust-level oversight and final sign-off where policy requires it.', 'appointed_role', 'organisation', true, true);

insert into public.role_capabilities (role_code, capability_code)
select 'regular_member', capability_code from public.capabilities where regular_allowed;

insert into public.role_capabilities (role_code, capability_code)
select r, c from unnest(array['department_manager', 'department_director', 'division_director', 'acting_manager']) r,
               unnest(array['work.read.department', 'work.assign.department', 'work.review.department', 'volunteer.hours.review.department']) c;

insert into public.role_capabilities (role_code, capability_code)
select 'hr_admin', c from unnest(array['hr.members.read', 'hr.members.manage', 'hr.tiers.manage', 'hr.onboarding.read',
  'hr.onboarding.review', 'hr.audit.read', 'hr.volunteering.read', 'hr.volunteering.manage']) c;

insert into public.role_capabilities (role_code, capability_code)
select 'integrated_operations', c from unnest(array['operations.read.all', 'operations.analytics.read', 'work.read.all',
  'work.analytics.all', 'volunteer.hours.review.managers']) c;

insert into public.role_capabilities (role_code, capability_code)
select 'campaigns_leadership', c from unnest(array['campaigns.read.all', 'campaigns.manage']) c;

insert into public.role_capabilities (role_code, capability_code)
select 'executive_council', c from unnest(array['admin.members.read', 'admin.members.manage', 'hr.members.read', 'hr.members.manage',
  'hr.tiers.manage', 'hr.onboarding.read', 'hr.onboarding.review', 'hr.audit.read', 'hr.volunteering.read', 'hr.volunteering.manage',
  'operations.read.all', 'operations.analytics.read', 'work.read.all', 'work.analytics.all', 'work.assign.all', 'work.review.all',
  'campaigns.read.all', 'campaigns.manage', 'volunteer.hours.review.managers', 'volunteer.hours.review.executive']) c;

-- DECISION D3 (README): today the Managing Trustee template lists ~21 capabilities, but most
-- are INERT because HR/Campaigns/IO/Department modules exclude the role. In this model every
-- template capability is honoured, so the draft grants MT only what it can actually use today.
-- Owner to confirm before migration.
insert into public.role_capabilities (role_code, capability_code)
select 'managing_trustee', c from unnest(array['admin.members.read', 'admin.members.manage', 'executive.major_decision.signoff']) c;

-- Levels as decided on 2026-12-02 (migration 1800): certificate at 10 h and LOR at 20 h, per the
-- Volunteer Management deck; the higher recognition levels stay above 20 h.
insert into public.volunteering_milestones (level, hours, title, signer, meaning) values
  (1, 10,  'Certificate of Participation', 'Department Director', 'Certifies the volunteer''s contribution, with their exact verified hours.'),
  (2, 20,  'Letter of Recommendation', 'Managing Trustee', 'A personalised letter detailing the volunteer''s role, impact and exact verified hours.'),
  (3, 60,  'Letter of Appreciation', 'President / Vice President', 'Recognises specific contributions and commitment on Project Kitab letterhead.'),
  (4, 100, 'Premium Letter of Recommendation', 'President and Managing Trustee', 'A premium letter of recommendation, co-signed by the President and the Managing Trustee.'),
  (5, 150, 'Senior Volunteer', 'The board (Executive Council, trustees and founders)', 'Senior Volunteer status, recognised by the board.');

-- Proposed campaign lifecycle (audit DATA-006). Owner to confirm.
insert into public.campaign_status_transitions (from_status, to_status) values
  ('planning', 'active'), ('planning', 'on_hold'), ('planning', 'cancelled'),
  ('active', 'on_hold'), ('active', 'completed'), ('active', 'cancelled'),
  ('on_hold', 'active'), ('on_hold', 'cancelled');

-- Which capabilities each role template may hold (adminGovAllowedCapabilitiesForRole_; migration 1000).
select app.seed_role_allowed_capabilities();
-- The Division Director (migration 3700) may hold what the Department Director may.
insert into public.role_allowed_capabilities (role_code, capability_code)
select 'division_director', capability_code from public.role_allowed_capabilities where role_code = 'department_director'
on conflict do nothing;
-- Department HR (migration 6600): one department-scoped capability, nothing else.
insert into public.role_capabilities (role_code, capability_code) values ('department_hr', 'hr.department.members');
insert into public.role_allowed_capabilities (role_code, capability_code) values ('department_hr', 'hr.department.members')
on conflict do nothing;

-- HR, Campaigns leadership and the Managing Trustee see all work (migration 4700).
select app.seed_leadership_work_visibility();
-- Campaigns leadership can assign work in every department (migration 6110).
select app.seed_campaigns_assign_work();
-- The HR Lead can assign work in every department (migration 20261218000200).
select app.seed_hr_assign_work();
select app.seed_campaigns_matches_io();
-- The Managing Trustee has the Executive Council's capabilities (migration 6900).
select app.seed_trustee_matches_council();
-- Organisation leads read every department (migration 8400).
select app.seed_org_lead_access();
