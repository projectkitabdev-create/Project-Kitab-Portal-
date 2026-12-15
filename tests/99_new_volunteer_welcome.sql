-- =============================================================================
-- Migration 4900: the 3-day welcome for new volunteers. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- The timer started 30 days ago, so volunteers added in the last few days count.
update public.volunteer_welcome_config set started_at = now() - interval '30 days';

insert into public.divisions (division_id, name) values ('programmes', 'Programmes'), ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'volunteer_management', 'Volunteer Management', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('49494949-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'vm@example.org'), (3, 'hr@example.org'), (4, 'out@example.org'),
             (5, 'n2@example.org'), (6, 'n3@example.org'), (7, 'n4@example.org'), (8, 'old@example.org'), (9, 'appt@example.org')) v(n, e);

-- The team first (added long ago, so not "new" themselves).
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, created_at) values
  ('PK-WL-MGR', '49494949-0000-0000-0000-000000000001', 'Synthetic VM Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'volunteer_management', now() - interval '90 days'),
  ('PK-WL-VM',  '49494949-0000-0000-0000-000000000002', 'Synthetic VM Member',  'vm@example.org',  'regular_member', 'active', 'tier_2', 'volunteer_management', now() - interval '90 days'),
  ('PK-WL-HR',  '49494949-0000-0000-0000-000000000003', 'Synthetic HR',         'hr@example.org',  'appointed_role', 'active', null,     'gd',                   now() - interval '90 days'),
  ('PK-WL-OUT', '49494949-0000-0000-0000-000000000004', 'Synthetic Outsider',   'out@example.org', 'regular_member', 'active', 'tier_1', 'gd',                   now() - interval '90 days');
insert into public.member_departments (member_id, department_id) values
  ('PK-WL-MGR', 'volunteer_management'), ('PK-WL-VM', 'volunteer_management'), ('PK-WL-HR', 'gd'), ('PK-WL-OUT', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-WL-MGR', 'PK-WL-VM', 'PK-WL-HR', 'PK-WL-OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-WL-MGR', 'department_manager', 'volunteer_management');
insert into public.role_assignments (member_id, role_code) values ('PK-WL-HR', 'hr_admin');

-- New people: N1 invited a day ago (not signed in), N2 added 4 days ago, N3 6 days ago, N4 (in VM)
-- a day ago. OLD was added before the timer started; APPT is an appointed role, not a volunteer.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, created_at) values
  ('PK-WL-N1',   null,                                   'Synthetic New One',   'n1@example.org',   'regular_member', 'invited', 'tier_1', 'gd',                   now() - interval '1 day'),
  ('PK-WL-N2',   '49494949-0000-0000-0000-000000000005', 'Synthetic New Two',   'n2@example.org',   'regular_member', 'active',  'tier_1', 'gd',                   now() - interval '4 days'),
  ('PK-WL-N3',   '49494949-0000-0000-0000-000000000006', 'Synthetic New Three', 'n3@example.org',   'regular_member', 'active',  'tier_1', 'gd',                   now() - interval '6 days'),
  ('PK-WL-N4',   '49494949-0000-0000-0000-000000000007', 'Synthetic New Four',  'n4@example.org',   'regular_member', 'active',  'tier_1', 'volunteer_management', now() - interval '1 day'),
  ('PK-WL-OLD',  '49494949-0000-0000-0000-000000000008', 'Synthetic Old',       'old@example.org',  'regular_member', 'active',  'tier_1', 'gd',                   now() - interval '40 days'),
  ('PK-WL-APPT', '49494949-0000-0000-0000-000000000009', 'Synthetic Appointed', 'appt@example.org', 'appointed_role', 'active',  null,     'gd',                   now() - interval '1 day');
insert into public.member_departments (member_id, department_id) values
  ('PK-WL-N2', 'gd'), ('PK-WL-N3', 'gd'), ('PK-WL-N4', 'volunteer_management'), ('PK-WL-OLD', 'gd'), ('PK-WL-APPT', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-WL-N2', 'PK-WL-N3', 'PK-WL-N4', 'PK-WL-OLD', 'PK-WL-APPT']) m;

-- ============================================================= NOTICES ==
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-WL-VM' and event_type = 'welcome.new_volunteer'
                         and related_record_id = 'PK-WL-N1' and action_view = 'welcome'),
               'the VM team is told when a volunteer is added');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-WL-MGR' and related_record_id = 'PK-WL-N2'),
               'the VM head is told too');
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-WL-OUT' and event_type = 'welcome.new_volunteer'),
               'members outside VM are not told');
select test.ok(not exists (select 1 from public.notifications where event_type = 'welcome.new_volunteer' and related_record_id in ('PK-WL-OLD', 'PK-WL-APPT')),
               'nobody is told about someone added before the timer, or an appointed role');
select test.ok(not exists (select 1 from public.notifications where recipient_member_id = 'PK-WL-N4' and related_record_id = 'PK-WL-N4'),
               'a new volunteer in VM is not told about themselves');

