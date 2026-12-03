-- =============================================================================
-- Migration 2800: record references and history (rework Phase 3).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('multimedia', 'Multimedia'), ('operations', 'Operations');
insert into public.departments (division_id, department_id, name, status) values
  ('multimedia', 'cw', 'Content Writing', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active'), ('operations', 'vm', 'Volunteer Management', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('98989898-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'rec' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 5) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-A1', '98989898-0000-0000-0000-000000000001', 'Synthetic Writer',    'rec1@example.org', 'regular_member', 'active', 'tier_1', 'cw', now()),
  ('PK-H',  '98989898-0000-0000-0000-000000000002', 'Synthetic CW Head',   'rec2@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-X',  '98989898-0000-0000-0000-000000000003', 'Synthetic Designer',  'rec3@example.org', 'regular_member', 'active', 'tier_1', 'gd', now()),
  ('PK-O',  '98989898-0000-0000-0000-000000000004', 'Synthetic Volunteer', 'rec4@example.org', 'regular_member', 'active', 'tier_1', 'vm', now()),
  ('PK-CL', '98989898-0000-0000-0000-000000000005', 'Synthetic Campaigns', 'rec5@example.org', 'appointed_role', 'active', null,     'cw', now());
insert into public.member_departments (member_id, department_id) values
  ('PK-A1', 'cw'), ('PK-H', 'cw'), ('PK-X', 'gd'), ('PK-O', 'vm'), ('PK-CL', 'cw');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-A1', 'PK-H', 'PK-X', 'PK-O', 'PK-CL']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-H', 'department_manager', 'cw'), ('PK-CL', 'campaigns_leadership', null);

-- ============================================================= REFERENCES ==
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, assigned_by_member_id, assigned_at) values
  ('WA-REC-1', 'PK-A1', 'cw', 'Blog on library drives', 'Six hundred words on the December drive.', 'PK-H', now() - interval '3 days'),
  ('WA-REC-2', 'PK-A1', 'cw', 'Caption set for posters', 'Three captions for the poster series.',   'PK-H', now() - interval '2 days');
select test.ok((select array_agg(ref order by assigned_at) from public.work_assignments) = array['TSK-0001', 'TSK-0002'],
               'tasks are numbered TSK-0001, TSK-0002 in the order they were made');
select test.expect_error($q$update public.work_assignments set ref = 'TSK-0099' where assignment_id = 'WA-REC-1'$q$, 'can only be updated to DEFAULT');
select test.expect_error($q$update public.work_assignments set ref_no = 2 where assignment_id = 'WA-REC-1'$q$, 'work_assignments_ref_no_uq');
select setval('app.ref_task_seq', 10000, false);
insert into public.work_assignments (assignment_id, member_id, department_id, title, description, assigned_by_member_id) values
  ('WA-REC-BIG', 'PK-A1', 'cw', 'Ten thousandth task', 'Checks the reference keeps every digit.', 'PK-H');
select test.ok((select ref = 'TSK-10000' from public.work_assignments where assignment_id = 'WA-REC-BIG'), 'past 9999 the reference keeps every digit');

insert into public.audit_log (module, event_type, actor_member_id, target_member_id, target_id, department_id, reason, created_at) values
  ('work', 'work.assigned',          'PK-H',  'PK-A1', 'WA-REC-1', 'cw', null,                    now() - interval '3 days'),
  ('work', 'work.submitted',         'PK-A1', 'PK-A1', 'WA-REC-1', 'cw', null,                    now() - interval '2 days'),
  ('work', 'work.changes_requested', 'PK-H',  'PK-A1', 'WA-REC-1', 'cw', 'Add two sources, please.', now() - interval '1 day'),
  ('work', 'work.assigned',          'PK-H',  'PK-A1', 'WA-REC-2', 'cw', null,                    now() - interval '2 days'),
  ('hr',   'hr.member_tier_changed', 'PK-H',  'PK-A1', 'WA-REC-1', 'cw', 'not a work event',      now());

-- ================================================================ HISTORY ==
select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.record_history('TSK-0001') as h \gset
select test.ok((:'h'::jsonb ->> 'ref') = 'TSK-0001' and (:'h'::jsonb ->> 'kind') = 'task' and (:'h'::jsonb ->> 'title') = 'Blog on library drives',
               'the assignee reads their task history by reference');
