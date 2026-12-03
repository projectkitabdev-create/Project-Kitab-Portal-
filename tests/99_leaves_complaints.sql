-- =============================================================================
-- Migration 2900: leaves and complaints (rework Phase 7, decision R6).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values ('multimedia', 'cw', 'Content Writing', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('95959595-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'lc' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-M1',  '95959595-0000-0000-0000-000000000001', 'Synthetic Writer',    'lc1@example.org', 'regular_member', 'active', 'tier_1', 'cw', now()),
  ('PK-M2',  '95959595-0000-0000-0000-000000000002', 'Synthetic Editor',    'lc2@example.org', 'regular_member', 'active', 'tier_1', 'cw', now()),
  ('PK-MG',  '95959595-0000-0000-0000-000000000003', 'Synthetic Manager',   'lc3@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-HR1', '95959595-0000-0000-0000-000000000004', 'Synthetic HR One',    'lc4@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-HR2', '95959595-0000-0000-0000-000000000005', 'Synthetic HR Two',    'lc5@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-IO',  '95959595-0000-0000-0000-000000000006', 'Synthetic Operator',  'lc6@example.org', 'appointed_role', 'active', null,     'cw', now()),
  ('PK-EC',  '95959595-0000-0000-0000-000000000007', 'Synthetic Councillor','lc7@example.org', 'appointed_role', 'active', null,     'cw', now());
insert into public.member_departments (member_id, department_id)
select m, 'cw' from unnest(array['PK-M1', 'PK-M2', 'PK-MG', 'PK-HR1', 'PK-HR2', 'PK-IO', 'PK-EC']) m;
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-M1', 'PK-M2', 'PK-MG', 'PK-HR1', 'PK-HR2', 'PK-IO', 'PK-EC']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MG', 'department_manager', 'cw'), ('PK-HR1', 'hr_admin', null), ('PK-HR2', 'hr_admin', null),
  ('PK-IO', 'integrated_operations', null), ('PK-EC', 'executive_council', null);

