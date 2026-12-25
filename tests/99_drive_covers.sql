-- A drive's photo: who may set it, who sees it. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1
grant select on storage.objects to anon;  -- as on the live service: the row rules decide
insert into public.divisions (division_id, name) values ('programs_education', 'Programs and Education'), ('campaigns', 'Campaigns'), ('integrated_operations', 'Integrated Operations'),
  ('executive_council', 'Executive Council'), ('human_resources', 'Human Resources') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('programs_education', 'volunteer_management', 'Volunteer Management', 'active'), ('programs_education', 'curriculum_development', 'Curriculum Development', 'active'),
  ('campaigns', 'campaigns', 'Campaigns Department', 'active'), ('integrated_operations', 'integrated_operations', 'Integrated Operations', 'active'),
  ('executive_council', 'executive_council', 'Executive Council', 'active'), ('human_resources', 'human_resources', 'Human Resources', 'active') on conflict do nothing;
update public.departments set division_id = 'programs_education' where department_id = 'volunteer_management';
create temp table who (n int, code text, dept text);
insert into who values (1, 'VM', 'volunteer_management'), (2, 'CD', 'curriculum_development'), (3, 'CAM', 'campaigns'), (4, 'IO', 'integrated_operations'), (5, 'EC', 'executive_council'), (6, 'HR', 'human_resources');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) select ('97129712-0000-0000-0000-00000000000' || n)::uuid, 'dc' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 9) n;
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, primary_department_id)
  select 'PK-DC-' || code, ('97129712-0000-0000-0000-00000000000' || n)::uuid, 'Synthetic ' || code, 'dc' || n || '@example.org', 'appointed_role', 'active', dept from who;
insert into public.member_departments (member_id, department_id) select 'PK-DC-' || code, dept from who;
insert into public.role_assignments (member_id, role_code) select 'PK-DC-' || code, 'regular_member' from who;
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-DC-VM', 'department_manager', 'volunteer_management');
insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, guidelines_version) values
  ('VOL-DC7', '97129712-0000-0000-0000-000000000007', 'Synthetic Volunteer', 'Pune', 'Aundh', 'friend', false, 'approved', 'not_needed', '2026-12'),
  ('VOL-DC8', '97129712-0000-0000-0000-000000000008', 'Synthetic Declined', 'Pune', 'Aundh', 'friend', false, 'declined', 'not_needed', '2026-12');
select date_trunc('hour', now()) + interval '5 days' as t, test.ready_site('12 Synthetic Lane', 'Aundh', 'PK-DC-VM') as s \gset
create or replace function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"97129712-0000-0000-0000-00000000000' || n || '"}', false) $$;

set role authenticated;
select pg_temp.be(1);
select api.create_drive('volunteer_management', 'drive', 'Reading circle', '', :'t', :'t'::timestamptz + interval '2 hours', 'Synthetic.', 5, 'PK-DC-VM', :'s') ->> 'driveId' as d \gset
select api.set_drive_volunteers(:'d', true, 'Aundh, Pune');
select :'d' || '/00000000-0000-0000-0000-00000000000a.webp' as a, :'d' || '/00000000-0000-0000-0000-00000000000b.webp' as b \gset

-- Who may
select test.ok(api.can_set_drive_cover(), 'drive photo: Volunteer Management may set it');
select pg_temp.be(2); select test.ok(api.can_set_drive_cover(), 'drive photo: any Programs and Education member may, without a role');
select pg_temp.be(3); select test.ok(api.can_set_drive_cover(), 'drive photo: any Campaigns member may');
select pg_temp.be(4); select test.ok(api.can_set_drive_cover(), 'drive photo: any Integrated Operations member may');
select pg_temp.be(5); select test.ok(api.can_set_drive_cover(), 'drive photo: any Executive Council member may');
select pg_temp.be(6); select test.ok(not api.can_set_drive_cover(), 'drive photo: another department may not');
select test.expect_error(format('select api.set_drive_cover(%L, null)', :'d'), 'DRIVE_COVER_NOT_AUTHORISED');
select test.expect_error(format('insert into storage.objects (bucket_id, name) values (''drive-covers'', %L)', :'a'), 'row-level security');
select pg_temp.be(7); select test.ok(not api.can_set_drive_cover(), 'drive photo: a volunteer may not');
select test.expect_error(format('select api.set_drive_cover(%L, null)', :'d'), 'NOT_AN_ACTIVE_MEMBER');
select test.expect_error(format('insert into storage.objects (bucket_id, name) values (''drive-covers'', %L)', :'a'), 'row-level security');

