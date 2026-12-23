-- =============================================================================
-- Migrations 4100 and 4102: role groups replace the hard-coded role lists.
-- For every role, each group (and each function that used a list) gives exactly the answer the
-- old list gave. The old lists are copied here from migrations 3500-3900 and the site's code.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

create table test.old_lists (group_code text primary key, roles text[] not null);
insert into test.old_lists values
  ('department_head', array['department_director', 'division_director', 'department_manager', 'acting_manager']),
  ('board', array['executive_council', 'managing_trustee']),
  ('issue_handler', array['campaigns_leadership', 'department_director', 'division_director', 'department_manager', 'acting_manager', 'integrated_operations',
                          'integrated_operations_director', 'executive_council', 'managing_trustee', 'hr_admin',
                          'department_hr']),  -- department_hr added by migration 6600
  ('leave_viewer', array['campaigns_leadership', 'department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
                         'integrated_operations_director', 'hr_admin', 'executive_council', 'managing_trustee']),
  ('dashboard', array['department_manager', 'acting_manager', 'department_director', 'division_director', 'integrated_operations',
                      'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee']),
  ('practice_leader', array['department_director', 'division_director', 'department_manager', 'acting_manager', 'hr_admin',
                            'integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'executive_council', 'managing_trustee']),
  ('joint_host', array['integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee']),
  ('workflow_designer', array['campaigns_leadership', 'department_director', 'division_director', 'department_manager', 'acting_manager', 'integrated_operations',
                              'executive_council', 'managing_trustee', 'hr_admin']),
  ('onboarding_template_role', array['department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
                                     'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee',
                                     'department_hr']),  -- department_hr added by migration 6600
  ('council_reviewed_volunteering', array['integrated_operations', 'executive_council', 'managing_trustee']),  -- managing_trustee added by migration 6900
  ('no_show_protected', array['integrated_operations', 'campaigns_leadership', 'executive_council', 'managing_trustee']),  -- managing_trustee added by migration 6900
  ('digest_recipient', array['campaigns_leadership', 'executive_council', 'managing_trustee', 'integrated_operations', 'integrated_operations_director']);

-- campaigns_leadership joined the Integrated Operations groups in migration 27200.
-- 1. The table holds exactly the old lists, no more and no fewer. Groups added later for new
--    features (the kpi_* groups of migration 4300) had no old list and are tested with their feature.
select test.ok((select count(*) from public.role_groups where group_code in (select group_code from test.old_lists))
                 = (select sum(cardinality(roles)) from test.old_lists)
               and not exists (select 1 from test.old_lists o, unnest(o.roles) r
                                where not exists (select 1 from public.role_groups g where g.group_code = o.group_code and g.role_code = r)),
               'role groups: every group holds exactly its old list');
select test.ok(not exists (select 1 from public.role_groups g where g.role_code not in (select role_code from public.role_definitions)),
               'role groups: every row names a real role');
select test.ok((select app.role_group_roles('department_head')) = array['acting_manager', 'department_director', 'department_manager', 'division_director']
               and app.role_group_roles('no_such_group') = '{}',
               'role groups: role_group_roles lists a group sorted, and an unknown group as empty');

-- 2. One synthetic member per role, holding only that role (department roles in rg_one).
insert into public.divisions (division_id, name) values ('rg_division', 'Synthetic Division');
insert into public.departments (division_id, department_id, name, status) values
  ('rg_division', 'rg_one', 'Synthetic One', 'active'), ('rg_division', 'rg_two', 'Synthetic Two', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('41004100-0000-0000-0000-0000000000' || lpad(row_number() over (order by role_code)::text, 2, '0'))::uuid,
       'rg_' || role_code || '@example.org', now(), '{"provider":"google"}'
from public.role_definitions;
create table test.role_members as
select rd.role_code, rd.scope_kind, 'PK-RG-' || upper(rd.role_code) as member_id, u.id as auth_id
from public.role_definitions rd join auth.users u on u.email = 'rg_' || rd.role_code || '@example.org';
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at)
select member_id, auth_id, 'Synthetic ' || role_code, 'rg_' || role_code || '@example.org',
       case when role_code = 'regular_member' then 'regular_member' else 'appointed_role' end, 'active',
       case when role_code = 'regular_member' then 'tier_1' end, 'rg_one', now()
from test.role_members;
insert into public.member_departments (member_id, department_id) select member_id, 'rg_one' from test.role_members;
insert into public.role_assignments (member_id, role_code, department_id)
select member_id, role_code, case when scope_kind = 'department' then 'rg_one' end from test.role_members;
-- A plain member to be the subject of the no-show check.
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ('41004100-0000-0000-0000-000000000099', 'rg_subject@example.org', now(), '{"provider":"google"}');
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at)
values ('PK-RG-SUBJECT', '41004100-0000-0000-0000-000000000099', 'Synthetic Subject', 'rg_subject@example.org', 'regular_member', 'active', 'tier_1', 'rg_one', now());
insert into public.member_departments (member_id, department_id) values ('PK-RG-SUBJECT', 'rg_one');
insert into public.role_assignments (member_id, role_code) values ('PK-RG-SUBJECT', 'regular_member');

-- 3. For every role: has_role_group, each rewritten function and api.my_profile.groups agree with
--    the old lists. Checked as the owner with each member's sign-in claims.
do $$
declare r record; o record; v_in boolean; v_profile jsonb; v_checks int := 0;
begin
  for r in select * from test.role_members order by role_code loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.auth_id)::text, true);
    for o in select * from test.old_lists loop
      v_in := r.role_code = any (o.roles);
      if app.has_role_group(o.group_code) is distinct from v_in then
        raise exception 'FAIL: has_role_group(%) for % should be %', o.group_code, r.role_code, v_in;
      end if;
      -- A department-scoped role counts in its own department only.
      if v_in and app.has_role_group(o.group_code, 'rg_two') then
        raise exception 'FAIL: has_role_group(%, rg_two) for % should be false', o.group_code, r.role_code;
      end if;
      v_checks := v_checks + 1;
    end loop;

    -- The functions 4102 rewrote, against the old lists.
    if app.is_department_head('rg_one') is distinct from (r.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager')) then
      raise exception 'FAIL: is_department_head for %', r.role_code; end if;
    if app.can_see_leaves() is distinct from (r.role_code in ('department_manager', 'department_director', 'division_director', 'acting_manager',
         'integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee')) then
      raise exception 'FAIL: can_see_leaves for %', r.role_code; end if;
    if app.can_see_dashboard() is distinct from (r.role_code in ('department_manager', 'acting_manager', 'department_director', 'division_director',
         'integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee')) then
      raise exception 'FAIL: can_see_dashboard for %', r.role_code; end if;
    if app.can_host_joint_onboarding() is distinct from (r.role_code in ('integrated_operations', 'integrated_operations_director',
         'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee')) then
      raise exception 'FAIL: can_host_joint_onboarding for %', r.role_code; end if;
    if (r.member_id in (select app.department_heads('rg_one'))) is distinct from
       (r.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager')) then
      raise exception 'FAIL: department_heads for %', r.role_code; end if;
    if (r.member_id in (select app.issue_handlers('department', 'rg_one'))) is distinct from
       (r.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager')) then
      raise exception 'FAIL: issue_handlers(department) for %', r.role_code; end if;
    if (r.member_id in (select app.issue_handlers('board', null))) is distinct from (r.role_code in ('executive_council', 'managing_trustee')) then
      raise exception 'FAIL: issue_handlers(board) for %', r.role_code; end if;
    -- No-show list: the Council always; IO and Campaigns Leadership for unprotected members; heads in their department.
    if app.can_manage_no_show_list('PK-RG-SUBJECT') is distinct from (r.role_code in ('executive_council', 'managing_trustee', 'integrated_operations', 'campaigns_leadership',
         'department_director', 'division_director', 'department_manager', 'acting_manager')) then
      raise exception 'FAIL: can_manage_no_show_list for %', r.role_code; end if;

    -- api.my_profile.groups lists exactly the member's groups (every row of public.role_groups for the role), with the department for department roles.
    v_profile := api.my_profile();
    if (select coalesce(array_agg(g ->> 'group' order by g ->> 'group'), '{}') from jsonb_array_elements(v_profile -> 'groups') g)
       is distinct from (select coalesce(array_agg(distinct group_code order by group_code), '{}') from public.role_groups where role_code = r.role_code) then
      raise exception 'FAIL: my_profile groups for %: %', r.role_code, v_profile -> 'groups'; end if;
    if exists (select 1 from jsonb_array_elements(v_profile -> 'groups') g
                where (g ->> 'departmentId') is distinct from case when r.scope_kind = 'department' then 'rg_one' end) then
      raise exception 'FAIL: my_profile group departments for %', r.role_code; end if;
  end loop;
  raise notice 'PASS role groups: every group and rewritten function matches the old lists for all % roles (% group checks)',
    (select count(*) from test.role_members), v_checks;
end $$;

-- No-show protection: IO cannot put the Council on the list; the Council can put IO on it.
select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from test.role_members where role_code = 'integrated_operations'))::text, false);
select test.ok(not app.can_manage_no_show_list('PK-RG-EXECUTIVE_COUNCIL') and not app.can_manage_no_show_list('PK-RG-CAMPAIGNS_LEADERSHIP'),
               'role groups: Integrated Operations cannot manage a no_show_protected member');
