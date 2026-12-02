-- =============================================================================
-- Migration 1600: Department workspaces. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'cd', 'Curriculum Development', 'active'), ('programmes', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('77777777-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'm1@example.org'), (3, 'm2@example.org'), (4, 'out@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-MGR', '77777777-0000-0000-0000-000000000001', 'Synthetic CD Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'cd'),
  ('PK-M1',  '77777777-0000-0000-0000-000000000002', 'Synthetic Member 1',   'm1@example.org',  'regular_member', 'active', 'tier_2', 'cd'),
  ('PK-M2',  '77777777-0000-0000-0000-000000000003', 'Synthetic Member 2',   'm2@example.org',  'regular_member', 'active', 'tier_2', 'gd');
insert into public.member_departments (member_id, department_id) values ('PK-MGR', 'cd'), ('PK-M1', 'cd'), ('PK-M2', 'gd');
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-MGR', 'PK-M1', 'PK-M2']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-MGR', 'department_manager', 'cd');

-- ============================================================= CATALOGUE ==
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) from public.workflow_templates) = 0, 'a Google account without a membership cannot read workflows');
reset role;
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from public.workflow_templates) = 6, 'an active member reads the six workflows');
select test.ok((select array_agg(stage_id order by sort_order) from public.workflow_stages where template_id = 'curriculum_module')
               = array['research', 'create', 'practical_check'], 'Curriculum stages are in order');
select test.expect_error($q$insert into public.department_workflows (department_id, template_id, set_by_member_id) values ('gd', 'design_piece', 'PK-M2')$q$, 'permission denied');
select test.expect_error($q$update public.workflow_stages set label = 'x'$q$, 'permission denied');
select test.expect_error($q$select api.set_department_workflow('gd', 'design_piece')$q$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;

-- ============================================================ SET WORKFLOW ==
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.set_department_workflow('gd', 'design_piece')$q$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
-- Before any choice the department is on General; the original assign function lands there.
select (api.create_work_assignment('cd', 'PK-M1', 'Old-style task', 'Created through the original function.', null) ->> 'assignmentId') as wa_old \gset
select test.expect_error($q$select api.set_department_workflow('cd', 'rocket_science')$q$, 'WORKFLOW_TEMPLATE_NOT_FOUND');
select test.ok((api.set_department_workflow('cd', 'curriculum_module') ->> 'previous') = 'general', 'the manager picks Curriculum module (was general)');
select test.ok((api.set_department_workflow('cd', 'curriculum_module') ->> 'unchanged')::boolean, 'picking it again changes nothing');
reset role;
select test.ok((select set_by_member_id = 'PK-MGR' from public.department_workflows where department_id = 'cd'), 'who chose it is recorded');
select test.ok(exists (select 1 from public.audit_log where event_type = 'work.workflow_set' and target_id = 'cd'), 'the choice is audited');

-- ================================================================ ASSIGN ==
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.assign_department_task('cd', 'PK-M1', 'Fractions module', 'Fractions with roti and coins.', null, 'normal', '{}')$q$, 'WORK_DETAIL_REQUIRED');
select test.expect_error($q$select api.assign_department_task('cd', 'PK-M1', 'Fractions module', 'Fractions with roti and coins.', null, 'normal', '{"topic": "Fractions", "age_group": "9 to 11", "colour": "red"}')$q$, 'WORK_DETAIL_UNKNOWN');
select test.expect_error($q$select api.assign_department_task('cd', 'PK-M1', 'Fractions module', 'Fractions with roti and coins.', null, 'normal', '{"topic": 7, "age_group": "9 to 11"}')$q$, 'WORK_DETAILS_INVALID');
select test.expect_error($q$select api.assign_department_task('cd', 'PK-M1', 'Fractions module', 'Fractions with roti and coins.', null, 'normal', '["Fractions"]')$q$, 'WORK_DETAILS_INVALID');
select test.expect_error(format($q$select api.assign_department_task('cd', 'PK-M1', 'Fractions module', 'Fractions with roti and coins.', null, 'normal', %L)$q$,
                                jsonb_build_object('topic', repeat('x', 201), 'age_group', '9 to 11')), 'WORK_DETAIL_TOO_LONG');
