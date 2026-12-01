-- =============================================================================
-- Migration 1400: Campaigns Division. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('outreach', 'Outreach');
insert into public.departments (division_id, department_id, name, status) values
  ('outreach', 'pr', 'PR and Outreach', 'active'), ('outreach', 'design', 'Design', 'active'),
  ('outreach', 'events', 'Events', 'active'), ('outreach', 'old', 'Old Department', 'inactive');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('99999999-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'cl@example.org'), (2, 'ec@example.org'), (3, 'm1@example.org'), (4, 'mgr@example.org'), (5, 'io@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-CL',  '99999999-0000-0000-0000-000000000001', 'Synthetic Campaigns Lead', 'cl@example.org',  'appointed_role', 'active', null,     'pr'),
  ('PK-EC',  '99999999-0000-0000-0000-000000000002', 'Synthetic Council',        'ec@example.org',  'appointed_role', 'active', null,     'pr'),
  ('PK-M1',  '99999999-0000-0000-0000-000000000003', 'Synthetic Member',         'm1@example.org',  'regular_member', 'active', 'tier_3', 'pr'),
  ('PK-MGR', '99999999-0000-0000-0000-000000000004', 'Synthetic Design Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'design'),
  ('PK-IO',  '99999999-0000-0000-0000-000000000005', 'Synthetic IO',             'io@example.org',  'appointed_role', 'active', null,     'pr');
insert into public.member_departments (member_id, department_id) values
  ('PK-CL', 'pr'), ('PK-EC', 'pr'), ('PK-M1', 'pr'), ('PK-MGR', 'design'), ('PK-IO', 'pr');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-CL', 'PK-EC', 'PK-M1', 'PK-MGR', 'PK-IO']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-CL', 'campaigns_leadership', null), ('PK-EC', 'executive_council', null), ('PK-MGR', 'department_manager', 'design'),
  ('PK-IO', 'integrated_operations', null);

-- ================================================================ ACCESS ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.create_campaign('Reading Month', '', null, '2027-01-31', array['pr'])$q$, 'CAMPAIGNS_MANAGE_NOT_AUTHORISED');
select test.ok((select count(*) from public.campaigns) = 0, 'a Tier 3 member cannot read campaigns');
reset role;
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error($q$select api.create_campaign('Reading Month', '', null, '2027-01-31', array['pr'])$q$, 'CAMPAIGNS_MANAGE_NOT_AUTHORISED');
reset role;

-- ============================================================== CAMPAIGNS ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.create_campaign('RM', '', null, '2027-01-31', array['pr'])$q$, 'CAMPAIGN_TITLE_REQUIRED');
select test.expect_error($q$select api.create_campaign('Reading Month', '', '2027-02-01', null, array['pr'])$q$, 'CAMPAIGN_TARGET_DATE_REQUIRED');
select test.expect_error($q$select api.create_campaign('Reading Month', '', '2027-02-01', '2027-01-31', array['pr'])$q$, 'CAMPAIGN_DATE_RANGE_INVALID');
select test.expect_error($q$select api.create_campaign('Reading Month', '', null, '2027-02-30', array['pr'])$q$, 'CAMPAIGN_DATE_INVALID');
select test.expect_error($q$select api.create_campaign('Reading Month', '', null, '31/01/2027', array['pr'])$q$, 'CAMPAIGN_DATE_INVALID');
select test.expect_error($q$select api.create_campaign('Reading Month', '', null, '2027-01-31', array[]::text[])$q$, 'CAMPAIGN_DEPARTMENT_LIST_INVALID');
select test.expect_error($q$select api.create_campaign('Reading Month', '', null, '2027-01-31', array['pr', 'old'])$q$, 'CAMPAIGN_DEPARTMENT_NOT_AVAILABLE');
select (api.create_campaign('Reading Month', 'A month of community reading events.', '2027-01-01', '2027-01-31', array['pr', 'design', 'pr']) ->> 'campaignId') as cmp \gset
reset role;
select test.ok((select status = 'planning' and stage = 'ideation' and created_by_member_id = 'PK-CL' from public.campaigns where campaign_id = :'cmp'),
               'a new campaign starts planning / ideation');
select test.ok((select array_agg(department_id order by department_id) from public.campaign_departments where campaign_id = :'cmp') = array['design', 'pr'],
               'participating departments are de-duplicated');
select test.ok((select summary from public.campaign_activity where campaign_id = :'cmp') = 'Campaign created in the planning stage.', 'creation is in the activity log');