select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from test.role_members where role_code = 'executive_council'))::text, false);
select test.ok(app.can_manage_no_show_list('PK-RG-INTEGRATED_OPERATIONS'), 'role groups: the Council manages a no_show_protected member');

-- Volunteering routing (submit_volunteering_entry) and the digest list read the groups.
select test.ok(app.role_group_roles('council_reviewed_volunteering') = array['executive_council', 'integrated_operations', 'managing_trustee'],
               'role groups: Integrated Operations, the Council and the Managing Trustee route their own volunteering to the Council');

-- 4. A new role joins a rule by a row only: no function changes.
insert into public.role_definitions (role_code, name, description, member_type, scope_kind, is_protected, is_council_role)
values ('synthetic_lead', 'Synthetic Lead', 'Test role.', 'appointed_role', 'organisation', true, false);
insert into public.role_assignments (member_id, role_code) values ('PK-RG-REGULAR_MEMBER', 'synthetic_lead');
select set_config('request.jwt.claims', json_build_object('sub', (select auth_id from test.role_members where role_code = 'regular_member'))::text, false);
select test.ok(not app.can_see_dashboard(), 'role groups: a role outside the dashboard group does not see it');
insert into public.role_groups (group_code, role_code) values ('dashboard', 'synthetic_lead');
select test.ok(app.can_see_dashboard() and app.has_role_group('dashboard')
               and (api.my_profile() -> 'groups') @> '[{"group": "dashboard"}]', 'role groups: one row lets a new role see the dashboard');

-- 5. Members read the groups but cannot change them; anon cannot read them.
set role authenticated;
select test.ok((select count(*) from public.role_groups) > 0, 'role groups: a member can read the groups');
select test.expect_error($q$insert into public.role_groups values ('dashboard', 'regular_member')$q$, 'permission denied');
select test.expect_error($q$delete from public.role_groups$q$, 'permission denied');
reset role;
set role anon;
select test.expect_error($q$select count(*) from public.role_groups$q$, 'permission denied');
reset role;
