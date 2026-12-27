-- =============================================================================
-- Meet the team: invited members can hold a seat (migration 20270122000100).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
grant select on storage.objects to anon;

insert into public.divisions (division_id, name) values ('ti_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('ti_div', 'ti_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97029702-0000-0000-0000-00000000000' || n)::uuid, 'ti' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 2) n;
-- 1 Council, 2 ordinary member, 3 invited, 4 inactive and never signed in.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id) values
  ('PK-TI-1', '97029702-0000-0000-0000-000000000001', 'Synth1 Surname', 'ti1@example.org', 'appointed_role', 'active', null, 'ti_a'),
  ('PK-TI-2', '97029702-0000-0000-0000-000000000002', 'Synth2 Surname', 'ti2@example.org', 'regular_member', 'active', 'tier_1', 'ti_a'),
  ('PK-TI-3', null, 'Synth3 Surname', 'ti3@example.org', 'regular_member', 'invited', null, null),
  ('PK-TI-4', null, 'Synth4 Surname', 'ti4@example.org', 'regular_member', 'inactive', null, null);
insert into public.role_assignments (member_id, role_code) values
  ('PK-TI-1', 'regular_member'), ('PK-TI-2', 'regular_member'), ('PK-TI-1', 'executive_council');
insert into storage.objects (bucket_id, name) values ('team-photos', 'PK-TI-3/00000000-0000-0000-0000-000000000003.jpg');

create function pg_temp.who(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '' else '{"sub":"97029702-0000-0000-0000-00000000000' || n || '"}' end, false) $$;

-- =============================================================== SEATING ==
select pg_temp.who(2); set role authenticated;
select test.expect_error($q$select api.team_add_seat('council', 'Treasurer', 'PK-TI-3')$q$, 'TEAM_NOT_A_MANAGER');
reset role;
select pg_temp.who(1); set role authenticated;
select test.ok((select string_agg(c ->> 'memberId' || ':' || (c ->> 'invited'), ' ' order by c ->> 'memberId') from jsonb_array_elements(api.team_candidates()) c)
               = 'PK-TI-1:false PK-TI-2:false PK-TI-3:true', 'team invited: the picker lists invited people and marks them; inactive ones stay out');
select test.expect_error($q$select api.team_add_seat('council', 'Treasurer', 'PK-TI-4')$q$, 'TEAM_MEMBER_NOT_ACTIVE');
select api.team_add_seat('council', 'Treasurer', 'PK-TI-3');
select api.team_set_photo('PK-TI-3', 'PK-TI-3/00000000-0000-0000-0000-000000000003.jpg');
reset role;

-- =============================================================== SHOWING ==
select pg_temp.who(2); set role authenticated;
select test.ok(api.meet_team() -> 'seats' -> 0 ->> 'name' = 'Synth3 Surname' and not (api.meet_team() -> 'seats' -> 0 ->> 'open')::boolean,
               'team invited: members see the invited holder, not an open seat');
reset role;
select pg_temp.who(0); set role anon;
select test.ok(api.team_for_volunteers() -> 'people' -> 0 ->> 'name' = 'Synth3' and api.team_for_volunteers()::text not like '%Surname%',
               'team invited: the public page shows their first name only');
select test.ok((select count(*) from storage.objects where bucket_id = 'team-photos') = 1, 'team invited: and their photo opens');
reset role;
select test.ok((select status = 'invited' and auth_user_id is null from public.members where member_id = 'PK-TI-3')
               and not exists (select 1 from public.role_assignments where member_id = 'PK-TI-3'),
               'team invited: a seat gives no account and no role');

-- ============================================================= CANCELLED ==
update public.members set status = 'inactive' where member_id = 'PK-TI-3';
select pg_temp.who(0); set role anon;
select test.ok(api.team_for_volunteers() -> 'people' = '[]'::jsonb and (select count(*) from storage.objects where bucket_id = 'team-photos') = 0,
               'team invited: a cancelled invitation takes them off the public page');
reset role;
select pg_temp.who(2); set role authenticated;
select test.ok((api.meet_team() -> 'seats' -> 0 ->> 'open')::boolean, 'team invited: and leaves the seat open for members');
reset role;