-- ============================================================= ALLOWED ==
select set_config('request.jwt.claims', '{"sub":"49494949-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.new_volunteers() as list \gset
select test.ok(jsonb_array_length(:'list'::jsonb) = 4, 'the VM member sees the four new volunteers');
select test.ok((select string_agg(x ->> 'memberId', ',' order by x ->> 'addedAt') from jsonb_array_elements(:'list'::jsonb) x)
               = 'PK-WL-N3,PK-WL-N2,PK-WL-N1,PK-WL-N4', 'the list leaves out old and appointed members');
select test.ok((select x ->> 'state' from jsonb_array_elements(:'list'::jsonb) x where x ->> 'memberId' = 'PK-WL-N1') = 'due', 'a day old is due');
select test.ok((select x ->> 'state' from jsonb_array_elements(:'list'::jsonb) x where x ->> 'memberId' = 'PK-WL-N2') = 'late', 'four days old is late');
select test.ok((select x ->> 'state' from jsonb_array_elements(:'list'::jsonb) x where x ->> 'memberId' = 'PK-WL-N3') = 'overdue', 'six days old is overdue');
select test.ok((select not (x ->> 'signedIn')::boolean from jsonb_array_elements(:'list'::jsonb) x where x ->> 'memberId' = 'PK-WL-N1'),
               'an invited volunteer shows as not signed in');
select test.ok(not (:'list'::jsonb)::text ilike '%example.org%', 'the list carries no email addresses');

select test.ok((api.record_volunteer_welcome('PK-WL-N2', 'call', 'Called; coming to Saturday''s drive.') ->> 'ok')::boolean,
               'the VM member records a welcome');
select test.ok((select x ->> 'state' = 'welcomed' and x ->> 'welcomedByName' = 'Synthetic VM Member'
                  from jsonb_array_elements(api.new_volunteers()) x where x ->> 'memberId' = 'PK-WL-N2'),
               'the list shows who welcomed them');
select test.ok((select count(*) = 1 from public.volunteer_welcomes), 'the VM member reads the welcome through RLS');
select test.ok((api.record_volunteer_welcome('PK-WL-N4', 'in_person') ->> 'ok')::boolean, 'a note is optional');
reset role;

select set_config('request.jwt.claims', '{"sub":"49494949-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok(jsonb_array_length(api.new_volunteers()) = 4, 'HR sees the list');
select test.ok((api.record_volunteer_welcome('PK-WL-N3', 'message') ->> 'ok')::boolean, 'HR records a welcome');
reset role;

select set_config('request.jwt.claims', '{"sub":"49494949-0000-0000-0000-000000000001"}', false);
set role authenticated;
select test.ok((api.clear_volunteer_welcome('PK-WL-N2') ->> 'ok')::boolean, 'the VM head clears a welcome someone else recorded');
select test.ok(not exists (select 1 from public.volunteer_welcomes where member_id = 'PK-WL-N2'), 'the welcome is gone');
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'welcome.cleared' and target_member_id = 'PK-WL-N2'), 'clearing is audited');

select set_config('request.jwt.claims', '{"sub":"49494949-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.record_volunteer_welcome('PK-WL-N2', 'at_drive') ->> 'ok')::boolean, 'a cleared welcome can be recorded again');
select test.ok((api.clear_volunteer_welcome('PK-WL-N2') ->> 'ok')::boolean, 'the VM member clears their own welcome');
reset role;

-- ============================================================= BLOCKED ==
select set_config('request.jwt.claims', '{"sub":"49494949-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error($q$select api.new_volunteers()$q$, 'WELCOME_NOT_AUTHORISED');
select test.expect_error($q$select api.record_volunteer_welcome('PK-WL-N1', 'call')$q$, 'WELCOME_NOT_AUTHORISED');
select test.ok((select count(*) = 0 from public.volunteer_welcomes), 'a member outside VM sees no welcomes');
select test.expect_error($q$insert into public.volunteer_welcomes (member_id, welcomed_by_member_id, how) values ('PK-WL-N1', 'PK-WL-OUT', 'call')$q$,
                         'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"49494949-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.record_volunteer_welcome('PK-WL-OLD', 'call')$q$, 'WELCOME_MEMBER_NOT_FOUND');
select test.expect_error($q$select api.record_volunteer_welcome('PK-WL-APPT', 'call')$q$, 'WELCOME_MEMBER_NOT_FOUND');
select test.expect_error($q$select api.record_volunteer_welcome('PK-WL-N4', 'call')$q$, 'WELCOME_ALREADY_RECORDED');
select test.expect_error($q$select api.record_volunteer_welcome('PK-WL-N1', 'pigeon')$q$, 'WELCOME_HOW_INVALID');
select test.expect_error($q$select api.record_volunteer_welcome('PK-WL-N1', 'call', repeat('x', 301))$q$, 'WELCOME_NOTE_TOO_LONG');
select test.expect_error($q$select api.clear_volunteer_welcome('PK-WL-N1')$q$, 'WELCOME_NOT_RECORDED');
reset role;

select set_config('request.jwt.claims', '{"sub":"49494949-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.expect_error($q$select api.record_volunteer_welcome('PK-WL-N4', 'call')$q$, 'WELCOME_SELF');
select test.expect_error($q$select api.clear_volunteer_welcome('PK-WL-N3')$q$, 'WELCOME_NOT_AUTHORISED');
reset role;

-- =================================================== CANCELLED INVITE (9010) ==
-- Cancelling N1's invitation (invited -> inactive) marks N1's welcome notices read; others stay unread.
update public.members set status = 'inactive', updated_at = now() where member_id = 'PK-WL-N1';
select test.ok(not exists (select 1 from public.notifications where event_type = 'welcome.new_volunteer'
                             and related_record_id = 'PK-WL-N1' and not is_read),
               'a cancelled invitation clears its welcome notice');
select test.ok(exists (select 1 from public.notifications where event_type = 'welcome.new_volunteer'
                         and related_record_id = 'PK-WL-N2' and not is_read),
               'other welcome notices stay unread');
