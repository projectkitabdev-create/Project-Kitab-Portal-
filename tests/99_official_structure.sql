-- =============================================================================
-- Migration 3300 and supabase/content/official_structure.sql: retiring departments,
-- deleting unused structure, and replacing the structure with the official one.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- What a draft project might hold: an old Curriculum Development division and department,
-- an unrelated old team, and (below) the practice area.
insert into public.divisions (division_id, name) values ('curriculum_division', 'Curriculum Development Division'), ('old_division', 'Old Division');
insert into public.departments (division_id, department_id, name) values
  ('curriculum_division', 'curriculum_dev', 'Curriculum Development'), ('old_division', 'old_team', 'Old Team');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('3d3d3d3d-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'm1@example.org'), (3, 'm2@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR', '3d3d3d3d-0000-0000-0000-000000000001', 'Synthetic HR',       'hr@example.org', 'appointed_role', 'active', null,     'curriculum_dev'),
  ('PK-M1', '3d3d3d3d-0000-0000-0000-000000000002', 'Synthetic Writer',   'm1@example.org', 'regular_member', 'active', 'tier_1', 'curriculum_dev'),
  ('PK-M2', '3d3d3d3d-0000-0000-0000-000000000003', 'Synthetic Volunteer','m2@example.org', 'regular_member', 'active', 'tier_1', 'old_team');
insert into public.member_departments (member_id, department_id) values
  ('PK-HR', 'curriculum_dev'), ('PK-M1', 'curriculum_dev'), ('PK-M2', 'old_team'), ('PK-M2', 'curriculum_dev');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-HR', 'PK-M1', 'PK-M2']) m;
insert into public.role_assignments (member_id, role_code) values ('PK-HR', 'hr_admin');
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-M1', 'department_manager', 'curriculum_dev');
insert into public.work_assignments (member_id, department_id, title, description, assigned_by_member_id) values
  ('PK-M2', 'curriculum_dev', 'Synthetic module draft', 'Draft the synthetic reading module.', 'PK-M1'),
  ('PK-M2', 'old_team',       'Synthetic old task',     'A task in a department that goes away.', 'PK-M1');
-- A pending invitation in both old departments, primary in the one that goes away.
insert into public.members (member_id, display_name, email_lower, member_type, status) values
  ('PK-INV', 'Synthetic Invitee', 'invitee@example.org', 'regular_member', 'invited');
insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id, reason, expires_at, created_by_member_id)
values ('PK-INV', 'invitee@example.org', 'Synthetic Invitee', 'tier_1', '{curriculum_dev,old_team}', 'old_team',
        'Synthetic invitation for the structure test', now() + interval '30 days', 'PK-HR');
select app.load_practice_data();
select test.ok((select count(*) from public.departments) = 4, 'setup: two old departments and two practice departments');

-- ======================================================== OFFICIAL STRUCTURE ==
\i supabase/content/official_structure.sql

select test.ok((select count(*) from public.divisions) = 9, 'structure: nine official divisions and groupings');
select test.ok((select count(*) from public.departments) = 13, 'structure: thirteen official departments');
select test.ok(not exists (select 1 from public.departments where status <> 'active' and department_id <> 'fundraising')
               and (select status from public.departments where department_id = 'fundraising') = 'inactive', 'structure: every department active, except Fundraising until the owner opens it');
select test.ok((select string_agg(department_id, ',' order by department_id) from public.departments where division_id = 'multimedia_visual_communications')
               = 'content_writing,graphic_design,social_media_marketing', 'structure: Multimedia and Visual Communications has its three departments');
select test.ok((select string_agg(department_id, ',' order by department_id) from public.departments where division_id = 'programs_education')
               = 'curriculum_development,volunteer_management', 'structure: Programs and Education has Volunteer Management and Curriculum Development');
select test.ok((select string_agg(department_id, ',' order by department_id) from public.departments where division_id = 'expansions')
               = 'bangalore_team,mumbai_team', 'structure: Expansions has the Mumbai and Bangalore teams');
select test.ok((select count(*) from public.departments where department_id in ('mumbai_team', 'bangalore_team', 'volunteer_management') and volunteer_rule_group = 'field_teaching') = 3,
               'structure: the city teams use the Volunteer Management rules');
select test.ok((select grouping_type from public.divisions where division_id = 'human_resources') = 'separate_division'
               and (select grouping_type from public.divisions where division_id = 'pr_outreach') = 'separate_division',
               'structure: HR and PR are independent departments');
select test.ok((select name from public.departments where department_id = 'campaigns') = 'Campaigns Department', 'structure: Campaigns Department');
select test.ok(not exists (select 1 from public.departments where department_id in ('practice_writing', 'practice_design', 'curriculum_dev', 'old_team')),
               'structure: practice and old departments are gone');
select test.ok(not exists (select 1 from public.divisions where division_id in ('practice', 'curriculum_division', 'old_division')),
               'structure: practice and old divisions are gone');
select test.ok(not exists (select 1 from public.members where member_id like 'PK-PRACTICE-%'), 'structure: practice people removed');

