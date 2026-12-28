-- =============================================================================
-- Meet the team on the public website (migration 20270127000100): who is on it, and what it never says.
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
insert into public.divisions (division_id, name) values ('tw_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('tw_div', 'tw_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97029801-0000-0000-0000-00000000000' || n)::uuid, 'tw' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 5) n;
-- 1 Council. 2 two seats. 3 invited, one seat. 4 a seat, no photo. 5 a photo, no seat.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-TW-' || n, case when n <> 3 then ('97029801-0000-0000-0000-00000000000' || n)::uuid end, 'Synth' || n || ' Middle Surname' || n, 'tw' || n || '@example.org',
       case when n = 1 then 'appointed_role' else 'regular_member' end, case when n = 3 then 'invited' else 'active' end,
       case when n in (2, 4, 5) then 'tier_1' end, case when n <> 3 then 'tw_a' end from generate_series(1, 5) n;
insert into public.role_assignments (member_id, role_code) values ('PK-TW-1', 'regular_member'), ('PK-TW-2', 'regular_member'), ('PK-TW-1', 'executive_council');

create function pg_temp.who(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '' else '{"sub":"97029801-0000-0000-0000-00000000000' || n || '"}' end, false) $$;
create function pg_temp.names() returns text language sql as $$
  select string_agg(p ->> 'name', '|' order by o) from jsonb_array_elements(api.team_for_website() -> 'people') with ordinality x(p, o) $$;

select pg_temp.who(0); set role anon;
select test.ok(api.team_for_website() = '{"people": []}'::jsonb, 'team for website: nobody yet');
reset role;
select pg_temp.who(1); set role authenticated;
select api.team_add_seat('leads', 'Design lead', 'PK-TW-3');
select api.team_add_seat('council', 'Chair', 'PK-TW-2');
select api.team_add_seat('leads', 'Events lead', 'PK-TW-2');
select api.team_add_seat('leads', 'Volunteer lead', 'PK-TW-4');
reset role;
insert into public.team_photos (member_id, photo_path) select 'PK-TW-' || n, 'PK-TW-' || n || '/00000000-0000-0000-0000-00000000000' || n || '.jpg' from unnest(array[2, 3, 5]) n;
select pg_temp.who(2); set role authenticated;
select api.set_team_lines('How decisions get made', 'Reads a book a week.');
reset role;

select pg_temp.who(0); set role anon;
select test.ok(pg_temp.names() = 'Synth2 Middle Surname2|Synth3 Middle Surname3', 'team for website: full names of seat holders with a photo, in page order, once each');
select test.ok(api.team_for_website() -> 'people' -> 0 ->> 'title' = 'Chair, Events lead', 'team for website: two seats share one entry');
select test.ok((select bool_and((select array_agg(k order by k) from jsonb_object_keys(p) k) = array['face', 'id', 'name', 'photoPath', 'title'])
                  from jsonb_array_elements(api.team_for_website() -> 'people') p)
               and api.team_for_website()::text not like '%book a week%' and api.team_for_website()::text not like '%decisions%'
               and api.team_for_website()::text not like '%@%', 'team for website: nothing but name, role and photo');
select test.ok(api.team_for_volunteers()::text not like '%Surname%', 'team for website: the volunteer portal''s public page still has first names only');
select test.expect_error($q$select display_name from public.members$q$, 'permission denied');
reset role;
delete from public.team_photos where member_id = 'PK-TW-2';
update public.members set status = 'inactive' where member_id = 'PK-TW-3';
select pg_temp.who(0); set role anon;
select test.ok(api.team_for_website() -> 'people' = '[]'::jsonb, 'team for website: removing the photo or the member takes them off');
reset role;