select test.expect_error($q$select api.assign_department_task('gd', 'PK-M2', 'Poster', 'A poster for the drive.', null, 'normal', '{}')$q$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select (api.assign_department_task('cd', 'PK-M1', 'Fractions module', 'Fractions with roti and coins.', current_date + 7, 'high',
        '{"topic": "  Fractions ", "age_group": "9 to 11 years", "requirements": ""}') ->> 'assignmentId') as wa \gset
-- The original function has no fields, so it is refused where the workflow requires some.
select test.expect_error($q$select api.create_work_assignment('cd', 'PK-M1', 'Old-style task', 'Created through the original function.', null)$q$, 'WORK_DETAIL_REQUIRED');
reset role;
select test.ok((select workflow_template_id = 'curriculum_module' and stage_id = 'research' and status = 'assigned'
                       and details = '{"topic": "Fractions", "age_group": "9 to 11 years"}'::jsonb
                from public.work_assignments where assignment_id = :'wa'), 'the task starts at Research with cleaned details (empty ones dropped)');
select test.ok((select workflow_template_id = 'general' and stage_id = 'plan' from public.work_assignments where assignment_id = :'wa_old'),
               'the original function placed its task in the General workflow');

-- Field types: select options and dates (Content piece).
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.set_department_workflow('cd', 'content_piece');
select test.expect_error($q$select api.assign_department_task('cd', 'PK-M1', 'Blog', 'A blog about libraries.', null, 'normal', '{"format": "Poem"}')$q$, 'WORK_DETAIL_OPTION_INVALID');
select test.expect_error($q$select api.assign_department_task('cd', 'PK-M1', 'Blog', 'A blog about libraries.', null, 'normal', '{"format": "Website blog", "publish_date": "2027-02-30"}')$q$, 'WORK_DETAIL_DATE_INVALID');
select test.expect_error($q$select api.assign_department_task('cd', 'PK-M1', 'Blog', 'A blog about libraries.', null, 'normal', '{"format": "Website blog", "publish_date": "next week"}')$q$, 'WORK_DETAIL_DATE_INVALID');
select test.ok((api.assign_department_task('cd', 'PK-M1', 'Blog', 'A blog about libraries.', null, 'normal', '{"format": "Website blog", "publish_date": "2027-01-15"}') ->> 'stageId') = 'brainstorm',
               'a new task follows the newly chosen workflow');
select api.set_department_workflow('cd', 'curriculum_module');
reset role;
select test.ok((select workflow_template_id from public.work_assignments where assignment_id = :'wa') = 'curriculum_module',
               'changing the workflow leaves existing tasks in theirs');

-- ================================================================== MOVE ==
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.move_my_work_stage(%L, 'create')$q$, :'wa'), 'WORK_ASSIGNMENT_NOT_FOUND');
select test.ok((select count(*) from public.work_assignments) = 0, 'another department''s member still cannot see the task');
reset role;
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from public.department_workflows) = 1, 'members can see which workflow their department uses');
select test.expect_error(format($q$select api.move_my_work_stage(%L, 'concept')$q$, :'wa'), 'WORK_STAGE_INVALID');
select test.ok((api.move_my_work_stage(:'wa', 'create') ->> 'status') = 'in_progress', 'the member moves their task to Create, which starts it');
select test.ok((api.move_my_work_stage(:'wa', 'create') ->> 'unchanged')::boolean, 'moving to the same stage changes nothing');
select test.ok((api.move_my_work_stage(:'wa', 'research') ->> 'stageId') = 'research', 'the member can step back a stage');
select api.move_my_work_stage(:'wa', 'practical_check');
select api.submit_my_work(:'wa', 'Module attached.', 'https://docs.example.org/fractions');
select test.expect_error(format($q$select api.move_my_work_stage(%L, 'create')$q$, :'wa'), 'WORK_STAGE_NOT_MOVABLE');
reset role;
select test.ok((select stage_id = 'practical_check' and status = 'submitted' and started_at is not null and stage_changed_at is not null
                from public.work_assignments where assignment_id = :'wa'), 'the task is submitted from its last stage');
select test.ok((select count(*) from public.audit_log where event_type = 'work.stage_moved' and target_id = :'wa') = 3, 'each real move is audited');

-- Changes requested: the member can move again.
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'wa'), 'request_changes', 'Add a game for the Apply step.');
select test.ok((select count(*) from public.work_assignments where department_id = 'cd') = 3, 'the manager sees the whole department board');
reset role;
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.move_my_work_stage(:'wa', 'create') ->> 'status') = 'in_progress', 'after changes are requested the member reopens a stage');
reset role;

-- A task with no workflow (created before this migration) cannot be moved, only submitted as before.
insert into public.work_assignments (member_id, department_id, title, description, assigned_by_member_id)
values ('PK-M1', 'cd', 'Legacy task', 'Inserted without a workflow.', 'PK-MGR');
select set_config('request.jwt.claims', '{"sub":"77777777-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.move_my_work_stage((select assignment_id from public.work_assignments where title = 'Legacy task'), 'create')$q$, 'WORK_HAS_NO_WORKFLOW');
reset role;
select test.expect_error($q$update public.work_assignments set workflow_template_id = 'general' where title = 'Legacy task'$q$, 'work_stage_pair');
