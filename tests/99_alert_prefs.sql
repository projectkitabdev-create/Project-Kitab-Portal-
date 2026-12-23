-- Phone alert choices. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mc_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values
  ('mc_div', 'mc_a', 'Department A', 'active'), ('mc_div', 'mc_b', 'Department B', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 6) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('95049504-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'f' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-MC-A1', 'regular_member', 'tier_1', 'mc_a'), (2, 'PK-MC-A2', 'regular_member', 'tier_2', 'mc_a'),
             (3, 'PK-MC-MGR', 'appointed_role', null, 'mc_a'), (4, 'PK-MC-HR', 'appointed_role', null, 'mc_b'),
             (5, 'PK-MC-B1', 'regular_member', 'tier_2', 'mc_b'), (6, 'PK-MC-MGB', 'appointed_role', null, 'mc_b')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id)
select member_id, primary_department_id from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code)
select member_id, 'regular_member' from public.members where member_id like 'PK-MC-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MC-MGR', 'department_manager', 'mc_a'), ('PK-MC-HR', 'hr_admin', null), ('PK-MC-MGB', 'department_manager', 'mc_b');

\set a1  '{"sub":"95049504-0000-0000-0000-000000000001"}'
\set a2  '{"sub":"95049504-0000-0000-0000-000000000002"}'
\set mgr '{"sub":"95049504-0000-0000-0000-000000000003"}'
\set hr  '{"sub":"95049504-0000-0000-0000-000000000004"}'
\set b1  '{"sub":"95049504-0000-0000-0000-000000000005"}'
\set mgb '{"sub":"95049504-0000-0000-0000-000000000006"}'

-- A1 runs the department (lead); A2 is a tier 1 volunteer; B1 is outside it.
update public.members set tier = 'tier_1' where member_id = 'PK-MC-A2';
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MC-A1', 'department_director', 'mc_a')
  on conflict do nothing;
update public.member_departments set department_role = 'lead' where member_id = 'PK-MC-A1' and department_id = 'mc_a';
update public.member_departments set department_role = 'volunteer' where member_id = 'PK-MC-A2' and department_id = 'mc_a';

reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok((api.set_my_alert_prefs(array['drives'], '22:00', '07:00') ->> 'ok')::boolean, 'saves own choices');
select test.ok(api.my_alert_prefs() -> 'muted' = '["drives"]'::jsonb, 'and reads them back');
select test.expect_error($q$select api.set_my_alert_prefs('{}', '22:00', null)$q$, 'ALERT_PREFS_INVALID');
select test.expect_error($q$select count(*) from public.alert_prefs$q$, 'permission denied');
select test.expect_error($q$select app.alert_held('PK-MC-A2', 'work', 'normal')$q$, 'permission denied');
reset role;
select test.ok(app.alert_held('PK-MC-A2', 'drives', 'normal', '12:00'), 'a muted kind is held');
select test.ok(app.alert_held('PK-MC-A2', 'work', 'normal', '23:30') and app.alert_held('PK-MC-A2', 'work', 'normal', '06:00'), 'quiet hours cross midnight');
select test.ok(not app.alert_held('PK-MC-A2', 'work', 'normal', '12:00'), 'and end in the morning');
select test.ok(not app.alert_held('PK-MC-A2', 'drives', 'high', '23:30'), 'urgent alerts always go');
select test.ok(not app.alert_held('PK-MC-B1', 'drives', 'normal', '23:30'), 'no choices, nothing held');
