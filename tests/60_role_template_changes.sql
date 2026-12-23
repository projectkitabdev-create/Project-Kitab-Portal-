-- =============================================================================
-- Migration 1000: role (access) template changes with Council approval.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- ---------------------------------------------------------------- fixtures --
insert into public.divisions (division_id, name) values ('programmes', 'Programmes');
insert into public.departments (division_id, department_id, name) values ('programmes', 'dept_a', 'Department A');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('66666666-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'hr@example.org'), (2, 'ec1@example.org'), (3, 'ec2@example.org'), (4, 'mgr@example.org'), (5, 'm1@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-HR',  '66666666-0000-0000-0000-000000000001', 'Synthetic HR',        'hr@example.org',  'appointed_role', 'active', null,     'dept_a'),
  ('PK-EC1', '66666666-0000-0000-0000-000000000002', 'Synthetic Council 1', 'ec1@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-EC2', '66666666-0000-0000-0000-000000000003', 'Synthetic Council 2', 'ec2@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-MGR', '66666666-0000-0000-0000-000000000004', 'Synthetic Manager',   'mgr@example.org', 'appointed_role', 'active', null,     'dept_a'),
  ('PK-M1',  '66666666-0000-0000-0000-000000000005', 'Synthetic Member',    'm1@example.org',  'regular_member', 'active', 'tier_1', 'dept_a');
insert into public.member_departments (member_id, department_id) select m, 'dept_a' from unnest(array['PK-HR', 'PK-EC1', 'PK-EC2', 'PK-MGR', 'PK-M1']) m;
insert into public.role_assignments (member_id, role_code) select m, 'regular_member' from unnest(array['PK-HR', 'PK-EC1', 'PK-EC2', 'PK-MGR', 'PK-M1']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-HR', 'hr_admin', null), ('PK-EC1', 'executive_council', null), ('PK-EC2', 'executive_council', null), ('PK-MGR', 'department_manager', 'dept_a');

select test.ok((select count(*) from public.role_allowed_capabilities where role_code = 'managing_trustee') = 21
               and (select count(*) from public.role_allowed_capabilities where role_code = 'department_manager') = 4,
               'allow-lists match the old build (Managing Trustee 21, department roles 4)');

-- ================================================================ REQUEST ==
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000005"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_request_role_template_change('department_manager', array['work.read.department'], null, null, 'Member tries a change')$q$, 'ADMIN_GOV_NOT_AUTHORISED');
select test.expect_error($q$insert into public.role_capabilities (role_code, capability_code) values ('regular_member', 'admin.members.manage')$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.expect_error($q$select api.admin_request_role_template_change('executive_council', array['admin.members.read'], null, null, 'Trim the Council template')$q$, 'ADMIN_EXECUTIVE_TEMPLATE_LOCKED');
select test.expect_error($q$select api.admin_request_role_template_change('hr_admin', array['hr.members.read'], null, null, 'Change my own HR role')$q$, 'ADMIN_ACCESS_SELF_CHANGE_BLOCKED');
select test.expect_error($q$select api.admin_request_role_template_change('department_manager', array['work.read.department', 'hr.members.read'], null, null, 'Give managers HR access')$q$, 'ADMIN_CAPABILITY_NOT_ALLOWED_FOR_ROLE');
select test.expect_error($q$select api.admin_request_role_template_change('regular_member', array['work.read.self'], null, null, 'Strip member permissions')$q$, 'ADMIN_REGULAR_BASE_CAPABILITY_REQUIRED');
select test.expect_error($q$select api.admin_request_role_template_change('department_manager', array_fill('work.read.department'::text, array[41]), null, null, 'Too many entries in the list')$q$, 'ADMIN_CAPABILITY_LIST_INVALID');
select test.expect_error($q$select api.admin_request_role_template_change('department_manager', array['work.read.department'], null, null, 'short')$q$, 'ADMIN_REASON_REQUIRED');
select test.expect_error($q$select api.admin_request_role_template_change('no_such_role', array['work.read.department'], null, null, 'Unknown role template')$q$, 'ADMIN_TEMPLATE_NOT_FOUND');
select test.ok((api.admin_request_role_template_change('department_manager',
                array['work.read.department', 'work.review.department', 'volunteer.hours.review.department'],
                'Department Manager (review only)', 'Managers review work; directors assign it.', 'Separate assigning from reviewing') ->> 'status') = 'pending_approval',
               'HR requests a change to the Department Manager template');
select test.expect_error($q$select api.admin_request_role_template_change('department_manager', array['work.read.department'], null, null, 'A second change at once')$q$, 'ADMIN_ACCESS_REQUEST_ALREADY_PENDING');
reset role;
select test.ok((select count(*) from public.notifications where event_type = 'access.template_change_pending') = 2, 'both Council members are told');
select test.ok((select count(*) from public.role_capabilities where role_code = 'department_manager') = 4, 'nothing changes before approval');

-- ================================================================= REVIEW ==
select request_id as dm_request from public.role_template_change_requests where role_code = 'department_manager' \gset
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error(format($q$select api.council_review_role_template_change(%L, 'approve', 'A manager approves')$q$, :'dm_request'), 'ADMIN_GOV_EXECUTIVE_APPROVAL_REQUIRED');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.council_review_role_template_change(%L, 'approve', 'short')$q$, :'dm_request'), 'ADMIN_ACCESS_REVIEW_NOTE_REQUIRED');
select test.expect_error(format($q$select api.council_review_role_template_change(%L, 'maybe', 'Not sure about this one')$q$, :'dm_request'), 'ADMIN_ACCESS_DECISION_INVALID');
select test.ok((api.council_review_role_template_change(:'dm_request', 'approve', 'Agreed: reviewing and assigning are separate') ->> 'status') = 'approved',
               'a Council member approves');
select test.expect_error(format($q$select api.council_review_role_template_change(%L, 'approve', 'Approving it a second time')$q$, :'dm_request'), 'ADMIN_ACCESS_REQUEST_NOT_PENDING');
reset role;
select test.ok((select array_agg(capability_code order by capability_code) from public.role_capabilities where role_code = 'department_manager')
               = array['volunteer.hours.review.department', 'work.read.department', 'work.review.department'], 'the template now holds the approved list');
select test.ok((select template_version = 2 and name = 'Department Manager (review only)' and updated_by_member_id = 'PK-EC1'
                  from public.role_definitions where role_code = 'department_manager'), 'version, name and approver recorded');
select test.ok(not app.member_has_capability('PK-MGR', 'work.assign.department') and app.member_has_capability('PK-MGR', 'work.review.department'),
               'D1: every holder''s access changes with the template');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-MGR' and event_type = 'access.appointed_change_approve')
               and exists (select 1 from public.notifications where recipient_member_id = 'PK-HR' and event_type = 'access.template_change_approved'),
               'the role holder and the requester are told');

