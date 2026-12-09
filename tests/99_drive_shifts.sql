-- =============================================================================
-- Migration 4800: roles and shifts on drives and events. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('operations', 'Operations'), ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values
  ('operations', 'vm', 'Volunteer Management', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('48484848-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'poc@example.org'), (3, 'v1@example.org'), (4, 'v2@example.org'),
             (5, 'v3@example.org'), (6, 'v4@example.org'), (7, 'gdm@example.org')) v(n, e);
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-SH-MGR', '48484848-0000-0000-0000-000000000001', 'Synthetic VM Manager',  'mgr@example.org', 'appointed_role', 'active', null,     'vm'),
  ('PK-SH-POC', '48484848-0000-0000-0000-000000000002', 'Synthetic POC',         'poc@example.org', 'regular_member', 'active', 'tier_2', 'vm'),
  ('PK-SH-V1',  '48484848-0000-0000-0000-000000000003', 'Synthetic Volunteer 1', 'v1@example.org',  'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-SH-V2',  '48484848-0000-0000-0000-000000000004', 'Synthetic Volunteer 2', 'v2@example.org',  'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-SH-V3',  '48484848-0000-0000-0000-000000000005', 'Synthetic Volunteer 3', 'v3@example.org',  'regular_member', 'active', 'tier_1', 'gd'),
  ('PK-SH-V4',  '48484848-0000-0000-0000-000000000006', 'Synthetic Volunteer 4', 'v4@example.org',  'regular_member', 'active', 'tier_1', 'vm'),
  ('PK-SH-GDM', '48484848-0000-0000-0000-000000000007', 'Synthetic GD Manager',  'gdm@example.org', 'appointed_role', 'active', null,     'gd');
insert into public.member_departments (member_id, department_id) values
  ('PK-SH-MGR', 'vm'), ('PK-SH-POC', 'vm'), ('PK-SH-V1', 'vm'), ('PK-SH-V2', 'vm'), ('PK-SH-V3', 'gd'), ('PK-SH-V4', 'vm'), ('PK-SH-GDM', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-SH-MGR', 'PK-SH-POC', 'PK-SH-V1', 'PK-SH-V2', 'PK-SH-V3', 'PK-SH-V4', 'PK-SH-GDM']) m;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-SH-MGR', 'department_manager', 'vm'), ('PK-SH-GDM', 'department_manager', 'gd');
insert into public.volunteering_config (programme_launch_at, rule_version, launched_by_member_id)
values (now() - interval '60 days', 'PK-VOLUNTEERING-2025-v1', 'PK-SH-MGR');

-- An event in 5 days, 4 hours long, run by the POC. Volunteers 1, 2 and 4 are going.
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.create_drive('vm', 'event', 'Reading fair', 'Community library, CP', date_trunc('hour', now()) + interval '5 days',
        date_trunc('hour', now()) + interval '5 days 4 hours', 'Stalls and games.', null, 'PK-SH-POC') ->> 'driveId') as d1 \gset
reset role;
select starts_at as st from public.drives where drive_id = :'d1' \gset
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000003"}', false);
set role authenticated; select api.rsvp_drive(:'d1', true); reset role;
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000004"}', false);
set role authenticated; select api.rsvp_drive(:'d1', true); reset role;
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000006"}', false);
set role authenticated; select api.rsvp_drive(:'d1', true); reset role;

-- ================================================================ ALLOWED ==
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select (api.save_drive_shift(:'d1', 'Registration desk', :'st'::timestamptz, :'st'::timestamptz + interval '2 hours', 1, 'Bring the sign-in sheet.') ->> 'shiftId') as s1 \gset
select test.ok(:'s1' like 'SHF-%', 'the POC adds a shift');
reset role;

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000001"}', false);
set role authenticated;
select (api.save_drive_shift(:'d1', 'Games corner', :'st'::timestamptz + interval '1 hour', :'st'::timestamptz + interval '3 hours', 2) ->> 'shiftId') as s2 \gset
select test.ok(:'s2' like 'SHF-%', 'the department manager adds a shift');
select test.ok((api.save_drive_shift(:'d1', 'Set-up', :'st'::timestamptz - interval '3 hours', :'st'::timestamptz, 3) ->> 'ok')::boolean,
               'a set-up shift can start 3 hours before the event');
reset role;

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.assign_drive_shift(:'s1', 'PK-SH-V1') ->> 'ok')::boolean, 'the POC puts a volunteer on a shift');
select test.ok((api.assign_drive_shift(:'s1', 'PK-SH-V2', true) ->> 'backup')::boolean, 'the POC adds a backup');
select test.ok((api.assign_drive_shift(:'s1', 'PK-SH-V1') ->> 'unchanged')::boolean, 'assigning twice changes nothing');
select test.ok((api.assign_drive_shift(:'s2', 'PK-SH-V1', true) ->> 'ok')::boolean, 'a volunteer can be backup on an overlapping shift');
select test.ok((select count(*) = 3 from public.drive_shift_members where drive_id = :'d1'), 'the POC sees everyone on the shifts');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SH-V1' and event_type = 'drive.shift_assigned'),
               'the volunteer is told about their shift');
select test.ok(exists (select 1 from public.audit_log where event_type = 'drive.shift_assigned' and target_id = :'d1'), 'assigning is audited');

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok((select count(*) = 2 from public.drive_shift_members) and (select count(*) = 3 from public.drive_shifts),
               'a volunteer sees their own shifts and every shift''s role and times');
reset role;

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.save_drive_shift(:'d1', 'Registration desk', :'st'::timestamptz, :'st'::timestamptz + interval '90 minutes', 2, '', :'s1') ->> 'ok')::boolean,
               'the POC changes a shift');
