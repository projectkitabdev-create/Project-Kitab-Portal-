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

-- A third member of department A, so a part can be handed on.
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ('95049504-0000-0000-0000-000000000007', 'c7@example.org', now(), '{"provider":"google"}');
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
values ('PK-MC-A3', '95049504-0000-0000-0000-000000000007', 'Synthetic PK-MC-A3', 'f7@example.org', 'regular_member', 'active', 'tier_2', 'mc_a');
insert into public.member_departments (member_id, department_id) values ('PK-MC-A3', 'mc_a');
insert into public.role_assignments (member_id, role_code) values ('PK-MC-A3', 'regular_member');
\set two '[{"assignee":"PK-MC-A1","title":"Write it","hours":2},{"assignee":"PK-MC-A2","title":"Draw it","description":"Six drawings for the pages."}]'

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', :'a1', false);
set role authenticated;
select test.expect_error(format($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', %L)$q$, :'two'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select test.expect_error($q$select api.department_split_tasks('mc_a')$q$, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select test.expect_error($q$select 1 from public.split_tasks$q$, 'permission denied for table split_tasks');
reset role;
select set_config('request.jwt.claims', :'mgb', false);
set role authenticated;
select test.expect_error(format($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', %L)$q$, :'two'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', null)$q$, 'SPLIT_PARTS_INVALID');
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', '[{"assignee":"PK-MC-A1","title":"Write it"}]')$q$, 'SPLIT_PARTS_INVALID');
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', '[{"assignee":"PK-MC-A1","title":"Write it"},{"title":"Draw it"}]')$q$, 'SPLIT_PARTS_INVALID');
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', '[{"assignee":"PK-MC-A1","title":"Write it"},{"assignee":"PK-MC-A1","title":"Draw it"}]')$q$, 'SPLIT_PERSON_TAKEN');
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', '[{"assignee":"PK-MC-A1","title":"Write it"},{"assignee":"PK-MC-A2","title":"x"}]')$q$, 'SPLIT_PART_TITLE_INVALID');
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', '[{"assignee":"PK-MC-A1","title":"Write it"},{"assignee":"PK-MC-B1","title":"Draw it"}]')$q$, 'WORK_MEMBER_OUT_OF_DEPARTMENT');
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', '[{"assignee":"PK-MC-A1","title":"Write it"},{"assignee":"PK-MC-MGR","title":"Draw it"}]')$q$, 'CANNOT_ASSIGN_TO_SELF');
select test.expect_error($q$select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', '[{"assignee":"PK-MC-A1","title":"Write it"},{"assignee":"PK-MC-A2","title":"Draw it","dueDate":"2099-01-02"}]', '2099-01-01')$q$, 'SPLIT_PART_DUE_LATE');
select test.expect_error(format($q$select api.assign_split_task('mc_a', repeat('x', 81), 'A book made by two people.', %L)$q$, :'two'), 'SPLIT_TITLE_INVALID');
reset role;
select test.ok((select count(*) from public.work_assignments) = 0 and (select count(*) from public.split_tasks) = 0, 'a refused task in parts leaves nothing behind');

-- ================================================================= ASSIGN ==
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.assign_split_task('mc_a', 'Picture book', 'A book made by two people.', :'two', '2099-01-01', 'high') as r \gset
reset role;
select :'r'::jsonb ->> 'splitRef' as sp, :'r'::jsonb -> 'assignmentIds' ->> 0 as p1, :'r'::jsonb -> 'assignmentIds' ->> 1 as p2 \gset
select test.ok((select title = 'Picture book: Write it' and member_id = 'PK-MC-A1' and hours = 2 and due_date = '2099-01-01' and priority = 'high'
                  and description = 'A book made by two people.' from public.work_assignments where assignment_id = :'p1'), 'part 1 is a normal task that names the whole');
select test.ok((select part_position = 2 and part_title = 'Draw it' and hours is null and description = 'Six drawings for the pages.'
                  from public.work_assignments where assignment_id = :'p2'), 'part 2 keeps its own instructions');
select test.ok((select body = 'You have part 2 of 2 of “Picture book”: Draw it.' from public.notifications
                 where recipient_member_id = 'PK-MC-A2' and event_type = 'work.assignment_received'), 'the alert says which part it is');

-- ================================================================== READ ==
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select test.ok((select count(*) from public.work_assignments) = 1, 'a member still reads only their own part');
select test.ok((select api.split_task(:'p2') -> 'parts' -> 0 ->> 'who' = 'Synthetic PK-MC-A1' and api.split_task(:'p2') ->> 'state' = 'open'), 'they see who has the other part');
select test.expect_error(format($q$select api.split_task(%L)$q$, :'p1'), 'WORK_ASSIGNMENT_NOT_FOUND');
select test.expect_error(format($q$select api.cancel_split_task(%L, 'A synthetic reason here')$q$, :'sp'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
select api.submit_my_work(:'p2', 'Six drawings, done.', null);
reset role;
select set_config('request.jwt.claims', :'b1', false);
set role authenticated;
select test.expect_error(format($q$select api.split_task(%L)$q$, :'p1'), 'WORK_ASSIGNMENT_NOT_FOUND');
reset role;

-- ============================================ ONE APPROVAL IS NOT COMPLETE ==
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'p2'), 'request_changes', 'Please add a cover.');
select test.ok(api.split_task(:'p1') ->> 'state' = 'open', 'changes requested leaves it open');
reset role;
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.submit_my_work(:'p2', 'With a cover now.', null);
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'p2' and review_status = 'pending_review'), 'approve', '');
select test.ok(api.split_task(:'p1') ->> 'state' = 'open', 'one approved part does not complete the task');
select test.expect_error(format($q$select api.cancel_work_assignment(%L, 'A synthetic reason here')$q$, :'p1'), 'SPLIT_PART_CANCEL');
-- Hand part 1 on: not to someone who already has a part, then to a third person.
select test.expect_error(format($q$select api.reassign_task(%L, 'PK-MC-A2', 'A synthetic reason here')$q$, :'p1'), 'SPLIT_PERSON_TAKEN');
select test.expect_error(format($q$select api.reassign_task(%L, 'PK-MC-A3', 'A synthetic reason here')$q$, :'p2'), 'WORK_STATUS_NOT_CANCELLABLE');
select api.reassign_task(:'p1', 'PK-MC-A3', 'A synthetic reason here') ->> 'assignmentId' as p3 \gset
reset role;
select test.ok((select split_ref = :'sp' and part_position = 1 and part_title = 'Write it' and hours = 2 from public.work_assignments where assignment_id = :'p3'), 'the new person takes over the part and its hours');
select test.ok((select status = 'cancelled' and split_ref is null from public.work_assignments where assignment_id = :'p1'), 'the old copy leaves the task');
select test.ok((select completed_at is null from public.split_tasks where split_ref = :'sp'), 'moving a part never completes the task');

-- =============================================================== COMPLETE ==
select set_config('request.jwt.claims', '{"sub":"95049504-0000-0000-0000-000000000007"}', false);
set role authenticated;
select api.submit_my_work(:'p3', 'The words, done.', null);
reset role;
select test.ok((select completed_at is null from public.split_tasks where split_ref = :'sp'), 'handing in is not approval');
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'p3'), 'approve', '');
select test.ok(api.split_task(:'p3') ->> 'state' = 'complete', 'the last approval completes the task');
select test.ok(api.department_split_tasks('mc_a') -> 0 ->> 'state' = 'complete', 'the Board shows it finished');
select test.expect_error(format($q$select api.cancel_split_task(%L, 'A synthetic reason here')$q$, :'sp'), 'WORK_STATUS_NOT_CANCELLABLE');
reset role;
select test.ok((select array_agg(recipient_member_id order by recipient_member_id) from public.notifications where event_type = 'work.split_completed')
               = array['PK-MC-A2', 'PK-MC-A3', 'PK-MC-MGR'], 'everyone with a part, and the assigner, hear once');
