-- =============================================================================
-- Migration 2600: workflow builder (proposed by department heads or the board,
-- approved by both HR and Integrated Operations).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('multimedia', 'Multimedia'), ('operations', 'Operations');
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia', 'cw', 'Content Writing', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('94949494-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'w' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-CWM', '94949494-0000-0000-0000-000000000001', 'Synthetic Writer',     'w1@example.org', 'regular_member', 'active', 'tier_1', 'cw', now()),
  ('PK-CWH', '94949494-0000-0000-0000-000000000002', 'Synthetic CW Manager', 'w2@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-GDH', '94949494-0000-0000-0000-000000000003', 'Synthetic GD Director','w3@example.org', 'appointed_role', 'active', null,     'gd', now()),
  ('PK-HR',  '94949494-0000-0000-0000-000000000004', 'Synthetic HR',         'w4@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-IO',  '94949494-0000-0000-0000-000000000005', 'Synthetic IO',         'w5@example.org', 'appointed_role', 'active', null,     'gd', now()),
  ('PK-EC',  '94949494-0000-0000-0000-000000000006', 'Synthetic Council',    'w6@example.org', 'appointed_role', 'active', null,     'gd', now()),
  ('PK-BTH', '94949494-0000-0000-0000-000000000007', 'Synthetic HR and IO',  'w7@example.org', 'appointed_role', 'active', null,     'gd', now());
insert into public.member_departments (member_id, department_id) values
  ('PK-CWM', 'cw'), ('PK-CWH', 'cw'), ('PK-GDH', 'gd'), ('PK-HR', 'cw'), ('PK-IO', 'gd'), ('PK-EC', 'gd'), ('PK-BTH', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-CWM', 'PK-CWH', 'PK-GDH', 'PK-HR', 'PK-IO', 'PK-EC', 'PK-BTH']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-CWH', 'department_manager', 'cw'), ('PK-GDH', 'department_director', 'gd'),
  ('PK-HR', 'hr_admin', null), ('PK-IO', 'integrated_operations', null), ('PK-EC', 'executive_council', null),
  ('PK-BTH', 'hr_admin', null), ('PK-BTH', 'integrated_operations', null);

\set stages '\'[{"label":"Research","hint":"Find three sources"},{"label":"Draft"},{"label":"Peer check"}]\''
\set fields '\'[{"label":"Audience","type":"select","required":true,"options":["Children","Parents","Volunteers"]},{"label":"Due on","type":"date"}]\''

-- ================================================================ PROPOSING ==
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.propose_workflow('cw', 'Member try', 'A regular member cannot propose one.', '', '[{"label":"A1"},{"label":"B1"}]')$q$, 'WORKFLOW_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.propose_workflow('gd', 'Other department', 'A manager proposes for their own department only.', '', '[{"label":"A1"},{"label":"B1"}]')$q$, 'WORKFLOW_NOT_AUTHORISED');
select test.expect_error($q$select api.propose_workflow('cw', 'One stage', 'Two stages at least, please.', '', '[{"label":"Only"}]')$q$, 'WORKFLOW_STAGES_INVALID');
select test.expect_error($q$select api.propose_workflow('cw', 'Repeat stage', 'Stage names must differ.', '', '[{"label":"Draft"},{"label":"draft"}]')$q$, 'WORKFLOW_STAGE_DUPLICATE');
select test.expect_error($q$select api.propose_workflow('cw', 'Bad choice', 'A choice needs two options.', '', '[{"label":"A1"},{"label":"B1"}]', '[{"label":"Pick","type":"select","options":["One"]}]')$q$, 'WORKFLOW_FIELD_OPTIONS_INVALID');
select test.expect_error($q$select api.propose_workflow('cw', 'Bad type', 'Field types are text, select or date.', '', '[{"label":"A1"},{"label":"B1"}]', '[{"label":"Pick","type":"number"}]')$q$, 'WORKFLOW_FIELD_TYPE_INVALID');
select test.expect_error($q$select api.propose_workflow('cw', 'General', 'The name is already in the catalogue.', '', '[{"label":"A1"},{"label":"B1"}]')$q$, 'WORKFLOW_NAME_TAKEN');
select (api.propose_workflow('cw', 'Blog post', 'Researched articles for the website blog.', 'Sources in the note.', :stages::jsonb, :fields::jsonb) ->> 'proposalId') as wf \gset
select test.expect_error($q$select api.propose_workflow('cw', 'blog POST', 'Same name as an open proposal.', '', '[{"label":"A1"},{"label":"B1"}]')$q$, 'WORKFLOW_NAME_TAKEN');
reset role;
select test.ok((select status = 'pending' and jsonb_array_length(stages) = 3 and fields->0->>'name' = 'f1' and fields->1->>'name' = 'f2'
                       and fields->0->'options' = '["Children","Parents","Volunteers"]'::jsonb and (fields->1->>'required')::boolean = false
                from public.workflow_proposals where proposal_id = :'wf'), 'proposed: stages and fields are cleaned and named f1, f2');