-- ================================================================= LEAVES ==
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.request_leave('exams', current_date + 5, current_date + 7, 'Board exams this week.') as r1 \gset
select test.ok((:'r1'::jsonb ->> 'ref') = 'LVE-0001', 'any member asks for leave and gets LVE-0001');
select api.request_leave('personal', current_date + 20, current_date + 21, 'Family wedding out of town.') as r2 \gset
select test.expect_error($q$select api.request_leave('exams', current_date + 6, current_date + 9, 'Overlapping exam leave.')$q$, 'LEAVE_OVERLAPS');
select test.expect_error($q$select api.request_leave('holiday', current_date + 40, current_date + 41, 'Not a real kind of leave.')$q$, 'LEAVE_KIND_INVALID');
select test.expect_error($q$select api.request_leave('other', current_date + 40, current_date + 39, 'Ends before it starts.')$q$, 'LEAVE_DATES_INVALID');
select test.expect_error($q$select api.request_leave('other', current_date + 40, current_date + 140, 'Far too long a leave.')$q$, 'LEAVE_TOO_LONG');
select test.expect_error($q$select api.request_leave('other', current_date - 30, current_date - 29, 'Too far in the past.')$q$, 'LEAVE_TOO_FAR_BACK');
select test.expect_error($q$select api.request_leave('other', current_date + 50, current_date + 51, 'short')$q$, 'LEAVE_REASON_REQUIRED');
select test.expect_error($q$select api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0001'), 'approved')$q$, 'LEAVE_DECIDE_NOT_AUTHORISED');
select test.expect_error($q$insert into public.leaves (member_id, kind, starts_on, ends_on, reason) values ('PK-M1', 'other', current_date, current_date, 'Direct insert attempt')$q$, 'permission denied');
select test.ok((select count(*) from api.leaves()) = 2, 'the member sees their own two leaves');
reset role;

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from public.leaves) = 0, 'another regular member cannot see the leave');
select test.ok((select count(*) from api.leaves()) = 0, 'nor through the read function');
select test.expect_error($q$select api.record_history('LVE-0001')$q$, 'RECORD_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from public.leaves) = 2, 'a department manager sees every member''s leave');
select test.ok((select member_name from api.leaves() where ref = 'LVE-0001') = 'Synthetic Writer', 'with the member''s name');
select test.ok((select not bool_or(can_decide) from api.leaves()), 'a manager only views; they cannot decide');
select test.expect_error($q$select api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0001'), 'approved')$q$, 'LEAVE_DECIDE_NOT_AUTHORISED');
select test.ok((api.record_history('LVE-0001') ->> 'kind') = 'leave', 'a manager reads a leave''s history');
reset role;

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((select count(*) from public.leaves) = 2, 'Integrated Operations sees every leave');
reset role;

select test.ok((select count(*) from public.notifications where module = 'leaves' and event_type = 'leave.requested' and recipient_member_id in ('PK-HR1', 'PK-HR2')) = 4,
               'each HR member is told about each leave request');

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select bool_and(can_decide) from api.leaves()), 'HR can decide pending leaves');
select test.expect_error($q$select api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0001'), 'declined')$q$, 'LEAVE_DECLINE_REASON_REQUIRED');
select test.expect_error($q$select api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0001'), 'maybe')$q$, 'LEAVE_DECISION_INVALID');
select test.ok((api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0001'), 'approved', null) ->> 'status') = 'approved', 'HR approves a leave');
select test.expect_error($q$select api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0001'), 'declined', 'Changing my mind now.')$q$, 'LEAVE_NOT_PENDING');
select test.ok((api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0002'), 'declined', 'We need you for the drive.') ->> 'status') = 'declined', 'HR declines with a reason');
select api.request_leave('medical', current_date + 3, current_date + 4, 'Minor surgery, recovering.') as own \gset
select test.expect_error(format($q$select api.decide_leave(%L, 'approved')$q$, :'own'::jsonb ->> 'leaveId'), 'LEAVE_OWN_DECISION');
reset role;

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((api.decide_leave((select leave_id from public.leaves where ref = 'LVE-0003'), 'approved') ->> 'ok')::boolean, 'another HR member decides an HR member''s leave');
reset role;

select test.ok((select count(*) from public.notifications where recipient_member_id = 'PK-M1' and event_type in ('leave.approved', 'leave.declined')) = 2,
               'the member is told each decision');

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select decision_note from api.leaves() where ref = 'LVE-0002') = 'We need you for the drive.', 'the member sees why it was declined');
select test.expect_error($q$select api.withdraw_leave((select leave_id from public.leaves where ref = 'LVE-0002'))$q$, 'LEAVE_NOT_WITHDRAWABLE');
select test.ok((api.withdraw_leave((select leave_id from public.leaves where ref = 'LVE-0001')) ->> 'ok')::boolean, 'the member withdraws an approved leave that has not started');
select api.record_history('LVE-0001') as h \gset
select test.ok((:'h'::jsonb ->> 'status') = 'withdrawn' and (:'h'::jsonb ->> 'mine')::boolean
               and (select array_agg(e ->> 'event') from jsonb_array_elements(:'h'::jsonb -> 'events') e) = array['leave.withdrawn', 'leave.approved', 'leave.requested'],
               'the leave history shows request, approval and withdrawal, newest first');
reset role;
select test.ok((select count(*) from public.notifications where recipient_member_id = 'PK-HR1' and event_type = 'leave.withdrawn') = 1,
               'the HR member who approved it is told it was withdrawn');

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.withdraw_leave((select leave_id from public.leaves limit 1))$q$, 'LEAVE_NOT_FOUND');
reset role;
set role anon;
select test.expect_error($q$select api.leaves()$q$, 'permission denied');
reset role;

-- ============================================================= COMPLAINTS ==
-- 1. An ordinary complaint, about a regular member.
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) from api.complaint_people()) = 6, 'any member can pick who a complaint is about (everyone but themselves)');
select api.file_complaint('conduct', 'Rude remarks in review', 'The editor mocked my draft in the group chat twice this week.', 'PK-M2') as c1 \gset
select test.ok((:'c1'::jsonb ->> 'ref') = 'CPL-0001', 'any member files a complaint and gets CPL-0001');
select test.expect_error($q$select api.file_complaint('conduct', 'About myself', 'This complaint names the person filing it.', 'PK-M1')$q$, 'COMPLAINT_AGAINST_SELF');
select test.expect_error($q$select api.file_complaint('gossip', 'Bad category', 'This complaint uses a category that does not exist.')$q$, 'COMPLAINT_CATEGORY_INVALID');
select test.expect_error($q$select api.file_complaint('other', 'Too short', 'short')$q$, 'COMPLAINT_DETAILS_REQUIRED');
select test.expect_error($q$select api.start_complaint_review((select complaint_id from public.complaints limit 1))$q$, 'COMPLAINT_NOT_FOUND');
reset role;

select test.ok((select array_agg(recipient_member_id order by recipient_member_id) from public.notifications where event_type = 'complaint.filed') = array['PK-HR1', 'PK-HR2'],
               'only HR is told about an ordinary complaint');
select test.ok((select bool_and(body not like '%mocked%') from public.notifications where event_type = 'complaint.filed'), 'the notice does not carry the details');
select test.ok((select count(*) from public.audit_log where module = 'complaints') = 0, 'complaints stay out of the audit log the Council reads');

-- Who can see it
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints) = 0, 'Integrated Operations cannot see a complaint');
select test.ok(jsonb_array_length(api.complaints() -> 'handled') = 0, 'nor through the read function');
reset role;
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints) = 0, 'the Executive Council cannot see an ordinary complaint');
select test.expect_error($q$select api.add_complaint_note((select complaint_id from public.complaints limit 1), 'Trying to read it.')$q$, 'COMPLAINT_NOT_FOUND');
reset role;
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints) = 0, 'a department manager cannot see a complaint');
reset role;
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints) = 0, 'the person named cannot see the complaint');
select test.ok(jsonb_array_length(api.complaints() -> 'filed') = 0 and jsonb_array_length(api.complaints() -> 'handled') = 0, 'nor through the read function');
reset role;

