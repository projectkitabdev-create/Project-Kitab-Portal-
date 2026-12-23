-- Migration 20270105000600: who sees the Coming Soon page.
begin;
set role anon;
select test.ok(api.volunteer_coming_soon(), 'coming soon: a visitor sees it while sign-up is off');
select test.expect_error($q$select signup_open from public.volunteer_settings$q$, 'permission denied');
select test.expect_error($q$select count(*) from public.volunteers$q$, 'permission denied');
reset role;
update public.volunteer_settings set signup_open = true;
set role anon;
select test.ok(not api.volunteer_coming_soon(), 'coming soon: it goes away when sign-up opens');
reset role;
insert into auth.users (id, email) values ('97059709-0000-0000-0000-000000000001', 'soon1@example.org');
insert into public.volunteers (volunteer_id, auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, guidelines_version)
values ('VOL-SOON1', '97059709-0000-0000-0000-000000000001', 'Synthetic Volunteer', 'Pune', 'Aundh', 'friend', false, 'approved', 'not_needed', '2026-12');
update public.volunteer_settings set signup_open = false;
set role authenticated;
select test.ok(not api.volunteer_coming_soon(), 'coming soon: it stays away once there are volunteers');
reset role;
rollback;
