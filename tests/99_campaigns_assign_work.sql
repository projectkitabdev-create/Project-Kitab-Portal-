-- =============================================================================
-- Migration 6110: Campaigns leadership can assign work in every department.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('caw_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('caw_div', 'caw_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('61106110-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 4) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select m, ('61106110-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || m, 'c' || n || '@example.org',
       t, 'active', tier, d
from (values (1, 'PK-CW-T1', 'regular_member', 'tier_1', 'caw_a'), (2, 'PK-CW-CL', 'appointed_role', null, null),
             (3, 'PK-CW-HR', 'appointed_role', null, null), (4, 'PK-CW-MGR', 'appointed_role', null, 'caw_a')) v(n, m, t, tier, d);
insert into public.member_departments (member_id, department_id) values ('PK-CW-T1', 'caw_a'), ('PK-CW-MGR', 'caw_a');
insert into public.role_assignments (member_id, role_code) values ('PK-CW-T1', 'regular_member');
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-CW-CL', 'campaigns_leadership', null), ('PK-CW-HR', 'hr_admin', null), ('PK-CW-MGR', 'department_manager', 'caw_a');

-- The grant is in the template and was audited once.
select test.ok(exists (select 1 from public.role_capabilities where role_code = 'campaigns_leadership' and capability_code = 'work.assign.all'),
               'Campaigns leadership holds work.assign.all');
select test.ok(app.member_has_capability('PK-CW-CL', 'work.assign.all'), 'a Campaigns leadership member has work.assign.all');
select test.ok(app.member_has_capability('PK-CW-HR', 'work.assign.all'), 'the HR Lead holds it too (migration 20261218000200)');

-- Campaigns leadership assigns a task in a department they are not part of.
select set_config('request.jwt.claims', '{"sub":"61106110-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.create_work_assignment('caw_a', 'PK-CW-T1', 'Draft campaign post', 'Draft the post for the weekend drive.', current_date + 5) ->> 'ok')::boolean,
               'Campaigns leadership can assign work in any department');
reset role;

-- The volunteer hands it in; review stays with the department head, not Campaigns leadership.
select set_config('request.jwt.claims', '{"sub":"61106110-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.start_my_work((select assignment_id from public.work_assignments where member_id = 'PK-CW-T1'));
select api.submit_my_work((select assignment_id from public.work_assignments where member_id = 'PK-CW-T1'), 'Draft attached.', 'https://docs.example.org/draft');
reset role;
select set_config('request.jwt.claims', '{"sub":"61106110-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.review_work_submission((select submission_id from public.work_submissions limit 1), 'approve', '') ->> 'ok')::boolean,
               'and reviews it (migration 27200)');
reset role;

-- The HR Lead (migration 20261218000200) assigns in any department but still cannot review.
select set_config('request.jwt.claims', '{"sub":"61106110-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.create_work_assignment('caw_a', 'PK-CW-T1', 'Another task', 'The HR Lead can assign this one.', current_date + 5) ->> 'ok')::boolean,
               'the HR Lead assigns a task');
select test.expect_error($q$select api.review_work_submission((select submission_id from public.work_submissions limit 1), 'approve', '')$q$, 'NOT_AUTHORISED');
reset role;
