-- =============================================================================
-- Migration 5100: the volunteer journey. SYNTHETIC identities only.
-- Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

-- The welcome timer started 200 days ago, so everyone added since is on the journey.
update public.volunteer_welcome_config set started_at = now() - interval '200 days';

insert into public.divisions (division_id, name) values ('programmes', 'Programmes'), ('multimedia', 'Multimedia');
insert into public.departments (division_id, department_id, name, status) values
  ('programmes', 'volunteer_management', 'Volunteer Management', 'active'), ('multimedia', 'gd', 'Graphic Design', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('51515151-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, e, now(), '{"provider":"google"}'
from (values (1, 'mgr@example.org'), (2, 'vm@example.org'), (3, 'hr@example.org'), (4, 'out@example.org'),
             (5, 'j1@example.org'), (6, 'j2@example.org'), (7, 'j3@example.org'), (8, 'j4@example.org'), (9, 'old@example.org'), (10, 'appt@example.org')) v(n, e);

insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, created_at) values
  ('PK-JR-MGR', '51515151-0000-0000-0000-000000000001', 'Synthetic VM Manager', 'mgr@example.org', 'appointed_role', 'active', null,     'volunteer_management', now() - interval '400 days'),
  ('PK-JR-VM',  '51515151-0000-0000-0000-000000000002', 'Synthetic VM Member',  'vm@example.org',  'regular_member', 'active', 'tier_2', 'volunteer_management', now() - interval '400 days'),
  ('PK-JR-HR',  '51515151-0000-0000-0000-000000000003', 'Synthetic HR',         'hr@example.org',  'appointed_role', 'active', null,     'gd',                   now() - interval '400 days'),
  ('PK-JR-OUT', '51515151-0000-0000-0000-000000000004', 'Synthetic Outsider',   'out@example.org', 'regular_member', 'active', 'tier_1', 'gd',                   now() - interval '400 days');
insert into public.member_departments (member_id, department_id) values
  ('PK-JR-MGR', 'volunteer_management'), ('PK-JR-VM', 'volunteer_management'), ('PK-JR-HR', 'gd'), ('PK-JR-OUT', 'gd');
insert into public.role_assignments (member_id, role_code)
select m, 'regular_member' from unnest(array['PK-JR-MGR', 'PK-JR-VM', 'PK-JR-HR', 'PK-JR-OUT']) m;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-JR-MGR', 'department_manager', 'volunteer_management');
insert into public.role_assignments (member_id, role_code) values ('PK-JR-HR', 'hr_admin');

-- The volunteers. J0 is new and not yet welcomed; J1 was welcomed 20 days ago and hasn't come;
-- J2 came once, 40 days ago; J3 came twice; J4 came four times; J5 is about to be recorded as
-- brought by J4. OLD was added before the timer started; APPT is an appointed role.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id, created_at) values
  ('PK-JR-J0',   null, 'Synthetic Journey Zero',  'j0@example.org',   'regular_member', 'invited', 'tier_1', 'gd', now() - interval '2 days'),
  ('PK-JR-J1',   '51515151-0000-0000-0000-000000000005', 'Synthetic Journey One',   'j1@example.org',   'regular_member', 'active',  'tier_1', 'gd', now() - interval '25 days'),
  ('PK-JR-J2',   '51515151-0000-0000-0000-000000000006', 'Synthetic Journey Two',   'j2@example.org',   'regular_member', 'active',  'tier_1', 'gd', now() - interval '60 days'),
  ('PK-JR-J3',   '51515151-0000-0000-0000-000000000007', 'Synthetic Journey Three', 'j3@example.org',   'regular_member', 'active',  'tier_1', 'gd', now() - interval '60 days'),
  ('PK-JR-J4',   '51515151-0000-0000-0000-000000000008', 'Synthetic Journey Four',  'j4@example.org',   'regular_member', 'active',  'tier_1', 'gd', now() - interval '90 days'),
  ('PK-JR-J5',   null, 'Synthetic Journey Five',  'j5@example.org',   'regular_member', 'invited', 'tier_1', 'gd', now() - interval '1 day'),
  ('PK-JR-OLD',  '51515151-0000-0000-0000-000000000009', 'Synthetic Old',           'old@example.org',  'regular_member', 'active',  'tier_1', 'gd', now() - interval '300 days'),
  ('PK-JR-APPT', '51515151-0000-0000-0000-000000000010', 'Synthetic Appointed',     'appt@example.org', 'appointed_role', 'active',  null,     'gd', now() - interval '3 days');
