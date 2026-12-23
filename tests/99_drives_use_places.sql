-- Drives at locations from the Places page: who adds places, a site's POC scheduling, and what volunteers
-- see (migration 20270105000400). SYNTHETIC identities and places only.
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('programs_education', 'Programmes'), ('expansions', 'Expansions'), ('campaigns_div', 'Campaigns'), ('people', 'People') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values
  ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('programs_education', 'curriculum_development', 'Curriculum', 'active'),
  ('expansions', 'mumbai_team', 'Mumbai Team', 'active'), ('people', 'hr', 'Human Resources', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('d4d4d4d4-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'dp' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 20) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-DP-' || r, ('d4d4d4d4-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || r, 'dp' || n || '@example.org',
       case when d is null or n in (1, 2, 3) then 'appointed_role' else 'regular_member' end, 'active', case when d is null or n in (1, 2, 3) then null else 'tier_1' end, d
from (values (1, 'VMH', 'volunteer_management'), (2, 'CDH', 'curriculum_development'), (3, 'DIV', 'curriculum_development'), (4, 'CAMP', null), (5, 'IO', null),
             (6, 'EC', null), (7, 'EXP', 'mumbai_team'), (8, 'POC', 'mumbai_team'), (9, 'VM', 'volunteer_management'), (10, 'HR', 'hr'), (11, 'POC2', 'volunteer_management')) v(n, r, d);
insert into public.member_departments (member_id, department_id) select member_id, primary_department_id from public.members where member_id like 'PK-DP-%' and primary_department_id is not null;
insert into public.role_assignments (member_id, role_code) select member_id, 'regular_member' from public.members where member_id like 'PK-DP-%';
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-DP-VMH', 'department_manager', 'volunteer_management'), ('PK-DP-CDH', 'department_manager', 'curriculum_development'), ('PK-DP-DIV', 'division_director', 'curriculum_development'),
  ('PK-DP-CAMP', 'campaigns_leadership', null), ('PK-DP-IO', 'integrated_operations', null), ('PK-DP-EC', 'executive_council', null), ('PK-DP-HR', 'hr_admin', null);
insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, guidelines_version)
values ('VOL-DP20', 'd4d4d4d4-0000-0000-0000-000000000020', 'Synthetic Volunteer', 'Pune', 'Aundh', 'friend', false, 'approved', 'not_needed', '2026-12');
insert into public.volunteer_private (volunteer_id, email_lower, phone) values ('VOL-DP20', 'dp20@example.org', '+919876543220');
create function test.dp(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"d4d4d4d4-0000-0000-0000-0000000000%s"}', lpad(n::text, 2, '0')), false) $$;
grant execute on function test.dp(int) to authenticated;

-- Who adds places.
set role authenticated;
select test.dp(1); select test.ok((api.add_place('state', null, 'State VM') ->> 'ok')::boolean, 'a Volunteer Management head adds places');
select test.dp(2); select test.ok((api.add_place('state', null, 'State CD') ->> 'ok')::boolean, 'a Programs and Education department head adds places');
select test.dp(3); select test.ok((api.add_place('state', null, 'State DIV') ->> 'ok')::boolean, 'the Programs and Education director adds places');
select test.dp(4); select test.ok((api.add_place('state', null, 'State CAMP') ->> 'ok')::boolean, 'Campaigns leadership adds places');
select test.dp(5); select test.ok((api.add_place('state', null, 'State IO') ->> 'ok')::boolean, 'Integrated Operations adds places');
select test.dp(6); select api.add_place('state', null, 'State EC') ->> 'placeId' as st \gset
select test.dp(7); select test.expect_error($q$select api.add_place('state', null, 'State X')$q$, 'PLACE_ADD_NOT_AUTHORISED');
select test.dp(9); select test.expect_error($q$select api.add_place('state', null, 'State X')$q$, 'PLACE_ADD_NOT_AUTHORISED');
select test.dp(10); select test.expect_error($q$select api.add_place('state', null, 'State X')$q$, 'PLACE_ADD_NOT_AUTHORISED');
select test.dp(20); select test.expect_error($q$select api.add_place('state', null, 'State X')$q$, 'NOT_AN_ACTIVE_MEMBER');
select test.dp(6);
select api.add_place('city', :'st', 'Test City', 4) ->> 'placeId' as city \gset
select api.add_place('sector', :'city', 'North Sector') ->> 'placeId' as sector \gset
-- Someone who adds a site can also set it up.
select test.dp(4);
select api.add_place('site', :'sector', 'Hidden Hall', null, 'Behind the blue gate') ->> 'placeId' as s1 \gset
select api.update_site(:'s1', 'Behind the blue gate', 'PK-DP-POC', array['sat'], null, null, null, null);
select api.set_site_location(:'s1', 18.5, 73.8);
reset role;
select test.ok((select poc_member_id = 'PK-DP-POC' from public.places where place_id = :'s1'), 'Campaigns leadership sets a site''s POC');
select test.ready_site('Second Hall', null, 'PK-DP-POC2') as s2 \gset
select date_trunc('hour', now()) + interval '6 days' as t \gset

-- A site with no POC cannot host yet. One with a POC and no coordinator can.
set role authenticated;
select test.dp(1);
select api.add_place('site', :'sector', 'No POC Hall') ->> 'placeId' as s3 \gset
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'Head drive', '', %L, %L, '', 5, null, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours', :'s3'), 'PLACE_SITE_NOT_READY');
select test.ok((select not ready from api.drive_sites() where place_id = :'s3'), 'the picker shows a site without a POC as not ready');
reset role;
select test.ok((select coordinator_contact_id is null from public.places where place_id = :'s1'), 'the POC''s site has no coordinator');

-- The POC schedules at their own site, and only there.
set role authenticated;
select test.dp(8);
select test.ok((select poc_member_id = 'PK-DP-POC' and ready from api.drive_sites() where place_id = :'s1'), 'the picker offers the POC their site');
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'POC drive', '', %L, %L, '', 5, null, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours', :'s2'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'POC drive', 'Typed place', %L, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'event', 'POC event', '', %L, %L, '', 5, null, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours', :'s1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'POC drive', '', %L, %L, '', 5, 'PK-DP-VM', %L)$q$, :'t', :'t'::timestamptz + interval '2 hours', :'s1'), 'DRIVE_ACTION_NOT_AUTHORISED');
select api.create_drive('mumbai_team', 'drive', 'POC drive', 'A typed address', :'t', :'t'::timestamptz + interval '2 hours', 'Side door.', 5, null, :'s1') ->> 'driveId' as d \gset
select test.dp(9);
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'Not mine', '', %L, %L, '', 5, null, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours', :'s1'), 'DRIVE_ACTION_NOT_AUTHORISED');
reset role;
select test.ok((select location = 'Hidden Hall, Behind the blue gate' and lat = 18.5 and lng = 73.8 and poc_member_id = 'PK-DP-POC' and department_id = 'volunteer_management'
                  and volunteers_welcome and volunteer_area = 'North Sector, Test City' from public.drives where drive_id = :'d'), 'the drive takes its address and pin from the site, not from what was typed');

-- It shows on the volunteer portal at once, without the site's name or address.
set role authenticated;
select test.dp(20);
select test.ok(api.volunteer_drives() -> 'drives' @> jsonb_build_array(jsonb_build_object('driveId', :'d'::text, 'area', 'North Sector, Test City')), 'volunteers see the POC''s drive');
select test.ok(api.volunteer_drives()::text not like '%Hidden Hall%' and api.volunteer_drives()::text not like '%blue gate%' and api.volunteer_drives()::text not like '%18.5%', 'but not where exactly');
select test.dp(8);
select test.ok((api.set_drive_volunteers(:'d', false, null) ->> 'ok')::boolean, 'the POC runs it and can close it to volunteers');

-- A head's drive needs a site, and goes to the site's POC by default. An event may still type its place.
select test.dp(1);
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'Typed drive', 'Some hall, town', %L, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours'), 'DRIVE_SITE_REQUIRED');
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'Typed drive', '', %L, %L, '', null, null, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours', :'city'), 'PLACE_NOT_FOUND');
select api.create_drive('volunteer_management', 'drive', 'Head drive', '', :'t', :'t'::timestamptz + interval '2 hours', '', null, null, :'s1') ->> 'driveId' as d2 \gset
select api.create_drive('volunteer_management', 'event', 'Fair', 'Town square', :'t', :'t'::timestamptz + interval '2 hours') ->> 'driveId' as ev \gset
reset role;
select test.ok((select poc_member_id from public.drives where drive_id = :'d2') = 'PK-DP-POC', 'the site''s POC owns it unless someone else is named');
select test.ok((select not volunteers_welcome and location = 'Town square' from public.drives where drive_id = :'ev'), 'an event keeps its typed place and starts members-only');

-- A drive planned before this: it needs its site before volunteers can be let in.
insert into public.drives (drive_id, department_id, title, location, starts_at, ends_at, poc_member_id, created_by_member_id)
values ('DRV-DPOLD', 'volunteer_management', 'Old drive', 'Old typed address', :'t', :'t'::timestamptz + interval '2 hours', 'PK-DP-VM', 'PK-DP-VMH');
set role authenticated;
select test.dp(1);
select test.expect_error($q$select api.set_drive_volunteers('DRV-DPOLD', true, 'North Sector')$q$, 'DRIVE_SITE_REQUIRED');
select test.expect_error($q$select api.link_place('drive', 'DRV-DPOLD', null)$q$, 'DRIVE_SITE_REQUIRED');
select test.dp(7);
select test.expect_error(format($q$select api.link_place('drive', 'DRV-DPOLD', %L)$q$, :'s1'), 'PLACE_LINK_NOT_AUTHORISED');
select test.dp(1);
select api.link_place('drive', 'DRV-DPOLD', :'s1');
select test.ok((api.set_drive_volunteers('DRV-DPOLD', true, 'North Sector') ->> 'ok')::boolean, 'with its site it can open to volunteers');

-- Coming drives follow the site.
select api.update_site(:'s1', 'By the red gate', 'PK-DP-POC', array['sat'], null, null, null, null);
select api.set_site_location(:'s1', 18.6, 73.9);
reset role;
select test.ok((select bool_and(location = 'Hidden Hall, By the red gate' and lat = 18.6 and lng = 73.9) from public.drives where drive_id in (:'d', :'d2', 'DRV-DPOLD')), 'a changed area and pin reach the coming drives');
select test.ok((select location from public.drives where drive_id = :'ev') = 'Town square', 'other drives keep theirs');

-- A paused site takes no new drives.
set role authenticated;
select test.dp(1);
select api.set_site_status(:'s1', 'paused', 'Repairs this month');
select test.dp(8);
select test.expect_error(format($q$select api.create_drive('volunteer_management', 'drive', 'POC drive', '', %L, %L, '', 5, null, %L)$q$, :'t', :'t'::timestamptz + interval '2 hours', :'s1'), 'PLACE_NOT_FOUND');
reset role;