-- HR handles it
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000004"}', false);
set role authenticated;
select api.complaints() as hc \gset
select test.ok(jsonb_array_length(:'hc'::jsonb -> 'handled') = 1 and (:'hc'::jsonb -> 'handled' -> 0 ->> 'against') = 'Synthetic Editor'
               and (:'hc'::jsonb -> 'handled' -> 0 ->> 'filedBy') = 'Synthetic Writer', 'HR sees the complaint with who filed it and who it is about');
select test.ok((api.start_complaint_review((select complaint_id from public.complaints where ref = 'CPL-0001')) ->> 'status') = 'in_review', 'HR starts a review');
select test.expect_error($q$select api.start_complaint_review((select complaint_id from public.complaints where ref = 'CPL-0001'))$q$, 'COMPLAINT_NOT_OPEN');
select test.ok((api.add_complaint_note((select complaint_id from public.complaints where ref = 'CPL-0001'), 'Spoke to both; screenshots saved.') ->> 'ok')::boolean, 'HR adds an internal note');
select test.expect_error($q$select api.close_complaint((select complaint_id from public.complaints where ref = 'CPL-0001'), 'Done.')$q$, 'COMPLAINT_OUTCOME_REQUIRED');
select test.ok((api.close_complaint((select complaint_id from public.complaints where ref = 'CPL-0001'), 'The editor was spoken to and has apologised.') ->> 'status') = 'closed', 'HR closes it with an outcome');
select test.expect_error($q$select api.add_complaint_note((select complaint_id from public.complaints where ref = 'CPL-0001'), 'Late note.')$q$, 'COMPLAINT_CLOSED');
select test.ok((select count(*) from public.complaint_events where complaint_id = (select complaint_id from public.complaints where ref = 'CPL-0001')) = 4, 'HR reads the full internal record');
select test.expect_error($q$update public.complaints set status = 'open'$q$, 'permission denied');
reset role;

-- The person who filed it sees status and outcome, never the notes
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000001"}', false);
set role authenticated;
select api.complaints() as fc \gset
select test.ok((:'fc'::jsonb -> 'filed' -> 0 ->> 'status') = 'closed' and (:'fc'::jsonb -> 'filed' -> 0 ->> 'outcome') = 'The editor was spoken to and has apologised.',
               'the person who filed it sees the status and the outcome');
select test.ok(not (:'fc'::jsonb -> 'filed' -> 0 ? 'events') and jsonb_array_length(:'fc'::jsonb -> 'handled') = 0, 'but not the internal record');
select test.ok((select count(*) from public.complaint_events) = 0, 'and cannot read the notes directly');
select test.expect_error($q$select api.record_history('CPL-0001')$q$, 'RECORD_NOT_FOUND');
reset role;
select test.ok((select array_agg(event_type order by created_at) from public.notifications where recipient_member_id = 'PK-M1' and module = 'complaints')
               = array['complaint.review_started', 'complaint.closed'], 'the filer is told when review starts and of the outcome');
select test.ok((select count(*) from public.notifications where recipient_member_id = 'PK-M2' and module = 'complaints') = 0, 'the person named is never told');

-- 2. A complaint about an HR member: the Council and the other HR member handle it.
select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.file_complaint('misuse', 'HR shared my details', 'My phone number was posted in a public group by HR without asking.', 'PK-HR1') as c2 \gset
reset role;
select test.ok((select array_agg(recipient_member_id order by recipient_member_id) from public.notifications where event_type = 'complaint.filed' and related_record_id = :'c2'::jsonb ->> 'complaintId')
               = array['PK-EC', 'PK-HR2'], 'a complaint about HR goes to the Council and the other HR member only');

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints where ref = 'CPL-0002') = 0, 'the HR member named cannot see it');
select test.ok((select count(*) from jsonb_array_elements(api.complaints() -> 'handled') e where e ->> 'ref' = 'CPL-0002') = 0, 'nor through the read function');
select test.expect_error(format($q$select api.close_complaint(%L, 'Closing my own complaint.')$q$, :'c2'::jsonb ->> 'complaintId'), 'COMPLAINT_NOT_FOUND');
reset role;

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints where ref = 'CPL-0002') = 1, 'the other HR member sees it');
reset role;

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints) = 1 and (select ref from public.complaints) = 'CPL-0002', 'the Council sees the complaint about HR, and only that one');
select api.complaints() as ec \gset
select test.ok((:'ec'::jsonb -> 'handled' -> 0 ->> 'againstHr')::boolean, 'it is marked as a complaint about HR');
select test.ok((api.start_complaint_review(:'c2'::jsonb ->> 'complaintId') ->> 'ok')::boolean, 'the Council can handle it');
reset role;

select set_config('request.jwt.claims', '{"sub":"95959595-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((select count(*) from public.complaints) = 0, 'Integrated Operations still sees no complaints');
reset role;
set role anon;
select test.expect_error($q$select api.complaints()$q$, 'permission denied');
select test.expect_error($q$select * from public.complaints$q$, 'permission denied');
reset role;
