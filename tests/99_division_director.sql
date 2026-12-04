-- =============================================================================
-- Migration 3700: the Division Director role exists, is appointable per department, and
-- carries the Department Director's capabilities. SYNTHETIC data only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

select test.ok((select member_type = 'appointed_role' and scope_kind = 'department' and is_protected and not is_council_role
                  from public.role_definitions where role_code = 'division_director'), 'division director: an appointed, department-scoped role');
select test.ok((select array_agg(capability_code order by capability_code) from public.role_capabilities where role_code = 'division_director')
               is not distinct from
               (select array_agg(capability_code order by capability_code) from public.role_capabilities where role_code = 'department_director')
               and exists (select 1 from public.role_capabilities where role_code = 'division_director'),
               'division director: same capabilities as the Department Director');
select test.ok((select array_agg(capability_code order by capability_code) from public.role_allowed_capabilities where role_code = 'division_director')
               is not distinct from
               (select array_agg(capability_code order by capability_code) from public.role_allowed_capabilities where role_code = 'department_director'),
               'division director: same allowed capabilities as the Department Director');

-- Migration 3800: a Division Director counts as a head of the departments it is appointed to,
-- in the issues ladder, request routing, the leave lists and the dashboard; a plain member does not.
insert into public.divisions (division_id, name) values ('dd_division', 'Synthetic Division');
insert into public.departments (division_id, department_id, name, status) values
  ('dd_division', 'dd_one', 'Synthetic One', 'active'), ('dd_division', 'dd_two', 'Synthetic Two', 'active'), ('dd_division', 'dd_other', 'Synthetic Other', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
  ('6b6b6b6b-0000-0000-0000-000000000001', 'dd@example.org', now(), '{"provider":"google"}'),
  ('6b6b6b6b-0000-0000-0000-000000000002', 'dm@example.org', now(), '{"provider":"google"}');
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-DD', '6b6b6b6b-0000-0000-0000-000000000001', 'Synthetic Director', 'dd@example.org', 'appointed_role', 'active', null, 'dd_one', now()),
  ('PK-DM', '6b6b6b6b-0000-0000-0000-000000000002', 'Synthetic Member', 'dm@example.org', 'regular_member', 'active', 'tier_1', 'dd_one', now());
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-DD', 'regular_member', null), ('PK-DM', 'regular_member', null),
  ('PK-DD', 'division_director', 'dd_one'), ('PK-DD', 'division_director', 'dd_two');

select test.ok('PK-DD' in (select app.department_heads('dd_two')), 'division director: routed department requests');
select test.ok('PK-DD' not in (select app.department_heads('dd_other')), 'division director: not a head outside its departments');
select test.ok('PK-DD' in (select app.issue_handlers('department', 'dd_one')), 'division director: handles department-level issues');

-- Checked as the owner with each member's sign-in claims (these helpers run inside api.* only).
select set_config('request.jwt.claims', '{"sub":"6b6b6b6b-0000-0000-0000-000000000001"}', false);
select test.ok(app.is_department_head('dd_one') and not app.is_department_head('dd_other'), 'division director: head of its own departments only');
select test.ok(app.can_see_leaves(), 'division director: sees the leave lists');
select test.ok(app.can_see_dashboard(), 'division director: opens the organisation dashboard');
select set_config('request.jwt.claims', '{"sub":"6b6b6b6b-0000-0000-0000-000000000002"}', false);
select test.ok(not app.can_see_leaves() and not app.can_see_dashboard() and not app.is_department_head('dd_one'), 'division director: a plain member gets none of it');

-- Migration 3900: the no-show list, campaign deliverable notices and volunteering hours review.
insert into public.member_departments (member_id, department_id) values ('PK-DM', 'dd_one');
select set_config('request.jwt.claims', '{"sub":"6b6b6b6b-0000-0000-0000-000000000001"}', false);
select test.ok(app.can_manage_no_show_list('PK-DM'), 'division director: manages the no-show list for its departments');
select set_config('request.jwt.claims', '{"sub":"6b6b6b6b-0000-0000-0000-000000000002"}', false);
select test.ok(not app.can_manage_no_show_list('PK-DD'), 'division director: a plain member cannot manage the no-show list');
select test.ok('PK-DD' in (select app.members_with_capability('work.read.department', array['department_director', 'division_director'], 'dd_two')),
               'division director: told about campaign deliverables for its departments');
select test.ok('PK-DD' in (select app.members_with_capability('volunteer.hours.review.department', array['department_director', 'division_director'], 'dd_one')),
               'division director: reviews volunteering hours for its departments');