select test.ok((select count(*) = 3 from public.notifications where related_record_id = :'wf' and event_type = 'workflow.proposed'
                and recipient_member_id in ('PK-HR', 'PK-IO', 'PK-BTH')), 'HR and Integrated Operations are told');

select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000006"}', false);
set role authenticated;
select (api.propose_workflow('gd', 'Board idea', 'The Council can propose for any department.', '', '[{"label":"Sketch"},{"label":"Final"}]', null, false) ->> 'proposalId') as wf2 \gset
reset role;
select test.ok((select use_when_approved = false and fields = '[]'::jsonb from public.workflow_proposals where proposal_id = :'wf2'), 'the board proposes for any department');

-- =============================================================== VISIBILITY ==
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.workflow_proposals), 'regular members see no proposals');
select test.ok((select jsonb_array_length(api.workflow_proposals()->'proposals') = 0 and jsonb_array_length(api.workflow_proposals()->'proposeFor') = 0),
               'the page call shows a member nothing to propose or approve');
reset role;
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) = 1 from public.workflow_proposals), 'a department head sees their own department''s proposals only');
reset role;
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) = 2 from public.workflow_proposals), 'HR sees every proposal');
select test.ok((select (api.workflow_proposals()->>'canApproveHr')::boolean and not (api.workflow_proposals()->>'canApproveIo')::boolean),
               'HR can approve for HR only');
select test.expect_error(format('update public.workflow_proposals set status = %L where proposal_id = %L', 'approved', :'wf'), 'permission denied');
reset role;

-- ================================================================ APPROVING ==
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf', 'hr'), 'WORKFLOW_APPROVAL_NOT_AUTHORISED');
reset role;
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf', 'io'), 'WORKFLOW_APPROVAL_NOT_AUTHORISED');
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf', 'boss'), 'WORKFLOW_SIDE_INVALID');
select test.ok((api.approve_workflow(:'wf', 'hr', 'Volunteer policy section 4 updated.') ->> 'live')::boolean = false, 'HR approves: not live yet');
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf', 'hr'), 'WORKFLOW_ALREADY_APPROVED');
reset role;
select test.ok((select count(*) = 0 from public.workflow_templates where name = 'Blog post'), 'one approval does not add it to the catalogue');

-- the person who holds both roles cannot approve the second side of a proposal they already approved
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((api.approve_workflow(:'wf2', 'hr') ->> 'live')::boolean = false, 'someone with both roles approves one side');
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf2', 'io'), 'WORKFLOW_SECOND_APPROVER_NEEDED');
reset role;

select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000005"}', false);
set role authenticated;
select (api.approve_workflow(:'wf', 'io') ->> 'templateId') as tpl \gset
reset role;
select test.ok((select status = 'approved' and template_id = :'tpl' and decided_at is not null from public.workflow_proposals where proposal_id = :'wf'),
               'both approvals: the proposal is approved');