-- The old Curriculum Development moved into the official one, with its people and work.
select test.ok(exists (select 1 from public.member_departments where member_id = 'PK-M1' and department_id = 'curriculum_development'),
               'move: member link moved to the official department');
select test.ok((select primary_department_id from public.members where member_id = 'PK-M1') = 'curriculum_development', 'move: primary department moved');
select test.ok(exists (select 1 from public.role_assignments where member_id = 'PK-M1' and role_code = 'department_manager'
                         and department_id = 'curriculum_development' and revoked_at is null), 'move: department role moved');
select test.ok((select count(*) from public.work_assignments where department_id = 'curriculum_development') = 1, 'move: task moved');
-- The old team went, with its task; its member keeps the other department.
select test.ok(not exists (select 1 from public.work_assignments where title = 'Synthetic old task'), 'retire: old team task deleted');
select test.ok((select primary_department_id from public.members where member_id = 'PK-M2') is null
               and exists (select 1 from public.member_departments where member_id = 'PK-M2' and department_id = 'curriculum_development'),
               'retire: member keeps their remaining department');
select test.ok((select department_ids = '{curriculum_development}' and primary_department_id = 'curriculum_development'
                  from public.member_invitations where member_id = 'PK-INV'), 'retire: pending invitation now points at the official department');
select test.ok(exists (select 1 from public.audit_log where event_type = 'admin.official_structure_applied'), 'structure: change recorded in the audit log');

-- Running it again changes nothing.
\i supabase/content/official_structure.sql
select test.ok((select count(*) from public.departments) = 13 and (select count(*) from public.divisions) = 9, 'structure: safe to re-run');

-- An invitation must never lose its last department.
insert into public.departments (division_id, department_id, name) values ('expansions', 'temp_team', 'Temporary Team');
insert into public.members (member_id, display_name, email_lower, member_type, status) values
  ('PK-INV2', 'Synthetic Invitee Two', 'invitee2@example.org', 'regular_member', 'invited');
insert into public.member_invitations (member_id, email_lower, display_name, tier, department_ids, primary_department_id, reason, expires_at, created_by_member_id)
values ('PK-INV2', 'invitee2@example.org', 'Synthetic Invitee Two', 'tier_1', '{temp_team}', 'temp_team',
        'Synthetic invitation for the structure test', now() + interval '30 days', 'PK-HR');
select test.expect_error($q$select app.retire_department('temp_team')$q$, 'STRUCTURE_INVITATION_WOULD_BE_EMPTY');
select test.expect_error($q$select app.retire_department('temp_team', 'no_such_team')$q$, 'STRUCTURE_TARGET_DEPARTMENT_MISSING');
select app.retire_department('temp_team', 'mumbai_team');
select test.ok((select department_ids = '{mumbai_team}' from public.member_invitations where member_id = 'PK-INV2'), 'retire: move keeps the invitation valid');

-- ============================================================ DELETE (API) ==
-- A member cannot delete structure or reach the retire function.
select set_config('request.jwt.claims', '{"sub":"3d3d3d3d-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_delete_department('mumbai_team', 'Member tries to delete a team')$q$, 'ADMIN_GOV_NOT_AUTHORISED');
select test.expect_error($q$select api.admin_delete_division('expansions', 'Member tries to delete a division')$q$, 'ADMIN_GOV_NOT_AUTHORISED');
select test.expect_error($q$select app.retire_department('mumbai_team')$q$, 'permission denied');
select test.expect_error($q$delete from public.departments where department_id = 'bangalore_team'$q$, 'permission denied');
reset role;

-- HR deletes only what nothing has used.
select set_config('request.jwt.claims', '{"sub":"3d3d3d3d-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_delete_department('curriculum_development', 'Delete a department with history')$q$, 'ADMIN_DEPARTMENT_HAS_HISTORY');
select test.expect_error($q$select api.admin_delete_department('mumbai_team', 'Delete a department an invitation uses')$q$, 'ADMIN_DEPARTMENT_HAS_HISTORY');
select test.expect_error($q$select api.admin_delete_department('bangalore_team', 'short')$q$, 'ADMIN_REASON_REQUIRED');
select test.expect_error($q$select api.admin_delete_department('no_such_team', 'Delete something that is not there')$q$, 'ADMIN_STRUCTURE_RECORD_NOT_FOUND');
select test.expect_error($q$select api.admin_delete_division('expansions', 'Delete a division that has departments')$q$, 'ADMIN_DIVISION_HAS_DEPARTMENTS');
select api.admin_delete_department('bangalore_team', 'Created by mistake in this synthetic test');
select test.ok(not exists (select 1 from public.departments where department_id = 'bangalore_team'), 'delete: unused department deleted');
select api.admin_save_division('create', 'spare_division', 'Spare Division', 'division', 'active', 5, 'Synthetic spare division for the test');
select api.admin_delete_division('spare_division', 'Created by mistake in this synthetic test');
select test.ok(not exists (select 1 from public.divisions where division_id = 'spare_division'), 'delete: empty division deleted');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'admin.department_deleted' and target_id = 'bangalore_team'), 'delete: recorded in the audit log');
