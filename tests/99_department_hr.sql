-- =============================================================================
-- Migration 6600: Department HR (HR for named departments) beside the organisation-wide HR Lead.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- The role and its one capability.
select test.ok((select member_type = 'appointed_role' and scope_kind = 'department' and is_protected and not is_council_role
                  from public.role_definitions where role_code = 'department_hr'), 'department hr: an appointed, department-scoped role');
select test.ok((select array_agg(capability_code) from public.role_capabilities where role_code = 'department_hr') = array['hr.department.members'],
               'department hr: holds only hr.department.members, none of the organisation-wide hr.* codes');
select test.ok((select name from public.role_definitions where role_code = 'hr_admin') = 'HR Lead (organisation-wide)',
               'department hr: the organisation-wide role is named HR Lead');
select test.ok(exists (select 1 from public.role_groups where group_code = 'issue_handler' and role_code = 'department_hr'),
               'department hr: sees the Issues page');

insert into public.divisions (division_id, name) values ('dh_division', 'Synthetic Division');
insert into public.departments (division_id, department_id, name, status) values
  ('dh_division', 'dh_a', 'Synthetic A', 'active'), ('dh_division', 'dh_b', 'Synthetic B', 'active'),
  ('dh_division', 'dh_hr', 'Synthetic HR', 'active'), ('dh_division', 'dh_old', 'Synthetic Old', 'inactive');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('66006600-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'dh' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 8) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, linked_at) values
  ('PK-DH-LEAD', '66006600-0000-0000-0000-000000000001', 'Synthetic HR Lead',    'dh1@example.org', 'appointed_role', 'active', null,     'dh_hr', now()),
  ('PK-DH-HR',   '66006600-0000-0000-0000-000000000002', 'Synthetic Dept HR',    'dh2@example.org', 'appointed_role', 'active', null,     'dh_hr', now()),
  ('PK-DH-A1',   '66006600-0000-0000-0000-000000000003', 'Synthetic A Member',   'dh3@example.org', 'regular_member', 'active', 'tier_1', 'dh_a',  now()),
  ('PK-DH-B1',   '66006600-0000-0000-0000-000000000004', 'Synthetic B Member',   'dh4@example.org', 'regular_member', 'active', 'tier_1', 'dh_b',  now()),
  ('PK-DH-AB',   '66006600-0000-0000-0000-000000000005', 'Synthetic Both',       'dh5@example.org', 'regular_member', 'active', 'tier_2', 'dh_b',  now()),
  ('PK-DH-MGR',  '66006600-0000-0000-0000-000000000006', 'Synthetic B Manager',  'dh6@example.org', 'appointed_role', 'active', null,     'dh_b',  now()),
  ('PK-DH-X',    '66006600-0000-0000-0000-000000000007', 'Synthetic Newcomer',   'dh7@example.org', 'regular_member', 'active', 'tier_1', 'dh_hr', now());
insert into public.member_departments (member_id, department_id) values
  ('PK-DH-LEAD', 'dh_hr'), ('PK-DH-HR', 'dh_hr'), ('PK-DH-HR', 'dh_a'), ('PK-DH-A1', 'dh_a'), ('PK-DH-B1', 'dh_b'),
  ('PK-DH-AB', 'dh_b'), ('PK-DH-AB', 'dh_a'), ('PK-DH-MGR', 'dh_b'), ('PK-DH-X', 'dh_hr');
insert into public.role_assignments (member_id, role_code, department_id)
select m, 'regular_member', null from unnest(array['PK-DH-LEAD', 'PK-DH-HR', 'PK-DH-A1', 'PK-DH-B1', 'PK-DH-AB', 'PK-DH-MGR', 'PK-DH-X']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-DH-LEAD', 'hr_admin', null), ('PK-DH-HR', 'department_hr', 'dh_a'), ('PK-DH-MGR', 'department_manager', 'dh_b');

-- ============================================================ WHAT THEY READ ==
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select array_agg(member_id order by member_id) from public.members)
               = array['PK-DH-A1', 'PK-DH-AB', 'PK-DH-HR'], 'department hr: reads its own record and its department''s members only');
select test.ok((select count(*) from public.member_departments where member_id = 'PK-DH-AB') = 2,
               'department hr: reads every department of a member it covers (a second department counts)');
select test.ok(not exists (select 1 from public.role_assignments where member_id = 'PK-DH-B1'),
               'department hr: no roles of members outside its departments');
select test.ok(not app.has_capability('hr.members.read') and not app.department_hr_covers('PK-DH-HR'),
               'department hr: no organisation-wide HR, and never covers itself');
