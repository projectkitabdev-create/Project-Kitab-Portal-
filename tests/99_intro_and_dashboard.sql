-- =============================================================================
-- Migration 3400: the first-login intro and the organisation dashboard.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'cd', 'Curriculum Development', 'active'), ('programmes', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('4e4e4e4e-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'm1@example.org'), (3, 'hr@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-MGR', '4e4e4e4e-0000-0000-0000-000000000001', 'Synthetic CD Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'cd', now()),
  ('PK-M1',  '4e4e4e4e-0000-0000-0000-000000000002', 'Synthetic Member 1',   'm1@example.org',  'regular_member', 'active', 'tier_2', 'cd', now()),
  ('PK-HR',  '4e4e4e4e-0000-0000-0000-000000000003', 'Synthetic HR',         'hr@example.org',  'appointed_role', 'active', null,     'gd', now());
insert into public.member_departments (member_id, department_id) values ('PK-MGR', 'cd'), ('PK-M1', 'cd'), ('PK-HR', 'gd');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-MGR', 'PK-M1', 'PK-HR']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MGR', 'department_manager', 'cd');
insert into public.role_assignments (member_id, role_code) values ('PK-HR', 'hr_admin');
insert into public.work_assignments (member_id, department_id, title, description, priority, status, due_date, assigned_by_member_id) values
  ('PK-M1', 'cd', 'Synthetic overdue module', 'A synthetic module that is late.', 'high', 'in_progress', current_date - 3, 'PK-MGR'),
  ('PK-M1', 'cd', 'Synthetic module for review', 'A synthetic module sent for review.', 'normal', 'submitted', current_date + 3, 'PK-MGR');
insert into public.work_assignments (member_id, department_id, title, description, status, assigned_by_member_id, is_demo) values
  ('PK-M1', 'cd', 'Synthetic demo task', 'Demo work that must not count.', 'assigned', 'PK-MGR', true);
insert into public.leaves (member_id, department_id, kind, starts_on, ends_on, reason, status, decided_at, decided_by_member_id) values
  ('PK-M1', 'cd', 'exams', current_date - 1, current_date + 1, 'Synthetic exam week away', 'approved', now(), 'PK-MGR');

-- =================================================================== INTRO ==
select set_config('request.jwt.claims', '{"sub":"4e4e4e4e-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok(not exists (select 1 from public.portal_intro), 'intro: a new member has not started');
select test.expect_error($q$select api.intro_complete()$q$, 'INTRO_NOT_STARTED');
select test.expect_error($q$select api.intro_mark_stop('Not a stop!')$q$, 'INTRO_STOP_INVALID');
select api.intro_mark_stop('welcome');
select api.intro_mark_stop('home');
select api.intro_mark_stop('welcome');
select test.ok((select stops_done = '{welcome,home}' from public.portal_intro), 'intro: stops are saved once, in order');
select test.ok((select completed_at is null from public.portal_intro), 'intro: not finished until the member finishes it');
select test.ok((api.intro_complete() ->> 'completedAt') is not null, 'intro: the member finishes it');
select test.expect_error($q$update public.portal_intro set completed_at = null$q$, 'permission denied');
select test.expect_error($q$insert into public.portal_intro (member_id) values ('PK-MGR')$q$, 'permission denied');
reset role;

-- Another member sees only their own progress.
select set_config('request.jwt.claims', '{"sub":"4e4e4e4e-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok(not exists (select 1 from public.portal_intro), 'intro: a member cannot see someone else''s progress');
reset role;

-- =============================================================== DASHBOARD ==
-- A regular member is refused.
select set_config('request.jwt.claims', '{"sub":"4e4e4e4e-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.organisation_dashboard()$q$, 'DASHBOARD_NOT_AUTHORISED');
reset role;

-- A department manager sees the whole organisation, as counts.
select set_config('request.jwt.claims', '{"sub":"4e4e4e4e-0000-0000-0000-000000000001"}', false);
set role authenticated;
create temporary table dash as select api.organisation_dashboard() j;
reset role;
select test.ok((select (j -> 'people' ->> 'activeMembers')::int = 3 from dash), 'dashboard: active members counted');
select test.ok((select (j -> 'people' ->> 'awayToday')::int = 1 from dash), 'dashboard: who is away today counted');
select test.ok((select (j -> 'people' ->> 'introFinished')::int = 1 from dash), 'dashboard: finished intros counted');
select test.ok((select (j -> 'work' ->> 'open')::int = 2 from dash), 'dashboard: open work counted, demo work left out');
select test.ok((select (j -> 'work' ->> 'overdue')::int = 1 and (j -> 'work' ->> 'awaitingReview')::int = 1 from dash), 'dashboard: overdue and review queue');
select test.ok((select jsonb_array_length(j -> 'departments') = 2 from dash), 'dashboard: one row per active department');
select test.ok((select (d ->> 'mine')::boolean and (d ->> 'overdue')::int = 1 and (d ->> 'members')::int = 2
                  from dash, jsonb_array_elements(j -> 'departments') d where d ->> 'departmentId' = 'cd'), 'dashboard: the manager''s own department is marked');
select test.ok((select not (d ->> 'mine')::boolean from dash, jsonb_array_elements(j -> 'departments') d where d ->> 'departmentId' = 'gd'),
               'dashboard: other departments are not marked');
select test.ok((select position('Synthetic Member 1' in j::text) = 0 and position('PK-M1' in j::text) = 0 from dash), 'dashboard: names no member');

-- HR sees it too.
select set_config('request.jwt.claims', '{"sub":"4e4e4e4e-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.organisation_dashboard() -> 'work' ->> 'open')::int = 2, 'dashboard: HR sees the organisation');
reset role;

-- A revoked manager loses it.
update public.role_assignments set revoked_at = now(), revoked_by_member_id = 'PK-HR' where member_id = 'PK-MGR' and role_code = 'department_manager';
select set_config('request.jwt.claims', '{"sub":"4e4e4e4e-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.organisation_dashboard()$q$, 'DASHBOARD_NOT_AUTHORISED');
reset role;