-- A Council member may request, but never approve their own request.
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.admin_request_role_template_change('campaigns_leadership', array['campaigns.read.all'], null, null, 'Read-only campaigns leadership') ->> 'ok')::boolean,
               'a Council member requests a change');
select test.expect_error(format($q$select api.council_review_role_template_change(%L, 'approve', 'Approving my own request')$q$,
                         (select request_id from public.role_template_change_requests where role_code = 'campaigns_leadership')), 'ADMIN_ACCESS_REQUEST_SELF_REVIEW_BLOCKED');
reset role;

-- If the template changed after the request was made, approval is refused (refresh and resubmit).
update public.role_definitions set template_version = template_version + 1 where role_code = 'campaigns_leadership';
select request_id as cl_request from public.role_template_change_requests where role_code = 'campaigns_leadership' \gset
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.council_review_role_template_change(%L, 'approve', 'Approving a stale request')$q$, :'cl_request'), 'ADMIN_ACCESS_ROLE_CHANGED_REFRESH_REQUIRED');
select test.ok((api.council_review_role_template_change(:'cl_request', 'reject', 'Stale: please resubmit against v2') ->> 'status') = 'rejected', 'a stale request can be rejected');
reset role;
select test.ok((select count(*) from public.role_capabilities where role_code = 'campaigns_leadership') = 9, 'a rejected request changes nothing (the Integrated Operations set and work.review.all from 27200, plus campaigns.read.all, campaigns.manage, work.read.all from migration 4700, work.assign.all from migration 6110)');
select test.ok((select count(*) from public.audit_log where event_type like 'admin.role_template_change_%') = 4, 'two requests and two decisions are audited (blocked attempts leave nothing)');

\echo ALL TESTS PASSED
