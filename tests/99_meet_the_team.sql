-- =============================================================================
-- Migration 9100: Meet the team (seats, Past team, versions, team photos, the two lines).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

insert into public.divisions (division_id, name) values ('mt_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('mt_div', 'mt_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('91009100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'mt' || n || '@example.org', now(), '{"provider":"google"}'
from generate_series(1, 7) n;
-- 1 Council, 2 Managing Trustee, 3 HR, 4-5 ordinary members, 6 inactive member, 7 department manager.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-MT-' || n, ('91009100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'mt' || n || '@example.org',
       case when n in (4, 5, 6) then 'regular_member' else 'appointed_role' end, case when n = 6 then 'inactive' else 'active' end,
       case when n in (4, 5, 6) then 'tier_1' end, 'mt_a'
from generate_series(1, 7) n;
insert into public.role_assignments (member_id, role_code) select 'PK-MT-' || n, 'regular_member' from generate_series(1, 7) n;
insert into public.role_assignments (member_id, role_code, department_id) values
  ('PK-MT-1', 'executive_council', null), ('PK-MT-2', 'managing_trustee', null), ('PK-MT-3', 'hr_admin', null),
  ('PK-MT-7', 'department_manager', 'mt_a');

create function pg_temp.as_member(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"91009100-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.seat(p_title text) returns text language sql as $$
  select seat_id from public.team_seats where title = p_title $$;

-- ================================================================ MANAGERS ==
select test.ok(app.is_team_manager('PK-MT-1') and app.is_team_manager('PK-MT-2') and app.is_team_manager('PK-MT-3'),
               'meet the team: the Council, the Trustee and HR manage the team');
select test.ok(not app.is_team_manager('PK-MT-4') and not app.is_team_manager('PK-MT-7'),
               'meet the team: an ordinary member and a department manager do not');

-- ============================================================== EMPTY TEAM ==
select pg_temp.as_member(4); set role authenticated;
select test.ok((api.meet_team() ->> 'version')::int = 0 and jsonb_array_length(api.meet_team() -> 'seats') = 0,
               'meet the team: a new team is empty at version 0');
select test.ok(not (api.meet_team() ->> 'toured')::boolean, 'meet the team: a member who has not toured is told so');
select test.ok(not (api.meet_team() ->> 'canManage')::boolean, 'meet the team: an ordinary member cannot manage');
select test.expect_error($q$select api.team_add_seat('council', 'Chair', 'PK-MT-4')$q$, 'TEAM_NOT_A_MANAGER');
select test.expect_error($q$select api.team_candidates()$q$, 'TEAM_NOT_A_MANAGER');
select test.expect_error($q$insert into public.team_seats (group_code, title) values ('council', 'Sneaky seat')$q$, 'permission denied');
reset role;

-- =================================================================== ADD ==
select pg_temp.as_member(1); set role authenticated;
select test.ok((api.meet_team() ->> 'canManage')::boolean, 'meet the team: the Council can manage');
select test.ok(jsonb_array_length(api.team_candidates()) = 6, 'meet the team: a manager can pick from every active member');
select test.ok((api.team_add_seat('council', 'Chair', 'PK-MT-1') ->> 'version')::int = 1, 'meet the team: an announced add is version 1');
select api.team_add_seat('council', 'Trustee', 'PK-MT-2');
select test.ok((api.team_add_seat('leads', 'Social Media lead', 'PK-MT-4', false) ->> 'version') is null,
               'meet the team: an unannounced add raises no version');
select test.expect_error($q$select api.team_add_seat('nowhere', 'Chair', 'PK-MT-1')$q$, 'TEAM_GROUP_INVALID');
select test.expect_error($q$select api.team_add_seat('leads', 'X', 'PK-MT-5')$q$, 'TEAM_TITLE_INVALID');
select test.expect_error($q$select api.team_add_seat('leads', 'Design lead', 'PK-MT-6')$q$, 'TEAM_MEMBER_NOT_ACTIVE');
select test.ok((select array_agg(position order by position) from public.team_seats where group_code = 'council') = array[1, 2],
               'meet the team: seats are added at the end of their group');
reset role;

-- ================================================================ TOURING ==
select pg_temp.as_member(5); set role authenticated;
select test.ok(jsonb_array_length(api.meet_team() -> 'seats') = 3 and (api.meet_team() ->> 'version')::int = 2,
               'meet the team: every member sees all seats and the version');
select test.ok(jsonb_array_length(api.meet_team() -> 'changes') = 0, 'meet the team: a member who never toured gets no change list');
select api.team_mark_seen(2);
select test.ok((api.meet_team() ->> 'toured')::boolean and (api.meet_team() ->> 'seenVersion')::int = 2,
               'meet the team: marking the tour seen records the version');
select test.expect_error($q$select api.team_mark_seen(9)$q$, 'TEAM_VERSION_INVALID');
select api.team_mark_seen(1);
select test.ok((api.meet_team() ->> 'seenVersion')::int = 2, 'meet the team: the seen version never goes backwards');
select test.ok((select count(*) = 0 from public.team_seen where member_id <> 'PK-MT-5'), 'meet the team: a member reads only their own seen record');
reset role;

-- =============================================================== REPLACE ==
select pg_temp.as_member(3); set role authenticated;
select test.ok((api.team_replace_holder(pg_temp.seat('Social Media lead'), 'PK-MT-5') ->> 'version')::int = 3,
               'meet the team: HR replaces a holder, announced as version 3');
select test.expect_error(format($q$select api.team_replace_holder(%L, 'PK-MT-5')$q$, pg_temp.seat('Social Media lead')), 'TEAM_SAME_HOLDER');
select test.expect_error($q$select api.team_replace_holder('TS-NONE', 'PK-MT-5')$q$, 'TEAM_SEAT_NOT_FOUND');
reset role;
select test.ok(exists (select 1 from public.team_past where member_id = 'PK-MT-4' and title = 'Social Media lead'),
               'meet the team: the replaced holder moves to the Past team');
select test.ok(exists (select 1 from public.audit_log where module = 'team' and event_type = 'team.holder_replaced'),
               'meet the team: a replacement is audited');

select pg_temp.as_member(5); set role authenticated;
select test.ok(jsonb_array_length(api.meet_team() -> 'changes') = 1
               and (api.meet_team() -> 'changes' -> 0 ->> 'kind') = 'replace'
               and (api.meet_team() -> 'changes' -> 0 ->> 'previousMemberId') = 'PK-MT-4',
               'meet the team: the next visit shows only the replacement');
select test.ok(jsonb_array_length(api.meet_team() -> 'past') = 1, 'meet the team: every member sees the Past team');
reset role;

-- =============================================== TITLE, ORDER AND REMOVE ==
select pg_temp.as_member(2); set role authenticated;
select test.ok((api.team_set_title(pg_temp.seat('Trustee'), 'Managing Trustee') ->> 'title') = 'Managing Trustee',
               'meet the team: the Trustee retitles a seat');
select api.team_reorder('council', array[pg_temp.seat('Managing Trustee'), pg_temp.seat('Chair')]);
select test.ok((select position from public.team_seats where title = 'Managing Trustee') = 1, 'meet the team: seats are reordered');
select test.expect_error(format($q$select api.team_reorder('council', array[%L])$q$, pg_temp.seat('Chair')), 'TEAM_ORDER_INVALID');
select test.ok((api.team_remove_past((select past_id from public.team_past limit 1)) ->> 'ok')::boolean,
               'meet the team: a manager removes a Past team entry');
select test.ok((api.team_remove_seat(pg_temp.seat('Social Media lead')) ->> 'ok')::boolean, 'meet the team: a manager removes a seat');
reset role;
select pg_temp.as_member(7); set role authenticated;
select test.expect_error(format($q$select api.team_remove_seat(%L)$q$, pg_temp.seat('Chair')), 'TEAM_NOT_A_MANAGER');
select test.expect_error(format($q$select api.team_set_title(%L, 'Head')$q$, pg_temp.seat('Chair')), 'TEAM_NOT_A_MANAGER');
reset role;

-- ============================================================ OPEN SEATS ==
update public.members set status = 'inactive' where member_id = 'PK-MT-2';
select pg_temp.as_member(5); set role authenticated;
select test.ok((select bool_or((s ->> 'open')::boolean and s ->> 'memberId' is null)
                  from jsonb_array_elements(api.meet_team() -> 'seats') s where s ->> 'title' = 'Managing Trustee'),
               'meet the team: a deactivated holder leaves the seat open');
reset role;
update public.members set status = 'active' where member_id = 'PK-MT-2';

-- ================================================================ LINES ==
select pg_temp.as_member(1); set role authenticated;
select api.set_team_lines('Budgets and partners', 'I collect old maps.');
select test.ok((api.meet_team() -> 'mine' ->> 'ask') = 'Budgets and partners', 'meet the team: a member writes their own lines');
select test.expect_error($q$select api.set_team_lines(repeat('a', 81), null)$q$, 'TEAM_ASK_TOO_LONG');
select test.expect_error($q$select api.set_team_lines(null, repeat('a', 121))$q$, 'TEAM_ABOUT_TOO_LONG');
reset role;
select pg_temp.as_member(5); set role authenticated;
select test.ok((select s ->> 'about' from jsonb_array_elements(api.meet_team() -> 'seats') s where s ->> 'memberId' = 'PK-MT-1') = 'I collect old maps.',
               'meet the team: other members see a holder''s lines');
select test.expect_error($q$select api.team_clear_lines('PK-MT-1')$q$, 'TEAM_NOT_A_MANAGER');
reset role;
select pg_temp.as_member(3); set role authenticated;
select api.team_clear_lines('PK-MT-1');
reset role;
select test.ok((select team_ask is null and team_about is null from public.member_cards where member_id = 'PK-MT-1'),
               'meet the team: HR clears a member''s lines');

-- ================================================================ PHOTOS ==
\set tp1 'PK-MT-1/0b1c2d3e-0000-4000-8000-000000000101.jpg'
\set tp2 'PK-MT-1/0b1c2d3e-0000-4000-8000-000000000102.jpg'
select pg_temp.as_member(4); set role authenticated;
select test.expect_error($q$insert into storage.objects (bucket_id, name) values ('team-photos', 'PK-MT-1/0b1c2d3e-0000-4000-8000-000000000199.jpg')$q$,
                         'row-level security');
reset role;
select pg_temp.as_member(3); set role authenticated;
insert into storage.objects (bucket_id, name) values ('team-photos', :'tp1');
select test.expect_error($q$select api.team_set_photo('PK-MT-1', 'PK-MT-4/0b1c2d3e-0000-4000-8000-000000000101.jpg')$q$, 'PHOTO_PATH_INVALID');
select test.expect_error($q$select api.team_set_photo('PK-MT-1', 'PK-MT-1/0b1c2d3e-0000-4000-8000-000000000150.jpg')$q$, 'PHOTO_NOT_UPLOADED');
select test.ok((api.team_set_photo('PK-MT-1', :'tp1') ->> 'previousPath') is null, 'meet the team: HR sets a team photo');
insert into storage.objects (bucket_id, name) values ('team-photos', :'tp2');
select test.ok((api.team_set_photo('PK-MT-1', :'tp2') ->> 'previousPath') = :'tp1', 'meet the team: a new photo returns the old one to delete');
reset role;
select pg_temp.as_member(5); set role authenticated;
select test.ok((select count(*) from storage.objects where bucket_id = 'team-photos') = 2, 'meet the team: every member can read team photos');
select test.ok((select s ->> 'photoPath' from jsonb_array_elements(api.meet_team() -> 'seats') s where s ->> 'memberId' = 'PK-MT-1') = :'tp2',
               'meet the team: the page gets the holder''s team photo');
delete from storage.objects where bucket_id = 'team-photos';
reset role;
select test.ok((select count(*) from storage.objects where bucket_id = 'team-photos') = 2, 'meet the team: a member cannot delete team photos');
select test.ok(not exists (select 1 from public.member_cards where photo_path like 'PK-MT-1/%'),
               'meet the team: a member''s card photo is untouched');

-- ========================================================== NOT A MEMBER ==
select set_config('request.jwt.claims', '{"sub":"91009100-0000-0000-0000-000000000006"}', false); set role authenticated;
select test.expect_error($q$select api.meet_team()$q$, 'NOT_AN_ACTIVE_MEMBER');
select test.ok((select count(*) from public.team_seats) = 0, 'meet the team: an inactive member reads no seats');
reset role;