insert into public.volunteer_welcomes (member_id, welcomed_by_member_id, how, note, welcomed_at)
values ('PK-JR-J1', 'PK-JR-VM', 'call', '', now() - interval '20 days');

-- Four drives in the last four weeks, and one 40 days ago.
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, status, briefed_at, closed_at, closed_by_member_id, created_by_member_id)
select 'DRV-J' || n, 'volunteer_management', 'Synthetic drive ' || n, 'Synthetic site', now() - (n || ' days')::interval, now() - (n || ' days')::interval + interval '2 hours',
       'PK-JR-MGR', 'completed', now() - (n || ' days')::interval - interval '1 day', now() - (n || ' days')::interval + interval '3 hours', 'PK-JR-MGR', 'PK-JR-MGR'
from unnest(array[7, 14, 21, 28, 40]) n;
insert into public.drive_rsvps (drive_id, member_id, outcome)
select d, m, 'attended' from (values ('DRV-J40', 'PK-JR-J2'), ('DRV-J7', 'PK-JR-J3'), ('DRV-J14', 'PK-JR-J3'),
  ('DRV-J7', 'PK-JR-J4'), ('DRV-J14', 'PK-JR-J4'), ('DRV-J21', 'PK-JR-J4'), ('DRV-J28', 'PK-JR-J4')) v(d, m);
insert into public.drive_attendance (drive_id, member_id, arrived_at, left_at, recorded_by_member_id, late, hours, outcome)
select r.drive_id, r.member_id, d.starts_at, d.ends_at, 'PK-JR-MGR', false, 2, 'counted'
from public.drive_rsvps r join public.drives d on d.drive_id = r.drive_id where r.drive_id like 'DRV-J%';

-- ================================================================ ALLOWED ==
select set_config('request.jwt.claims', '{"sub":"51515151-0000-0000-0000-000000000002"}', false);
set role authenticated;
create temp table j as select e from jsonb_array_elements(api.volunteer_journey()) e;
select test.ok((select count(*) = 6 from j), 'a VM member sees the six volunteers on the journey');
select test.ok(not exists (select 1 from j where e->>'memberId' in ('PK-JR-OLD', 'PK-JR-APPT', 'PK-JR-VM')),
               'volunteers added before the timer, appointed roles and the team are not on it');
select test.ok((select e->>'stage' = 'added' and e->>'nudge' is null from j where e->>'memberId' = 'PK-JR-J0'), 'a new volunteer is at "added", with no nudge (the welcome list covers that)');
select test.ok((select e->>'stage' = 'welcomed' and e->>'nudge' like 'No drive yet%' from j where e->>'memberId' = 'PK-JR-J1'), 'welcomed with no drive after 2 weeks needs a nudge');
select test.ok((select e->>'stage' = 'first_drive' and (e->>'drives')::int = 1 and e->>'nudge' = 'No second drive in a month' from j where e->>'memberId' = 'PK-JR-J2'),
               'one drive and none for a month needs a nudge');
select test.ok((select e->>'stage' = 'second_drive' and e->>'nudge' is null from j where e->>'memberId' = 'PK-JR-J3'), 'two recent drives is the second-drive stage');
select test.ok((select e->>'stage' = 'regular' and (e->>'drives')::int = 4 from j where e->>'memberId' = 'PK-JR-J4'), 'four drives is a regular');
select test.ok((select (e->>'lastDriveAt')::timestamptz > now() - interval '8 days' from j where e->>'memberId' = 'PK-JR-J4'), 'the last drive is shown');
select test.ok((select e->>'nudge' is not null from j limit 1), 'those needing a nudge come first');
select test.ok(not exists (select 1 from j where e ? 'email'), 'the journey carries no email');
drop table j;

