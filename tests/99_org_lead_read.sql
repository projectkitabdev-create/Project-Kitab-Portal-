-- =============================================================================
-- Migration 8400: organisation leads (Executive Council, Integrated Operations and its Director,
-- campaigns_leadership, HR) read every department's board and records. Reading adds no right to act.
-- Private HR records stay closed. SYNTHETIC identities only. Runs in its own fresh database.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('ol_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('ol_div', 'ol_a', 'Department A', 'active'), ('ol_div', 'ol_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('84008400-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'ol' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
-- 1 Council, 2 IO, 3 IO Director, 4 Campaigns leadership, 5 HR, 6 ordinary member of B, 7 manager of B, 8 inactive IO.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-OL-' || n, ('84008400-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'ol' || n || '@example.org',
       case when n = 6 then 'regular_member' else 'appointed_role' end, case when n = 8 then 'inactive' else 'active' end,
       case when n = 6 then 'tier_1' end, case when n in (6, 7) then 'ol_b' else 'ol_a' end
from generate_series(1, 8) n;
insert into public.member_departments (member_id, department_id)
select 'PK-OL-' || n, case when n in (6, 7) then 'ol_b' else 'ol_a' end from generate_series(1, 8) n;
insert into public.role_assignments (member_id, role_code, department_id) select 'PK-OL-' || n, 'regular_member', null from generate_series(1, 8) n;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-OL-1', 'executive_council', null), ('PK-OL-2', 'integrated_operations', null),
  ('PK-OL-3', 'integrated_operations_director', null), ('PK-OL-4', 'campaigns_leadership', null),
  ('PK-OL-5', 'hr_admin', null), ('PK-OL-7', 'department_manager', 'ol_b'), ('PK-OL-8', 'integrated_operations', null);

insert into public.issues (issue_id, department_id, category, title, details, level, raised_by_member_id) values
  ('ISS-OLWORK', 'ol_b', 'operations', 'Synthetic operations issue', 'Synthetic details for a test.', 'department', 'PK-OL-6'),
  ('ISS-OLPEOPLE', 'ol_b', 'people', 'Synthetic people issue', 'Synthetic details for a test.', 'department', 'PK-OL-6');
insert into public.workflow_proposals (proposal_id, department_id, name, description, stages, proposed_by_member_id) values
  ('WFP-OL1', 'ol_b', 'Synthetic flow', 'A synthetic workflow proposal.', '[]', 'PK-OL-7');

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"84008400-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;

select test.ok(app.is_org_lead('PK-OL-1') and app.is_org_lead('PK-OL-2') and app.is_org_lead('PK-OL-3')
               and app.is_org_lead('PK-OL-4') and app.is_org_lead('PK-OL-5'), 'the five organisation-lead roles are org leads');
select test.ok(not app.is_org_lead('PK-OL-6') and not app.is_org_lead('PK-OL-7'), 'members and department managers are not org leads');
select test.ok(not app.is_org_lead('PK-OL-8'), 'an inactive member is not an org lead');
select test.ok(exists (select 1 from public.role_capabilities where role_code = 'integrated_operations_director' and capability_code = 'work.read.all'),
               'the IO Director now reads all work');
select test.ok((select count(*) = 3 from public.role_capabilities where capability_code = 'campaigns.read.all'
                and role_code in ('integrated_operations', 'integrated_operations_director', 'hr_admin')), 'IO, the IO Director and HR read campaigns');
select test.ok(exists (select 1 from public.role_groups where group_code = 'partner_reader' and role_code = 'campaigns_leadership'),
               'Campaigns leadership reads the partner register');
-- On the live project (roles already there) the migration's call adds the grant and audits it.
delete from public.role_capabilities where role_code = 'integrated_operations_director' and capability_code = 'work.read.all';
select app.seed_org_lead_access(true);
select test.ok(exists (select 1 from public.audit_log where event_type = 'role_template.changed' and details ->> 'source' = 'migration 20261214008400'),
               'the grant is audited on the live project');
select test.ok(exists (select 1 from public.role_capabilities where role_code = 'integrated_operations_director' and capability_code = 'work.read.all'),
               'and calling it again restores the grant');

select test.ok(app.content_reader('PK-OL-4') and app.places_board_member('PK-OL-4'), 'Campaigns leadership reads the content calendar and places');
select test.ok(not app.content_reader('PK-OL-6'), 'an ordinary member outside content departments still does not');

-- Campaigns leadership in department A reads department B's issue and workflow proposal, and its people issue (migration 27200).
select pg_temp.as_member(4); set role authenticated;
select test.ok(exists (select 1 from public.issues where issue_id = 'ISS-OLWORK'), 'an org lead reads another department''s issue');
select test.ok(exists (select 1 from public.issues where issue_id = 'ISS-OLPEOPLE'), 'Campaigns leadership reads people issues, as Integrated Operations does (migration 27200)');
select test.ok(exists (select 1 from public.workflow_proposals where proposal_id = 'WFP-OL1'), 'an org lead reads another department''s workflow proposal');
select test.ok((api.approve_workflow('WFP-OL1', 'io', 'Approving for operations') ->> 'ok')::boolean, 'and gives the operations approval (migration 27200)');
select test.expect_error($$select api.settle_issue('ISS-OLWORK', 'Settled by an outsider here.')$$, 'ISSUE_NOT_YOUR_LEVEL');
select test.ok(app.has_capability('work.read.all'), 'Campaigns leadership reads every board');
select test.ok((select count(*) = 2 from api.department_roster('ol_b')), 'and sees department B''s roster');
reset role;

-- HR reads campaigns but cannot manage them (app.require_campaigns is internal, so it is called as the owner).
select pg_temp.as_member(5);
select test.ok(app.require_campaigns(false) = 'PK-OL-5', 'HR reads campaigns');
set role authenticated;
select test.expect_error($$select api.create_campaign('Synthetic campaign', 'A synthetic campaign summary.', null, null, array['ol_a'])$$,'CAMPAIGNS_MANAGE_NOT_AUTHORISED');
reset role;

-- An ordinary member of department B reads none of this.
select pg_temp.as_member(6); set role authenticated;
select test.ok(not exists (select 1 from public.workflow_proposals where proposal_id = 'WFP-OL1'), 'an ordinary member does not read workflow proposals');
reset role;
select test.expect_error($$select app.require_campaigns(false)$$,'CAMPAIGNS_NOT_AUTHORISED');