select test.ok((api.assign_drive_shift(:'s1', 'PK-SH-V2') ->> 'backup') = 'false', 'a backup moves into a free place');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SH-V1' and event_type = 'drive.shift_changed'),
               'people on a changed shift are told');

-- Volunteer 2 pulls out: their place opens and the POC is told.
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000004"}', false);
set role authenticated; select api.rsvp_drive(:'d1', false); reset role;
select test.ok(not exists (select 1 from public.drive_shift_members where member_id = 'PK-SH-V2'), 'pulling out takes the volunteer off their shifts');
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SH-POC' and event_type = 'drive.shift_gap'),
               'the POC is told about the gap');

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.ok((api.unassign_drive_shift(:'s2', 'PK-SH-V1') ->> 'ok')::boolean, 'the POC takes someone off a shift');
select test.ok((api.delete_drive_shift(:'s2') ->> 'ok')::boolean, 'the POC removes a shift');
reset role;
select test.ok(exists (select 1 from public.notifications where recipient_member_id = 'PK-SH-V1' and event_type = 'drive.shift_unassigned'),
               'the volunteer is told they were taken off');

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.expect_error(format($q$select api.save_drive_shift(%L, 'Sneaky role', %L::timestamptz, %L::timestamptz + interval '1 hour', 1)$q$, :'d1', :'st', :'st'),
                         'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.assign_drive_shift(%L, 'PK-SH-V1')$q$, :'s1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error($q$insert into public.drive_shift_members (shift_id, drive_id, member_id, assigned_by_member_id)
                            select shift_id, drive_id, 'PK-SH-V1', 'PK-SH-V1' from public.drive_shifts limit 1$q$, 'permission denied');
reset role;

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000007"}', false);
set role authenticated;
select test.expect_error(format($q$select api.assign_drive_shift(%L, 'PK-SH-V4')$q$, :'s1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000006"}', false);
set role authenticated;
select test.ok((select count(*) = 0 from public.drive_shift_members), 'a volunteer does not see who else is on shifts');
reset role;

select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.assign_drive_shift(%L, 'PK-SH-V3')$q$, :'s1'), 'DRIVE_SHIFT_MEMBER_NOT_GOING');
select test.expect_error(format($q$select api.save_drive_shift(%L, 'Too early', %L::timestamptz - interval '4 hours', %L::timestamptz, 1)$q$, :'d1', :'st', :'st'),
                         'DRIVE_SHIFT_TIMES_INVALID');
select test.expect_error(format($q$select api.save_drive_shift(%L, 'Backwards', %L::timestamptz + interval '1 hour', %L::timestamptz, 1)$q$, :'d1', :'st', :'st'),
                         'DRIVE_SHIFT_TIMES_INVALID');
select test.expect_error(format($q$select api.save_drive_shift(%L, 'Crowd', %L::timestamptz, %L::timestamptz + interval '1 hour', 0)$q$, :'d1', :'st', :'st'),
                         'DRIVE_SHIFT_PLACES_INVALID');
select api.save_drive_shift(:'d1', 'Registration desk', :'st'::timestamptz, :'st'::timestamptz + interval '90 minutes', 1, '', :'s1');
select test.expect_error(format($q$select api.assign_drive_shift(%L, 'PK-SH-V4')$q$, :'s1'), 'DRIVE_SHIFT_FULL');
select (api.save_drive_shift(:'d1', 'Story time', :'st'::timestamptz + interval '1 hour', :'st'::timestamptz + interval '2 hours', 2) ->> 'shiftId') as s3 \gset
select test.expect_error(format($q$select api.assign_drive_shift(%L, 'PK-SH-V1')$q$, :'s3'), 'DRIVE_SHIFT_OVERLAP');
select api.assign_drive_shift(:'s3', 'PK-SH-V4');
select test.expect_error(format($q$select api.unassign_drive_shift(%L, 'PK-SH-V1')$q$, :'s3'), 'DRIVE_SHIFT_MEMBER_NOT_FOUND');
reset role;
-- Shrinking a shift below the people on it, or moving it onto someone's other shift, is refused.
update public.drive_shifts set places = 2 where shift_id = :'s1';
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select api.assign_drive_shift(:'s1', 'PK-SH-V4', true);
select test.expect_error(format($q$select api.save_drive_shift(%L, 'Story time', %L::timestamptz + interval '1 hour', %L::timestamptz + interval '2 hours', 0, '', %L)$q$,
                                :'d1', :'st', :'st', :'s3'), 'DRIVE_SHIFT_PLACES_INVALID');
select api.assign_drive_shift(:'s3', 'PK-SH-V1', true);
select test.expect_error(format($q$select api.assign_drive_shift(%L, 'PK-SH-V4')$q$, :'s1'), 'DRIVE_SHIFT_OVERLAP');
reset role;
update public.drive_shift_members set backup = false where shift_id = :'s3' and member_id = 'PK-SH-V1';
update public.drive_shift_members set backup = false where shift_id = :'s3' and member_id = 'PK-SH-V4';
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.save_drive_shift(%L, 'Story time', %L::timestamptz + interval '1 hour', %L::timestamptz + interval '2 hours', 1, '', %L)$q$,
                                :'d1', :'st', :'st', :'s3'), 'DRIVE_SHIFT_PLACES_BELOW_ASSIGNED');
reset role;

-- A cancelled event's shifts can't be changed.
update public.drives set status = 'cancelled', cancel_reason = 'Synthetic cancellation' where drive_id = :'d1';
select set_config('request.jwt.claims', '{"sub":"48484848-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error(format($q$select api.delete_drive_shift(%L)$q$, :'s1'), 'DRIVE_NOT_OPEN');
reset role;