select test.ok((api.record_volunteer_source('PK-JR-J5', 'friend', ' pk-jr-j4 ') ->> 'broughtByName') = 'Synthetic Journey Four',
               'a VM member records that J5 was brought by J4, by Member ID');
select test.ok((api.record_volunteer_source('PK-JR-J5', 'friend', 'PK-JR-J4') ->> 'unchanged')::boolean, 'recording the same source again changes nothing');
select test.ok((api.record_volunteer_source('PK-JR-J3', 'university') ->> 'ok')::boolean, 'a source without a person');
select test.ok((select count(*) = 2 from public.volunteer_sources), 'a VM member reads the sources');
create temp table j as select e from jsonb_array_elements(api.volunteer_journey()) e;
select test.ok((select e->>'stage' = 'brought_friend' and (e->>'friendsBrought')::int = 1 from j where e->>'memberId' = 'PK-JR-J4'), 'bringing a friend is the last stage');
select test.ok((select e->>'heardFrom' = 'friend' and e->>'broughtByName' = 'Synthetic Journey Four' from j where e->>'memberId' = 'PK-JR-J5'), 'J5 shows who brought them');
select test.ok((select e->>'heardFrom' = 'university' and e->>'broughtBy' is null from j where e->>'memberId' = 'PK-JR-J3'), 'J3 heard through their university');
drop table j;
reset role;
select test.ok(exists (select 1 from public.audit_log where event_type = 'journey.source_recorded' and target_member_id = 'PK-JR-J5'), 'recording the source is audited');

select set_config('request.jwt.claims', '{"sub":"51515151-0000-0000-0000-000000000003"}', false);
set role authenticated;
select test.ok(jsonb_array_length(api.volunteer_journey()) = 6, 'HR reads the journey');
select test.ok((api.record_volunteer_source('PK-JR-J3', 'event') ->> 'ok')::boolean, 'HR corrects a source');
reset role;

-- ================================================================ BLOCKED ==
select set_config('request.jwt.claims', '{"sub":"51515151-0000-0000-0000-000000000004"}', false);
set role authenticated;
select test.expect_error('select api.volunteer_journey()', 'JOURNEY_NOT_AUTHORISED');
select test.expect_error($q$select api.record_volunteer_source('PK-JR-J0', 'website')$q$, 'JOURNEY_NOT_AUTHORISED');
select test.ok((select count(*) = 0 from public.volunteer_sources), 'someone outside the team does not see the sources');
reset role;

select set_config('request.jwt.claims', '{"sub":"51515151-0000-0000-0000-000000000002"}', false);
set role authenticated;
select test.expect_error($q$select api.record_volunteer_source('PK-JR-J0', 'carrier pigeon')$q$, 'JOURNEY_SOURCE_INVALID');
select test.expect_error($q$select api.record_volunteer_source('PK-JR-J0', 'website', 'PK-JR-J4')$q$, 'JOURNEY_BROUGHT_BY_INVALID');
select test.expect_error($q$select api.record_volunteer_source('PK-JR-J0', 'friend', 'PK-JR-J0')$q$, 'JOURNEY_BROUGHT_BY_INVALID');
select test.expect_error($q$select api.record_volunteer_source('PK-JR-J0', 'friend', 'PK-NOBODY')$q$, 'JOURNEY_BROUGHT_BY_NOT_FOUND');
select test.expect_error($q$select api.record_volunteer_source('PK-JR-OLD', 'website')$q$, 'JOURNEY_MEMBER_NOT_FOUND');
select test.expect_error($q$select api.record_volunteer_source('PK-JR-APPT', 'website')$q$, 'JOURNEY_MEMBER_NOT_FOUND');
select test.expect_error($q$insert into public.volunteer_sources (member_id, heard_from, recorded_by_member_id) values ('PK-JR-J0', 'website', 'PK-JR-VM')$q$, 'permission denied');
reset role;
