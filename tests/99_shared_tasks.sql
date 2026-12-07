-- =============================================================================
-- Migration 4200: Shared tasks. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'cd', 'Curriculum Development', 'active'), ('programmes', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('88888888-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'm1@example.org'), (3, 'm2@example.org'), (4, 'm3@example.org'), (5, 'gd@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-MGR', '88888888-0000-0000-0000-000000000001', 'Synthetic CD Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'cd'),
  ('PK-M1',  '88888888-0000-0000-0000-000000000002', 'Synthetic Member 1',   'm1@example.org',  'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-M2',  '88888888-0000-0000-0000-000000000003', 'Synthetic Member 2',   'm2@example.org',  'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-M3',  '88888888-0000-0000-0000-000000000004', 'Synthetic Member 3',   'm3@example.org',  'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-GD',  '88888888-0000-0000-0000-000000000005', 'Synthetic Designer',   'gd@example.org',  'regular_member', 'active', 'tier_2', 'gd');
insert into public.member_departments (member_id, department_id) values
  ('PK-MGR', 'cd'), ('PK-M1', 'cd'), ('PK-M2', 'cd'), ('PK-M3', 'cd'), ('PK-GD', 'gd');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-MGR', 'PK-M1', 'PK-M2', 'PK-M3', 'PK-GD']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MGR', 'department_manager', 'cd');

-- ============================================================== BLOCKED ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.assign_shared_task('cd', array['PK-M2', 'PK-M3'], 'Shared poster', 'A poster made together.', null)$q$,
                         'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.assign_shared_task('cd', array['PK-M1'], 'Shared poster', 'A poster made together.', null)$q$,
                         'WORK_SHARED_ASSIGNEES_INVALID');
select test.expect_error($q$select api.assign_shared_task('cd', array['PK-M1', 'PK-M1'], 'Shared poster', 'A poster made together.', null)$q$,
                         'WORK_SHARED_ASSIGNEES_INVALID');
select test.expect_error($q$select api.assign_shared_task('cd', array['PK-M1', null], 'Shared poster', 'A poster made together.', null)$q$,
                         'WORK_SHARED_ASSIGNEES_INVALID');
select test.expect_error($q$select api.assign_shared_task('cd', null, 'Shared poster', 'A poster made together.', null)$q$,
                         'WORK_SHARED_ASSIGNEES_INVALID');
select test.expect_error($q$select api.assign_shared_task('cd', array['PK-M1', 'PK-GD'], 'Shared poster', 'A poster made together.', null)$q$,
                         'WORK_MEMBER_OUT_OF_DEPARTMENT');
select test.expect_error($q$select api.assign_shared_task('cd', array['PK-M1', 'PK-MGR'], 'Shared poster', 'A poster made together.', null)$q$,
                         'CANNOT_ASSIGN_TO_SELF');
reset role;
select test.ok((select count(*) from public.work_assignments) = 0, 'a refused shared task leaves no rows behind');

-- ================================================================ ASSIGN ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.assign_shared_task('cd', array['PK-M1', 'PK-M2', 'PK-M3'], 'Shared lesson plan', 'One lesson plan, three writers.', current_date + 5, 'high') as r \gset
reset role;
select test.ok((:'r'::jsonb ->> 'sharedRef') ~ '^WS-[A-F0-9]{12}$', 'the shared task gets a WS- reference');
select test.ok(jsonb_array_length(:'r'::jsonb -> 'assignmentIds') = 3, 'one assignment per member');
select test.ok((select count(*) = 3 and count(distinct member_id) = 3 and bool_and(title = 'Shared lesson plan' and priority = 'high'
                and status = 'assigned' and assigned_by_member_id = 'PK-MGR' and due_date = current_date + 5)
                from public.work_assignments where shared_ref = :'r'::jsonb ->> 'sharedRef'),
               'each member has their own copy with the same title, priority, due date and assigner');
select test.ok((select count(*) from public.notifications where event_type = 'work.assignment_received') = 3, 'each member is notified');
select test.ok(exists (select 1 from public.audit_log where event_type = 'work.shared_assigned' and target_id = :'r'::jsonb ->> 'sharedRef'),
               'the shared assignment is audited');
select test.expect_error(format($q$update public.work_assignments set shared_ref = 'bad' where assignment_id = %L$q$,
                                (select assignment_id from public.work_assignments where member_id = 'PK-M1')), 'work_shared_ref_format');

-- ======================================================== OWN PROGRESS ==
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000002"}', false);
set role authenticated;
select assignment_id as wa1 from public.work_assignments where member_id = 'PK-M1' \gset
select test.ok((select count(*) from public.work_assignments) = 1, 'a member still reads only their own row');
select test.ok((api.move_my_work_stage(:'wa1', (select stage_id from public.workflow_stages
                                                where template_id = 'general' order by sort_order offset 1 limit 1)) ->> 'status') = 'in_progress',
               'one member starts their own copy');
select test.ok((select array_agg(display_name || ':' || status order by display_name) from api.shared_task_peers(:'wa1'))
               = array['Synthetic Member 2:assigned', 'Synthetic Member 3:assigned'], 'they see who else has it and how far each is');
reset role;
select test.ok((select count(*) from public.work_assignments where shared_ref is not null and status = 'assigned') = 2,
               'the others are not moved by it');

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select array_agg(display_name || ':' || status order by display_name)
                from api.shared_task_peers((select assignment_id from public.work_assignments where member_id = 'PK-M2')))
               = array['Synthetic Member 1:in_progress', 'Synthetic Member 3:assigned'], 'progress shows to the other members');
select test.expect_error(format($q$select * from api.shared_task_peers(%L)$q$, :'wa1'), 'WORK_ASSIGNMENT_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error(format($q$select * from api.shared_task_peers(%L)$q$, :'wa1'), 'WORK_ASSIGNMENT_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) from api.shared_task_peers(:'wa1')) = 2, 'the department manager sees the peers too');
select test.ok((api.cancel_work_assignment(:'wa1', 'Member 1 moved to another project.') ->> 'ok')::boolean, 'one copy can be cancelled');
reset role;
select test.ok((select count(*) from public.work_assignments where shared_ref is not null and status <> 'cancelled') = 2,
               'cancelling one copy leaves the others');

-- A single task has no peers.
select set_config('request.jwt.claims', '{"sub":"88888888-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.assign_department_task('cd', 'PK-M1', 'Solo task', 'Only one person on this.', null) ->> 'assignmentId') as solo \gset
select test.ok((select count(*) from api.shared_task_peers(:'solo')) = 0, 'a single task has no peers');
reset role;
