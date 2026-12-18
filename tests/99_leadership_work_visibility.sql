-- =============================================================================
-- Migration 4700: leadership work visibility. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'cd', 'Curriculum Development', 'active'), ('programmes', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('47474747-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'm1@example.org'), (3, 'gd@example.org'), (4, 'hr@example.org'),
             (5, 'cmp@example.org'), (6, 'mt@example.org'), (7, 'io@example.org'), (8, 'gdmgr@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-LV-MGR',  '47474747-0000-0000-0000-000000000001', 'Synthetic CD Manager', 'mgr@example.org',   'appointed_role', 'active', null,     'cd'),
  ('PK-LV-M1',   '47474747-0000-0000-0000-000000000002', 'Synthetic Member',     'm1@example.org',    'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-LV-GD',   '47474747-0000-0000-0000-000000000003', 'Synthetic Designer',   'gd@example.org',    'regular_member', 'active', 'tier_2', 'gd'),
  ('PK-LV-HR',   '47474747-0000-0000-0000-000000000004', 'Synthetic HR',         'hr@example.org',    'appointed_role', 'active', null,     null),
  ('PK-LV-CMP',  '47474747-0000-0000-0000-000000000005', 'Synthetic Campaigns',  'cmp@example.org',   'appointed_role', 'active', null,     null),
  ('PK-LV-MT',   '47474747-0000-0000-0000-000000000006', 'Synthetic Trustee',    'mt@example.org',    'appointed_role', 'active', null,     null),
  ('PK-LV-IO',   '47474747-0000-0000-0000-000000000007', 'Synthetic IO',         'io@example.org',    'appointed_role', 'active', null,     null),
  ('PK-LV-GDM',  '47474747-0000-0000-0000-000000000008', 'Synthetic GD Manager', 'gdmgr@example.org', 'appointed_role', 'active', null,     'gd');
insert into public.member_departments (member_id, department_id) values
  ('PK-LV-MGR', 'cd'), ('PK-LV-MGR', 'gd'), ('PK-LV-M1', 'cd'), ('PK-LV-GD', 'gd'), ('PK-LV-GDM', 'gd');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member'
  from unnest(array['PK-LV-MGR', 'PK-LV-M1', 'PK-LV-GD', 'PK-LV-GDM']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-LV-MGR', 'department_manager', 'cd'), ('PK-LV-GDM', 'department_manager', 'gd');
insert into public.role_assignments (member_id, role_code) values
  ('PK-LV-HR', 'hr_admin'), ('PK-LV-CMP', 'campaigns_leadership'), ('PK-LV-MT', 'managing_trustee'), ('PK-LV-IO', 'integrated_operations');

insert into public.work_assignments (member_id, department_id, title, description, assigned_by_member_id) values
  ('PK-LV-M1', 'cd', 'Lesson plan draft', 'A synthetic lesson plan task.', 'PK-LV-MGR'),
  ('PK-LV-GD', 'gd', 'Poster draft',      'A synthetic poster task.',      'PK-LV-GDM');

create function pg_temp.visible_as(p_sub text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_sub)::text, false);
  set local role authenticated;
  select coalesce(string_agg(department_id, ',' order by department_id), '') into v from public.work_assignments;
  reset role;
  return v;
end $$;

-- ================================================================ ALLOWED ==
select test.ok(pg_temp.visible_as('47474747-0000-0000-0000-000000000004') = 'cd,gd', 'HR sees work in every department');
select test.ok(pg_temp.visible_as('47474747-0000-0000-0000-000000000005') = 'cd,gd', 'Campaigns leadership sees work in every department');
select test.ok(pg_temp.visible_as('47474747-0000-0000-0000-000000000006') = 'cd,gd', 'the Managing Trustee sees work in every department');
select test.ok(pg_temp.visible_as('47474747-0000-0000-0000-000000000007') = 'cd,gd', 'Integrated Operations still sees work in every department');
select test.ok(pg_temp.visible_as('47474747-0000-0000-0000-000000000001') = 'cd', 'a department manager sees the work of the department they manage');

-- ================================================================ BLOCKED ==
select test.ok(pg_temp.visible_as('47474747-0000-0000-0000-000000000002') = 'cd'
               and (select count(*) from public.work_assignments where member_id = 'PK-LV-M1') = 1,
               'a member sees only their own work');
select test.ok(pg_temp.visible_as('47474747-0000-0000-0000-000000000003') = 'gd', 'a member of another department sees only their own work');
select test.ok(position('gd' in pg_temp.visible_as('47474747-0000-0000-0000-000000000001')) = 0,
               'a manager does not see work in a department where they are only a member');
select test.ok(not exists (select 1 from public.role_capabilities
                            where role_code in ('hr_admin', 'campaigns_leadership')
                              and (capability_code = 'work.review.all'
                                   or (capability_code = 'work.assign.all' and role_code not in ('campaigns_leadership', 'hr_admin')))),
               'HR and Campaigns leadership cannot review work; only they and HR may assign (migrations 6110, 20261218000200)');
-- The Managing Trustee has the Council's work powers since migration 6900.
select test.ok(exists (select 1 from public.role_capabilities where role_code = 'managing_trustee' and capability_code = 'work.review.all')
               and exists (select 1 from public.role_capabilities where role_code = 'managing_trustee' and capability_code = 'work.assign.all'),
               'the Managing Trustee assigns and reviews work, as the Council does (migration 6900)');

-- HR keeps read-only work access. (Campaigns leadership may assign since migration 6110.)
select set_config('request.jwt.claims', '{"sub":"47474747-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.assign_shared_task('cd', array['PK-LV-M1', 'PK-LV-MGR'], 'Campaign poster', 'A synthetic campaign poster.', null)$q$,
                         'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;