select test.ok((select approved_hours = 2 from public.volunteering_entries where member_id = 'PK-MC-A3' and unique_reference = :'p3'), 'a part''s hours are credited on its own approval');
select test.ok((select count(*) = 1 from public.audit_log where event_type = 'work.split_completed' and target_id = :'sp'), 'completion is audited once');

-- =========================================================== CANCEL WHOLE ==
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.assign_split_task('mc_a', 'Second book', 'Another book by two people.', :'two') as r \gset
reset role;
select :'r'::jsonb ->> 'splitRef' as sp, :'r'::jsonb -> 'assignmentIds' ->> 0 as p1, :'r'::jsonb -> 'assignmentIds' ->> 1 as p2 \gset
select set_config('request.jwt.claims', :'a2', false);
set role authenticated;
select api.submit_my_work(:'p2', 'Drawings again.', null);
reset role;
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.review_work_submission((select submission_id from public.work_submissions where assignment_id = :'p2'), 'approve', '');
select test.expect_error(format($q$select api.cancel_split_task(%L, 'short')$q$, :'sp'), 'WORK_CANCEL_REASON_REQUIRED');
select test.ok((api.cancel_split_task(:'sp', 'The book is not needed now.') ->> 'partsCancelled')::int = 1, 'cancelling closes the open part');
select test.ok(jsonb_array_length(api.department_split_tasks('mc_a')) = 1, 'a cancelled task leaves the Board');
reset role;
select test.ok((select status from public.work_assignments where assignment_id = :'p2') = 'approved'
           and (select status from public.work_assignments where assignment_id = :'p1') = 'cancelled', 'approved work keeps its approval');
select test.ok((select completed_at is null and cancelled_at is not null from public.split_tasks where split_ref = :'sp'), 'a cancelled task is never complete');

-- An ordinary task still cancels, and is not in parts.
select set_config('request.jwt.claims', :'mgr', false);
set role authenticated;
select api.assign_department_task('mc_a', 'PK-MC-A1', 'Solo task', 'Only one person on this.', null) ->> 'assignmentId' as solo \gset
select test.ok(api.split_task(:'solo') is null, 'an ordinary task has no parts');
select test.ok((api.cancel_work_assignment(:'solo', 'A synthetic reason here') ->> 'ok')::boolean, 'an ordinary task still cancels');
reset role;