reset role;
select test.ok(not app.member_has_capability('PK-DH-HR', 'hr.members.read'), 'department hr: not a conduct reader for everyone');
set role authenticated;
select test.ok(not exists (select 1 from public.member_invitations), 'department hr: no invitations');
reset role;

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((select array_agg(member_id) from public.members) = array['PK-DH-MGR'], 'department manager: member records unchanged (own only)');
reset role;

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select count(*) from public.members) = 7, 'hr lead: reads every member, as before');
reset role;

-- ==================================================================== LEAVE ==
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000003"}', false);
set role authenticated;
select (api.request_leave('exams', current_date + 5, current_date + 6, 'Synthetic exam leave.') ->> 'leaveId') as leave_a \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000004"}', false);
set role authenticated;
select (api.request_leave('exams', current_date + 5, current_date + 6, 'Synthetic exam leave.') ->> 'leaveId') as leave_b \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000002"}', false);
set role authenticated;
select (api.request_leave('personal', current_date + 8, current_date + 9, 'Synthetic own leave.') ->> 'leaveId') as leave_hr \gset
reset role;

select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-DH-HR' and related_record_id = :'leave_a'),
               'leave: the member''s Department HR is told');
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-DH-HR' and related_record_id = :'leave_b'),
               'leave: Department HR of another department is not told');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-DH-LEAD' and related_record_id = :'leave_b'),
               'leave: the HR Lead is still told about every leave');

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select array_agg(leave_id order by member_id) from api.leaves()) = array[:'leave_a', :'leave_hr'],
               'leave: Department HR lists its department''s leave and its own');
select test.ok((select can_decide from api.leaves() where leave_id = :'leave_a') and not (select can_decide from api.leaves() where leave_id = :'leave_hr'),
               'leave: Department HR may decide its department''s leave, not its own');
select test.ok((select count(*) from public.leaves) = 2, 'leave: RLS gives the same two rows');
select test.ok((select (x ->> 'count')::int from jsonb_array_elements(api.my_needs()) x where x ->> 'key' = 'leave') = 1,
               'leave: Needs you counts only its department''s pending leave');
select test.expect_error(format($q$select api.decide_leave(%L, 'approved')$q$, :'leave_b'), 'LEAVE_DECIDE_NOT_AUTHORISED');
select test.expect_error(format($q$select api.decide_leave(%L, 'approved')$q$, :'leave_hr'), 'LEAVE_DECIDE_NOT_AUTHORISED');
select test.ok((api.decide_leave(:'leave_a', 'approved') ->> 'status') = 'approved', 'leave: Department HR approves its department''s leave');
select test.ok((api.record_history((select ref from public.leaves where leave_id = :'leave_a')) ->> 'kind') = 'leave',
               'leave: Department HR opens the leave record');
reset role;

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((select count(*) from api.leaves()) = 3 and not exists (select 1 from api.leaves() where can_decide),
               'leave: a manager still sees everyone''s leave (decision R6) and decides none');
reset role;

-- =============================================================== ONBOARDING ==
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_review_onboarding('PK-DH-A1', 'approve', null)$q$, 'HR_ONBOARDING_NOT_READY');
select test.expect_error($q$select api.hr_review_onboarding('PK-DH-B1', 'approve', null)$q$, 'HR_NOT_AUTHORISED');
reset role;

-- ================================================================== CONDUCT ==
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, status, briefed_at, created_by_member_id)
values ('DRV-DH', 'dh_b', 'Synthetic drive', 'Synthetic site', now() - interval '1 day', now() - interval '22 hours', 'PK-DH-MGR', 'open',
        now() - interval '2 days', 'PK-DH-MGR');
insert into public.drive_conduct_notes (note_id, drive_id, member_id, category, severity, what_happened, status, recorded_by_member_id) values
  ('CDN-DH-A', 'DRV-DH', 'PK-DH-A1', 'ignoring_poc', 'serious', 'Synthetic: left the group twice.', 'awaiting_hr', 'PK-DH-MGR'),
  ('CDN-DH-B', 'DRV-DH', 'PK-DH-B1', 'ignoring_poc', 'serious', 'Synthetic: left the group twice.', 'awaiting_hr', 'PK-DH-MGR');
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((select array_agg(note_id) from public.drive_conduct_notes) = array['CDN-DH-A'], 'conduct: Department HR reads its department''s notes only');
select test.ok((select bool_and((x ->> 'canDecide')::boolean) and count(*) = 1 from jsonb_array_elements(api.conduct_notes()) x),
               'conduct: the list shows one note it may decide');
select test.ok((select (x ->> 'count')::int from jsonb_array_elements(api.my_needs()) x where x ->> 'key' = 'conduct') = 1,
               'conduct: Needs you counts its department''s notes only');
select test.expect_error($q$select api.decide_conduct_note('CDN-DH-B', 'upheld_no_action', 'Synthetic decision.')$q$, 'CONDUCT_NOT_AUTHORISED');
select test.ok((api.decide_conduct_note('CDN-DH-A', 'upheld_no_action', 'Synthetic decision.') ->> 'ok')::boolean,
               'conduct: Department HR decides its department''s note');