-- Decision D7: status follows the agreed lifecycle.
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.update_campaign(%L, '{"status": "completed"}')$q$, :'cmp'), 'CAMPAIGN_STATUS_TRANSITION_INVALID');
select test.expect_error(format($q$select api.update_campaign(%L, '{"status": "finished"}')$q$, :'cmp'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
select test.expect_error(format($q$select api.update_campaign(%L, '{"stage": "party"}')$q$, :'cmp'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
select test.ok((api.update_campaign(:'cmp', '{"status": "active", "stage": "execution", "title": "Reading Month 2027"}') -> 'changed') = '["title", "status", "stage"]',
               'the Council moves it planning → active and renames it');
select test.ok((api.update_campaign(:'cmp', '{"status": "active"}') ->> 'unchanged')::boolean, 'no change is a no-op');
select test.expect_error(format($q$select api.update_campaign(%L, '{"targetDate": "2026-12-01"}')$q$, :'cmp'), 'CAMPAIGN_DATE_RANGE_INVALID');
select test.expect_error(format($q$select api.update_campaign(%L, '{"title": "x"}')$q$, 'cmp_nope'), 'CAMPAIGN_NOT_FOUND');
reset role;

-- ================================================ MILESTONES + DELIVERABLES ==
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format($q$select api.create_campaign_milestone(%L, 'Go', '', null, null)$q$, :'cmp'), 'CAMPAIGN_MILESTONE_TITLE_REQUIRED');
select test.expect_error(format($q$select api.create_campaign_milestone(%L, 'Venue booked', '', null, 'events')$q$, :'cmp'), 'CAMPAIGN_DEPARTMENT_NOT_PARTICIPATING');
select (api.create_campaign_milestone(:'cmp', 'Launch event', 'Opening day.', '2027-01-05', null) ->> 'milestoneId') as ms_wide \gset
select (api.create_campaign_milestone(:'cmp', 'Posters printed', 'All posters ready.', '2026-12-20', 'design') ->> 'milestoneId') as ms_design \gset
select test.expect_error(format($q$select api.create_campaign_workstream(%L, 'Posters', '', '', null)$q$, :'cmp'), 'CAMPAIGN_DEPARTMENT_REQUIRED');
select test.expect_error(format($q$select api.create_campaign_workstream(%L, 'Ok', '', 'design', null)$q$, :'cmp'), 'CAMPAIGN_DELIVERABLE_TITLE_REQUIRED');
select (api.create_campaign_workstream(:'cmp', 'Poster series', 'Six posters for the month.', 'design', '2026-12-18') ->> 'workstreamId') as ws \gset
select test.ok((api.update_campaign_milestone(:'cmp', :'ms_wide', 'in_progress') ->> 'status') = 'in_progress', 'a milestone status changes');
select test.expect_error(format($q$select api.update_campaign_milestone(%L, %L, 'done')$q$, :'cmp', :'ms_wide'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
select test.expect_error(format($q$select api.update_campaign_milestone(%L, %L, 'completed')$q$, 'cmp_other', :'ms_wide'), 'CAMPAIGN_MILESTONE_NOT_FOUND');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-MGR' and event_type = 'campaign.department_deliverable_created'),
               'the design manager is told about their department''s deliverable');

select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.update_campaign_workstream(:'cmp', :'ws', 'blocked') ->> 'status') = 'blocked', 'the Council marks the deliverable blocked');
select test.expect_error(format($q$select api.update_campaign_workstream(%L, %L, 'cancelled')$q$, :'cmp', :'ws'), 'CAMPAIGN_STATUS_OR_STAGE_INVALID');
-- A department cannot leave while it still owns a milestone or deliverable.
select test.expect_error(format($q$select api.update_campaign(%L, '{"participatingDepartmentIds": ["pr"]}')$q$, :'cmp'), 'CAMPAIGN_DEPARTMENT_HAS_LINKED_DELIVERABLES');
select test.ok((api.update_campaign(:'cmp', '{"participatingDepartmentIds": ["pr", "design", "events"]}') -> 'changed') = '["participatingDepartmentIds"]',
               'adding a department is fine');
select test.ok((api.update_campaign(:'cmp', '{"participatingDepartmentIds": ["pr", "design"]}') -> 'changed') = '["participatingDepartmentIds"]',
               'removing a department that owns nothing is fine');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-CL' and event_type = 'campaign.workstream_status_changed'),
               'the deliverable''s creator is told about the status change');
select test.ok((select count(*) from public.campaign_activity where campaign_id = :'cmp') = 9, 'every change is in the campaign''s activity log');
select test.ok((select count(*) from public.audit_log where module = 'campaigns') = 9, 'and in the audit log');

-- A department with no members or work, but in an active campaign, cannot be archived (migration 0700 rule).
select set_config('request.jwt.claims', '{"sub":"99999999-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.update_campaign(:'cmp', '{"participatingDepartmentIds": ["pr", "design", "events"]}');
select test.expect_error($q$select api.admin_save_department('update', 'events', 'Events', 'outreach', '', 'inactive', 0, 'Archive the events department')$q$, 'ADMIN_DEPARTMENT_IN_USE');
reset role;

\echo ALL TESTS PASSED
