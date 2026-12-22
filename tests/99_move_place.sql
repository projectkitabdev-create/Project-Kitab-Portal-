-- =============================================================================
-- Moving a place to another state or city. SYNTHETIC identities and places only.
-- Runs in its own fresh database (tests/run_local.sh). Dates are relative to today in India.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values
  ('pr_outreach', 'PR and Outreach'), ('expansions', 'Expansions'), ('programs_education', 'Programmes'), ('people', 'People');
insert into public.departments (division_id, department_id, name, status) values
  ('pr_outreach', 'pr_outreach', 'PR and Outreach', 'active'), ('expansions', 'mumbai_team', 'Mumbai Team', 'active'),
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('people', 'hr', 'Human Resources', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('b2b2b2b2-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'g' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 12) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('b2b2b2b2-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'g' || n || '@example.org',
       t, 'active', case when t = 'regular_member' then 'tier_2' end, d
from (values (1, 'PK-PR1', 'regular_member', 'pr_outreach'), (2, 'PK-PRH', 'appointed_role', 'pr_outreach'),
             (3, 'PK-EXP', 'regular_member', 'mumbai_team'), (4, 'PK-VMH', 'appointed_role', 'volunteer_management'),
             (5, 'PK-VM1', 'regular_member', 'volunteer_management'), (6, 'PK-HR', 'appointed_role', 'hr'),
             (7, 'PK-EC1', 'appointed_role', null), (8, 'PK-EC2', 'appointed_role', null),
             (9, 'PK-IO', 'appointed_role', null), (10, 'PK-OUT', 'regular_member', 'hr'),
             (11, 'PK-EXH', 'appointed_role', 'mumbai_team'), (12, 'PK-IOD', 'appointed_role', null)) v(n, m, t, d);
insert into public.member_departments (member_id, department_id) values
  ('PK-PR1', 'pr_outreach'), ('PK-PRH', 'pr_outreach'), ('PK-EXP', 'mumbai_team'), ('PK-VMH', 'volunteer_management'),
  ('PK-VM1', 'volunteer_management'), ('PK-HR', 'hr'), ('PK-OUT', 'hr'), ('PK-EXH', 'mumbai_team');
insert into public.role_assignments (member_id, role_code)
select 'PK-' || m, 'regular_member' from unnest(array['PR1', 'PRH', 'EXP', 'VMH', 'VM1', 'HR', 'EC1', 'EC2', 'IO', 'OUT', 'EXH', 'IOD']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-PRH', 'department_manager', 'pr_outreach'), ('PK-VMH', 'department_manager', 'volunteer_management'),
  ('PK-EXH', 'department_manager', 'mumbai_team'),
  ('PK-HR', 'hr_admin', null), ('PK-EC1', 'executive_council', null), ('PK-EC2', 'executive_council', null),
  ('PK-IO', 'integrated_operations', null), ('PK-IOD', 'integrated_operations_director', null);
insert into public.governance_policies (version, appointment_approvals_required, council_appointment_approvals_required,
       decision_quorum_percent, decision_approval_percent, founder_signoff_major_decisions, proposal_id, approved_by_member_id)
values (1, 1, 2, 50, 51, true, 'EGP-SEED', 'PK-EC1');

\set pr1 '{"sub":"b2b2b2b2-0000-0000-0000-000000000001"}'
\set exp '{"sub":"b2b2b2b2-0000-0000-0000-000000000003"}'
\set out '{"sub":"b2b2b2b2-0000-0000-0000-000000000010"}'
insert into public.places (place_id, kind, parent_id, name, name_key, stage, stage_entered_on, created_by_member_id) values
  ('PLC-S1', 'state', null, 'Synthetic State One', 'one', null, null, 'PK-IOD'),
  ('PLC-S2', 'state', null, 'Synthetic State Two', 'two', null, null, 'PK-IOD'),
  ('PLC-C1', 'city', 'PLC-S1', 'Synthetic Town', 'town', 0, current_date, 'PK-IOD'),
  ('PLC-C2', 'city', 'PLC-S2', 'Synthetic Port', 'port', 0, current_date, 'PK-IOD'),
  ('PLC-X1', 'site', 'PLC-C1', 'Synthetic Library', 'library', null, null, 'PK-IOD');

select set_config('request.jwt.claims', :'out', false);
set role authenticated;
select test.expect_error($q$select api.move_place('PLC-C1', 'PLC-S2')$q$, 'PLACE_NOT_AUTHORISED');
select test.expect_error($q$select api.move_place('PLC-X1', 'PLC-C2')$q$, 'PLACE_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', :'exp', false);
set role authenticated;
select test.expect_error($q$select api.move_place('PLC-X1', 'PLC-S2')$q$, 'PLACE_PARENT_INVALID');
select test.ok((api.move_place('PLC-C1', 'PLC-S2') ->> 'ok')::boolean, 'a city changes state');
select test.ok((api.move_place('PLC-X1', 'PLC-C2') ->> 'ok')::boolean, 'a site changes city');
reset role;
select test.ok((select parent_id from public.places where place_id = 'PLC-C1') = 'PLC-S2', 'the city moved');
select test.ok((select parent_id from public.places where place_id = 'PLC-X1') = 'PLC-C2', 'the site moved');