-- Setting it
select pg_temp.be(3);
select test.expect_error(format('select api.set_drive_cover(%L, %L)', :'d', :'a'), 'PHOTO_NOT_UPLOADED');
select test.expect_error($$insert into storage.objects (bucket_id, name) values ('drive-covers', 'DRV-NOPE/00000000-0000-0000-0000-00000000000a.webp')$$, 'row-level security');
insert into storage.objects (bucket_id, name) values ('drive-covers', :'a'), ('drive-covers', :'b');
select test.expect_error(format('select api.set_drive_cover(%L, %L)', :'d', 'other/00000000-0000-0000-0000-00000000000a.webp'), 'PHOTO_PATH_INVALID');
select test.expect_error(format('select api.set_drive_cover(%L, %L)', :'d', replace(:'a', '.webp', '.jpg')), 'PHOTO_PATH_INVALID');
select test.expect_error(format('select api.set_drive_cover(''DRV-NOPE'', %L)', :'a'), 'DRIVE_NOT_FOUND');
select test.ok(api.set_drive_cover(:'d', :'a') ->> 'previousPath' is null, 'drive photo: the first one replaces nothing');
select test.ok((select cover_path from public.drives where drive_id = :'d') = :'a', 'drive photo: members read it with the drive');
select test.ok(api.set_drive_cover(:'d', :'a') ->> 'previousPath' is null, 'drive photo: saving the same photo twice never asks to delete it');

-- Who sees it
select pg_temp.be(6); select test.ok((select count(*) from storage.objects where bucket_id = 'drive-covers') = 2, 'drive photo: any member sees the photos');
select pg_temp.be(7);
select test.ok((select array_agg(name) from storage.objects where bucket_id = 'drive-covers') = array[:'a'], 'drive photo: a volunteer sees the photo in use, not a spare file');
select test.ok(api.volunteer_drives() -> 'drives' -> 0 ->> 'cover' = :'a', 'drive photo: it comes with the volunteer''s drives');
select test.ok(api.drive_preview(:'d')::text !~ 'webp|cover', 'drive photo: the public link never has it');
select pg_temp.be(8); select test.ok((select count(*) from storage.objects where bucket_id = 'drive-covers') = 0, 'drive photo: someone who was declined does not see it');
select pg_temp.be(9); select test.ok((select count(*) from storage.objects where bucket_id = 'drive-covers') = 0, 'drive photo: a signed-in stranger does not see it');
set role anon; select set_config('request.jwt.claims', '', false);
select test.expect_error('select api.can_set_drive_cover()', 'permission denied');
select test.ok((select count(*) from storage.objects where bucket_id = 'drive-covers') = 0, 'drive photo: a visitor does not see it');
reset role;
update public.drives set volunteers_welcome = false where drive_id = :'d';
set role authenticated; select pg_temp.be(7);
select test.ok((select count(*) from storage.objects where bucket_id = 'drive-covers') = 0, 'drive photo: a drive closed to volunteers hides it');

-- Replacing and deleting
select pg_temp.be(4);
delete from storage.objects where bucket_id = 'drive-covers' and name = :'a';
select test.ok(exists (select 1 from storage.objects where name = :'a'), 'drive photo: the one in use cannot be deleted');
select test.ok(api.set_drive_cover(:'d', :'b') ->> 'previousPath' = :'a', 'drive photo: replacing names the old file');
select pg_temp.be(6); delete from storage.objects where bucket_id = 'drive-covers' and name = :'a';
select test.ok(exists (select 1 from storage.objects where name = :'a'), 'drive photo: another department cannot delete files');
select pg_temp.be(4); delete from storage.objects where bucket_id = 'drive-covers' and name = :'a';
select test.ok(not exists (select 1 from storage.objects where name = :'a'), 'drive photo: the replaced file can be deleted');
select test.ok(api.set_drive_cover(:'d', null) ->> 'previousPath' = :'b', 'drive photo: removing it names the file');
select test.ok((select cover_path is null from public.drives where drive_id = :'d'), 'drive photo: it can be removed');
reset role;
select test.ok((select count(*) from public.audit_log where event_type in ('drives.cover_set', 'drives.cover_removed')) = 3, 'drive photo: each change is recorded once');
