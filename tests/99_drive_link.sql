-- The shareable drive link: what someone who is not signed in can learn. SYNTHETIC identities only.
\set ON_ERROR_STOP 1
\set QUIET 1
insert into public.divisions (division_id, name) values ('integrated_operations', 'Integrated Operations') on conflict do nothing;
insert into public.departments (division_id, department_id, name, status) values ('integrated_operations', 'volunteer_management', 'Volunteer Management', 'active') on conflict do nothing;
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
  ('97119711-0000-0000-0000-000000000001', 'dl1@example.org', now(), '{"provider":"google"}'), ('97119711-0000-0000-0000-000000000002', 'dl2@example.org', now(), '{"provider":"google"}');
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, primary_department_id)
values ('PK-DL-HEAD', '97119711-0000-0000-0000-000000000001', 'Synthetic Head', 'dl1@example.org', 'appointed_role', 'active', 'volunteer_management');
insert into public.member_departments (member_id, department_id) values ('PK-DL-HEAD', 'volunteer_management');
insert into public.role_assignments (member_id, role_code) values ('PK-DL-HEAD', 'regular_member');
insert into public.role_assignments (member_id, role_code, department_id) values ('PK-DL-HEAD', 'department_manager', 'volunteer_management');
insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, guidelines_version)
values ('VOL-DL2', '97119711-0000-0000-0000-000000000002', 'Synthetic Volunteer', 'Pune', 'Aundh', 'friend', false, 'approved', 'not_needed', '2026-12');
insert into public.volunteer_private (volunteer_id, email_lower, phone) values ('VOL-DL2', 'dl2@example.org', '+919876543210');

-- 20:00 UTC is already the next day in India.
select date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' + interval '5 days 20 hours' as t, test.ready_site('12 Secret Lane', 'Aundh', 'PK-DL-HEAD') as s \gset
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"97119711-0000-0000-0000-000000000001"}', false);
select api.create_drive('volunteer_management', 'drive', 'Reading at Secret School', '', :'t', :'t'::timestamptz + interval '2 hours', 'Ring the side bell.', 2, 'PK-DL-HEAD', :'s') ->> 'driveId' as d \gset
select api.set_drive_volunteers(:'d', true, 'Aundh, Pune');

set role anon;
select set_config('request.jwt.claims', '', false);
select api.drive_preview(:'d') as p \gset
select test.ok(:'p'::jsonb = jsonb_build_object('state', 'open', 'kind', 'drive', 'area', 'Aundh, Pune', 'on', (:'t'::timestamptz at time zone 'Asia/Kolkata')::date, 'placesLeft', 2, 'signupOpen', false),
               'drive link: a visitor sees the date in India, the area and the places left, and nothing else');
select test.ok(:'p' !~* 'secret|bell|synthetic|PK-|lat', 'drive link: no title, address, details or person');
select test.ok(api.drive_preview('DRV-NOPE') = '{"state": "gone"}' and api.drive_preview(null) = '{"state": "gone"}', 'drive link: an unknown link says nothing');
select test.expect_error('select * from public.drives', 'permission denied');

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"97119711-0000-0000-0000-000000000002"}', false);
select api.volunteer_join_drive(:'d');
select test.ok((api.drive_preview(:'d') ->> 'placesLeft')::int = 1, 'drive link: a taken place is counted');
reset role;
update public.volunteer_settings set signup_open = true;
update public.drives set kind = 'event', list_locked_at = now() where drive_id = :'d';
set role anon;
select test.ok(api.drive_preview(:'d') @> '{"placesLeft": 0, "signupOpen": true}', 'drive link: an event with a locked list has no places, and sign-up shows as open');
reset role;
update public.drives set list_locked_at = null, starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' where drive_id = :'d';
select test.ok(api.drive_preview(:'d') ->> 'state' = 'over', 'drive link: a past drive is over');
update public.drives set status = 'cancelled', cancel_reason = 'Secret reason' where drive_id = :'d';
select test.ok(api.drive_preview(:'d') ->> 'state' = 'cancelled' and api.drive_preview(:'d')::text !~ 'Secret', 'drive link: a cancelled drive says so, not why');
update public.drives set volunteers_welcome = false where drive_id = :'d';
select test.ok(api.drive_preview(:'d') = '{"state": "gone"}', 'drive link: a drive for members only is not shown');