select test.ok((select name = 'Blog post' and fields->0->>'label' = 'Audience' from public.workflow_templates where template_id = :'tpl'), 'it joins the catalogue');
select test.ok((select array_agg(label order by sort_order) = array['Research', 'Draft', 'Peer check'] and min(stage_id) = 's1'
                from public.workflow_stages where template_id = :'tpl'), 'its stages are in order');
select test.ok((select template_id = :'tpl' and set_by_member_id = 'PK-CWH' from public.department_workflows where department_id = 'cw'),
               'Content Writing now uses it for new tasks');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'wf' and event_type = 'workflow.live' and recipient_member_id = 'PK-CWH'),
               'the proposer is told it is live');
select test.ok((select count(*) = 4 from public.workflow_proposal_events where proposal_id = :'wf'), 'proposed, two approvals and live are recorded');

select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) = 3 from public.workflow_stages where template_id = :'tpl'), 'members can read the new workflow''s stages');
reset role;

select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf', 'hr'), 'WORKFLOW_NOT_PENDING');
reset role;

-- ====================================================== RETURN AND REVISE ==
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error(format('select api.return_workflow(%L, %L, %L)', :'wf2', 'io', 'No.'), 'WORKFLOW_REASON_REQUIRED');
select api.return_workflow(:'wf2', 'io', 'Add a brand check stage before Final.');
reset role;
select test.ok((select status = 'returned' and returned_by_side = 'io' and hr_approved_by is null from public.workflow_proposals where proposal_id = :'wf2'),
               'sent back: both approvals are cleared');
select test.ok((select count(*) = 1 from public.notifications where related_record_id = :'wf2' and event_type = 'workflow.returned' and recipient_member_id = 'PK-EC'),
               'the proposer is told why');

select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000003"}', false);
set role authenticated;
select api.revise_workflow(:'wf2', 'Board idea', 'The Council can propose for any department.', '', '[{"label":"Sketch"},{"label":"Brand check"},{"label":"Final"}]', null, true);
reset role;
select test.ok((select status = 'pending' and jsonb_array_length(stages) = 3 and use_when_approved from public.workflow_proposals where proposal_id = :'wf2'),
               'a head of the department edits it and sends it again');

select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf2', 'hr'), 'WORKFLOW_APPROVAL_NOT_AUTHORISED');
reset role;

-- approvers do not propose unless they also head the department
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.propose_workflow('cw', 'HR own idea', 'HR cannot propose unless they head the department.', '', '[{"label":"A1"},{"label":"B1"}]')$q$, 'WORKFLOW_NOT_AUTHORISED');
reset role;
-- the proposer never approves their own proposal, even holding the role
insert into public.role_assignments (member_id, role_code) values ('PK-EC', 'hr_admin');
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.expect_error(format('select api.approve_workflow(%L, %L)', :'wf2', 'hr'), 'WORKFLOW_OWN_PROPOSAL');
reset role;
delete from public.role_assignments where member_id = 'PK-EC' and role_code = 'hr_admin';

-- ================================================================ WITHDRAW ==
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error(format('select api.withdraw_workflow(%L, %L)', :'wf2', 'Not my proposal to withdraw.'), 'WORKFLOW_PROPOSAL_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000006"}', false);
set role authenticated;
select api.withdraw_workflow(:'wf2', 'Graphic Design will propose its own.');
select test.expect_error(format('select api.revise_workflow(%L, %L, %L, %L, %L::jsonb)', :'wf2', 'Board idea', 'Too late to change it now.', '', '[{"label":"A1"},{"label":"B1"}]'), 'WORKFLOW_NOT_OPEN');
reset role;
select test.ok((select status = 'withdrawn' from public.workflow_proposals where proposal_id = :'wf2'), 'withdrawn by the proposer');

-- ================================================================ INTERNALS ==
select set_config('request.jwt.claims', '{"sub":"94949494-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select * from app.role_holders('hr_admin')$q$, 'permission denied');
select test.expect_error($q$select app.clean_workflow_fields('[]')$q$, 'permission denied');
reset role;
