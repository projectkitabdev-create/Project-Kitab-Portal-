-- =============================================================================
-- Meet the team on the volunteer portal (migration 20270107000100): who sees whom.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
-- Supabase lets signed-out visitors ask for files; the policies decide.
grant select on storage.objects to anon;

insert into public.divisions (division_id, name) values ('tv_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('tv_div', 'tv_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97019701-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'tv' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 8) n;
-- 1 Council, 2-4 seat holders, 5 no seat. 6 approved volunteer, 7 waiting volunteer, 8 a stranger.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-TV-' || n, ('97019701-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synth' || n || ' Surname', 'tv' || n || '@example.org',
       case when n = 1 then 'appointed_role' else 'regular_member' end, 'active', case when n > 1 then 'tier_1' end, 'tv_a' from generate_series(1, 5) n;
insert into public.role_assignments (member_id, role_code) select 'PK-TV-' || n, 'regular_member' from generate_series(1, 5) n;
insert into public.role_assignments (member_id, role_code) values ('PK-TV-1', 'executive_council');
insert into public.volunteers (auth_user_id, display_name, city, area, heard_from, is_minor, status, consent_status, guidelines_version)
select ('97019701-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic Volunteer', 'Pune', 'Aundh', 'friend', false,
       case when n = 6 then 'approved' else 'waiting' end, 'not_needed', '1' from generate_series(6, 7) n;

create function pg_temp.who(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '' else '{"sub":"97019701-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}' end, false) $$;
create function pg_temp.names() returns text language sql as $$
  select string_agg(p ->> 'name', '|' order by o) from jsonb_array_elements(api.team_for_volunteers() -> 'people') with ordinality x(p, o) $$;
create function pg_temp.files() returns int language sql as $$ select count(*)::int from storage.objects where bucket_id = 'team-photos' $$;

select pg_temp.who(1); set role authenticated;
select api.team_add_seat('leads', 'Design lead', 'PK-TV-3');
select api.team_add_seat('council', 'Chair', 'PK-TV-2');
select api.team_add_seat('leads', 'Volunteer lead', 'PK-TV-4');
select api.team_add_seat('leads', 'Events lead', 'PK-TV-2');
reset role;
insert into storage.objects (bucket_id, name) select 'team-photos', 'PK-TV-' || n || '/00000000-0000-0000-0000-00000000000' || n || '.jpg' from generate_series(2, 5) n;

-- ========================================================== NO PHOTOS YET ==
select pg_temp.who(0); set role anon;
select test.ok(api.team_for_volunteers() = '{"full": false, "people": []}'::jsonb, 'team for volunteers: the public sees nobody without a team photo');
select test.ok(pg_temp.files() = 0, 'team for volunteers: a file that is nobody''s current photo stays closed');
select test.expect_error($q$select api.meet_team()$q$, 'permission denied');
select test.expect_error($q$select * from public.team_photos$q$, 'permission denied');
reset role;
-- 2 and 3 hold seats; 5 has a photo but no seat; 4 holds a seat with no photo.
insert into public.team_photos (member_id, photo_path) select 'PK-TV-' || n, 'PK-TV-' || n || '/00000000-0000-0000-0000-00000000000' || n || '.jpg' from unnest(array[2, 3, 5]) n;
select pg_temp.who(2); set role authenticated;
select api.set_team_lines('How decisions get made', 'Reads a book a week.');
reset role;

-- ================================================================== PUBLIC ==
select pg_temp.who(0); set role anon;
select test.ok(pg_temp.names() = 'Synth2|Synth3', 'team for volunteers: the public sees first names of seat holders with a photo, in page order, once each');
select test.ok(api.team_for_volunteers() -> 'people' -> 0 ->> 'title' = 'Chair, Events lead', 'team for volunteers: two seats share one tile');
select test.ok(api.team_for_volunteers() -> 'people' -> 0 ->> 'ask' is null and api.team_for_volunteers()::text not like '%Surname%' and api.team_for_volunteers()::text not like '%book a week%',
               'team for volunteers: no surname and no lines on the public page');
select test.ok(pg_temp.files() = 2, 'team for volunteers: the public opens only current photos of seat holders');
reset role;
select pg_temp.who(8); set role authenticated;
select test.ok(pg_temp.names() = 'Synth2|Synth3' and pg_temp.files() = 2, 'team for volunteers: a signed-in stranger sees what the public sees');
reset role;
select pg_temp.who(7); set role authenticated;
select test.ok(pg_temp.names() = 'Synth2|Synth3', 'team for volunteers: so does a volunteer who is not approved yet');
reset role;

-- ===================================================== APPROVED VOLUNTEERS ==
select pg_temp.who(6); set role authenticated;
select test.ok(pg_temp.names() = 'Synth2 Surname|Synth3 Surname|Synth4 Surname', 'team for volunteers: an approved volunteer sees every seat holder, photo or not');
select test.ok(api.team_for_volunteers() -> 'people' -> 0 ->> 'ask' = 'How decisions get made' and api.team_for_volunteers()::text not like '%book a week%',
               'team for volunteers: with "Ask me about", never "Something about me"');
select test.ok(pg_temp.files() = 2, 'team for volunteers: and only seat holders'' photos');
select test.expect_error($q$select api.meet_team()$q$, 'NOT_AN_ACTIVE_MEMBER');
select test.ok((select count(*) from public.team_seats) = 0, 'team for volunteers: the member portal''s own list stays closed to them');
reset role;
select pg_temp.who(5); set role authenticated;
select test.ok(pg_temp.names() like '%Synth4 Surname', 'team for volunteers: a member in the preview sees the whole team');
reset role;

-- ================================================================= LEAVING ==
select pg_temp.who(1); set role authenticated;
select api.team_clear_photo('PK-TV-3');
reset role;
select pg_temp.who(0); set role anon;
select test.ok(pg_temp.names() = 'Synth2' and pg_temp.files() = 1, 'team for volunteers: removing the photo takes the person off the public page');
reset role;
update public.members set status = 'inactive' where member_id = 'PK-TV-2';
select pg_temp.who(0); set role anon;
select test.ok(pg_temp.names() is null and pg_temp.files() = 0, 'team for volunteers: someone who left is not shown');
reset role;