select test.ok((:'h'::jsonb ->> 'mine')::boolean, 'the task is marked as theirs');
select test.ok(jsonb_array_length(:'h'::jsonb -> 'events') = 3, 'only this task''s work events are returned');
select test.ok((:'h'::jsonb -> 'events' -> 0 ->> 'event') = 'work.changes_requested'
               and (:'h'::jsonb -> 'events' -> 0 ->> 'actor') = 'Synthetic CW Head'
               and (:'h'::jsonb -> 'events' -> 0 ->> 'note') = 'Add two sources, please.', 'newest first, with who did it and the note');
select test.ok((:'h'::jsonb -> 'events' -> 2 ->> 'event') = 'work.assigned', 'the oldest event is last');
select test.ok((api.record_history(' tsk-1 ') ->> 'id') = 'WA-REC-1', 'a reference is found in any case and without the leading zeros');
select test.ok((api.record_history('WA-REC-2') ->> 'ref') = 'TSK-0002', 'an item can also be found by its id');
select test.expect_error($q$select api.record_history('TSK-0999')$q$, 'RECORD_NOT_FOUND');
select test.expect_error($q$select api.record_history('nonsense')$q$, 'RECORD_NOT_FOUND');
select test.expect_error($q$select api.record_history(null)$q$, 'RECORD_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error($q$select api.record_history('TSK-0001')$q$, 'RECORD_NOT_FOUND');
select test.expect_error($q$select api.record_history('WA-REC-1')$q$, 'RECORD_NOT_FOUND');
select test.ok((select count(*) = 0 from public.work_assignments), 'someone in another department still reads no tasks');
reset role;

select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok(jsonb_array_length(api.record_history('TSK-0001') -> 'events') = 3, 'the department head reads the task history');
select test.ok(not (api.record_history('TSK-0001') ->> 'mine')::boolean, 'the head is told the task is not theirs');
select test.ok((select count(*) = 0 from public.audit_log where module = 'hr'), 'the head still cannot read the audit log directly');
reset role;

set role anon;
select test.expect_error($q$select api.record_history('TSK-0001')$q$, 'permission denied');
reset role;

-- ========================================================= REQUESTS, ISSUES ==
select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.send_department_request('cw', 'gd', 'design', 'Carousel for Children''s Day', 'Five slides. Final copy and alt text are in the folder.',
                                   current_date + 7) ->> 'requestId') as req \gset
select test.ok((select ref = 'REQ-0001' from public.department_requests where request_id = :'req'), 'the first request is REQ-0001');
select test.ok((api.record_history('REQ-0001') -> 'events' -> 0 ->> 'event') = 'request.sent'
               and (api.record_history('REQ-0001') -> 'events' -> 0 ->> 'actor') = 'Synthetic Writer', 'request history comes from its event table');
reset role;

select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000002"}', false);
set role authenticated;
select (api.raise_issue('cw', 'operations', 'Printer for posters is broken', 'The office printer jams on every A3 sheet since Monday.') ->> 'issueId') as iss \gset
select test.ok((select ref = 'ISS-0001' from public.issues where issue_id = :'iss'), 'the first issue is ISS-0001');
select test.ok((api.record_history('ISS-0001') -> 'events' -> 0 ->> 'event') = 'issue.raised', 'issue history comes from its event table');
select test.ok((api.record_history(:'iss') ->> 'ref') = 'ISS-0001', 'an issue is also found by its id');
reset role;

select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((api.record_history('REQ-0001') ->> 'kind') = 'request', 'a member of the receiving department reads the request history');
select test.expect_error($q$select api.record_history('ISS-0001')$q$, 'RECORD_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.record_history('REQ-0001')$q$, 'RECORD_NOT_FOUND');
reset role;

-- ============================================================== CAMPAIGNS ==
select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000005"}', false);
set role authenticated;
select (api.create_campaign('Reading Month', 'A month of reading drives.', null, (current_date + 30)::text, array['cw']) ->> 'campaignId') as cmp \gset
select test.ok((select ref = 'CMP-0001' from public.campaigns where campaign_id = :'cmp'), 'the first campaign is CMP-0001');
select test.ok((api.record_history('cmp-0001') -> 'events' -> 0 ->> 'event') = 'campaign.created', 'campaign history comes from the audit log');
select test.ok((api.record_history(:'cmp') ->> 'ref') = 'CMP-0001', 'a campaign is also found by its id');
reset role;

select set_config('request.jwt.claims', '{"sub":"98989898-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.record_history('CMP-0001')$q$, 'RECORD_NOT_FOUND');
reset role;