reset role;

-- =========================================================== FLAGS, ISSUES ==
insert into public.issues (issue_id, department_id, category, title, details, level, raised_by_member_id) values
  ('ISS-DH-A', 'dh_a', 'people', 'Synthetic people issue', 'Synthetic details for a test.', 'department', 'PK-DH-A1'),
  ('ISS-DH-B', 'dh_b', 'people', 'Synthetic people issue', 'Synthetic details for a test.', 'department', 'PK-DH-B1'),
  ('ISS-DH-O', 'dh_a', 'money',  'Synthetic money issue',  'Synthetic details for a test.', 'department', 'PK-DH-A1');
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok(app.can_see_issue('ISS-DH-A') and not app.can_see_issue('ISS-DH-B') and not app.can_see_issue('ISS-DH-O'),
               'issues: Department HR sees people issues of its departments only');
select test.ok((select count(*) from api.member_activity_flags('dh_a')) >= 0, 'flags: Department HR opens its department''s activity flags');
select test.expect_error($q$select * from api.member_activity_flags('dh_b')$q$, 'ACTIVITY_FLAGS_NOT_AUTHORISED');
select test.expect_error($q$select * from api.member_activity_flags()$q$, 'ACTIVITY_FLAGS_NOT_AUTHORISED');
reset role;

-- ================================================== APPOINTING DEPARTMENT HR ==
select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_set_department_hr('PK-DH-X', array['dh_b'], 'Synthetic appointment reason.')$q$, 'HR_DEPARTMENT_HR_NOT_AUTHORISED');
select test.expect_error($q$select api.hr_coverage()$q$, 'HR_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.hr_set_department_hr('PK-DH-LEAD', array['dh_b'], 'Synthetic appointment reason.')$q$, 'HR_SELF_APPOINTMENT_BLOCKED');
select test.expect_error($q$select api.hr_set_department_hr('PK-DH-X', array['dh_b'], 'short')$q$, 'HR_REASON_REQUIRED');
select test.expect_error($q$select api.hr_set_department_hr('PK-DH-X', array['dh_old'], 'Synthetic appointment reason.')$q$, 'HR_DEPARTMENT_UNAVAILABLE');
select test.expect_error($q$select api.hr_set_department_hr('PK-DH-HR', array['dh_a'], 'Synthetic appointment reason.')$q$, 'HR_DEPARTMENT_HR_UNCHANGED');
select test.ok((select gap from (select (x -> 'hr') = '[]'::jsonb as gap from jsonb_array_elements(api.hr_coverage()) x
                                  where x ->> 'departmentId' = 'dh_b') g), 'coverage: a department with no Department HR shows a gap');
select test.ok((api.hr_set_department_hr('PK-DH-X', array['dh_b', 'dh_a'], 'Synthetic appointment reason.') -> 'added') = '["dh_a", "dh_b"]'::jsonb,
               'appoint: the HR Lead makes a member Department HR for two departments');
reset role;
select test.ok((select member_type = 'appointed_role' and tier is null from public.members where member_id = 'PK-DH-X'),
               'appoint: the member becomes an appointed member');
select test.ok(exists (select 1 from public.audit_log where event_type = 'hr.department_hr_changed' and target_member_id = 'PK-DH-X'),
               'appoint: audited');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-DH-X' and event_type = 'hr.department_hr_changed'),
               'appoint: the member is told');

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((select count(*) from public.members) = 6, 'appoint: the new Department HR reads both departments'' members and its own record');
reset role;

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((select jsonb_array_length(x -> 'hr') from jsonb_array_elements(api.hr_coverage()) x where x ->> 'departmentId' = 'dh_a') = 2,
               'coverage: a department may have more than one Department HR');
select test.ok((api.hr_set_department_hr('PK-DH-X', array['dh_a'], 'Synthetic narrowing reason.') -> 'removed') = '["dh_b"]'::jsonb,
               'appoint: leaving a department out ends it');
select test.expect_error($q$select api.hr_set_department_hr('PK-DH-X', '{}', 'Synthetic ending reason.')$q$, 'HR_RETURN_TIER_REQUIRED');
select test.ok((api.hr_set_department_hr('PK-DH-X', '{}', 'Synthetic ending reason.', 'tier_2') ->> 'ok')::boolean, 'appoint: an empty list ends Department HR');
reset role;
select test.ok((select member_type = 'regular_member' and tier = 'tier_2' from public.members where member_id = 'PK-DH-X'),
               'appoint: with no appointed role left the member returns to the tier given');

select set_config('request.jwt.claims', '{"sub":"66006600-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.ok((select count(*) from public.members) = 1 and not app.department_hr_covers('PK-DH-A1'),
               'appoint: an ended Department HR reads only its own record again');
reset role;
