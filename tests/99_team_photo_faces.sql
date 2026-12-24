-- =============================================================================
-- Where the face is in a team photo (migration 20270107000200).
-- SYNTHETIC identities only. Runs in its own fresh database (tests/run_local.sh).
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1
insert into public.divisions (division_id, name) values ('tf_div', 'Synthetic division');
insert into public.departments (division_id, department_id, name, status) values ('tf_div', 'tf_a', 'Department A', 'active');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select ('97029702-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'tf' || n || '@example.org', now(), '{"provider":"google"}' from generate_series(1, 3) n;
-- 1 Council (a manager), 2 seat holder, 3 a photo but no seat.
insert into public.members (member_id, auth_user_id, display_name, email_lower, member_type, status, tier, primary_department_id)
select 'PK-TF-' || n, ('97029702-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'Synthetic ' || n, 'tf' || n || '@example.org',
       case when n = 1 then 'appointed_role' else 'regular_member' end, 'active', case when n > 1 then 'tier_1' end, 'tf_a' from generate_series(1, 3) n;
insert into public.role_assignments (member_id, role_code) select 'PK-TF-' || n, 'regular_member' from generate_series(1, 3) n;
insert into public.role_assignments (member_id, role_code) values ('PK-TF-1', 'executive_council');
insert into public.team_seats (group_code, title, holder_member_id, position) values ('leads', 'Design lead', 'PK-TF-2', 1);
insert into public.team_photos (member_id, photo_path) values ('PK-TF-2', 'PK-TF-2/a.jpg'), ('PK-TF-3', 'PK-TF-3/a.jpg');
create function pg_temp.who(n int) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"97029702-0000-0000-0000-0000000000' || lpad(n::text, 2, '0') || '"}', false) $$;
create function pg_temp.face() returns jsonb language sql as $$ select api.team_for_volunteers() -> 'people' -> 0 -> 'face' $$;

-- ============================================================ NOT A MANAGER ==
select pg_temp.who(2); set role authenticated;
select test.expect_error($q$select api.team_faces_due()$q$, 'TEAM_NOT_A_MANAGER');
select test.expect_error($q$select api.team_set_face('PK-TF-2/a.jpg', 0.5, 0.5, 0.3)$q$, 'TEAM_NOT_A_MANAGER');
select test.expect_error($q$update public.team_photos set face_size = 0.3$q$, 'permission denied');
reset role;
select set_config('request.jwt.claims', '', false); set role anon;
select test.expect_error($q$select api.team_set_face('PK-TF-2/a.jpg', 0.5, 0.5, 0.3)$q$, 'permission denied');
reset role;

-- ================================================================ A MANAGER ==
select pg_temp.who(1); set role authenticated;
select test.ok(api.team_faces_due() = '["PK-TF-2/a.jpg"]'::jsonb, 'team faces: a seat holder''s new photo is due, one without a seat is not');
select test.ok(pg_temp.face() = 'null'::jsonb, 'team faces: no position until a browser has looked');
select test.expect_error($q$select api.team_set_face('PK-TF-2/a.jpg', 0.5, null, 0.3)$q$, 'TEAM_FACE_INVALID');
select test.expect_error($q$select api.team_set_face('PK-TF-2/a.jpg', 1.5, 0.5, 0.3)$q$, 'TEAM_FACE_INVALID');
select test.expect_error($q$select api.team_set_face('PK-TF-2/a.jpg', 0.5, 0.5, 0)$q$, 'TEAM_FACE_INVALID');
select test.ok((api.team_set_face('PK-TF-2/a.jpg', 0.612, 0.4, 0.25) ->> 'saved')::boolean, 'team faces: a manager''s browser saves the position');
select test.ok(pg_temp.face() = '{"x": 0.612, "y": 0.400, "size": 0.250}'::jsonb, 'team faces: the volunteer portal reads it');
select test.ok(api.team_faces_due() = '[]'::jsonb, 'team faces: a photo is looked at once');
select test.ok(not (api.team_set_face('PK-TF-2/old.jpg', 0.1, 0.1, 0.1) ->> 'saved')::boolean and pg_temp.face() ->> 'x' = '0.612',
               'team faces: an answer about a replaced photo changes nothing');
select api.team_set_face('PK-TF-2/a.jpg');
select test.ok(pg_temp.face() = 'null'::jsonb and api.team_faces_due() = '[]'::jsonb, 'team faces: "no face found" is remembered too');
select api.team_set_face('PK-TF-2/a.jpg', 0.612, 0.4, 0.25);
reset role;

-- ================================================================ NEW PHOTO ==
update public.team_photos set photo_path = 'PK-TF-2/b.jpg' where member_id = 'PK-TF-2';
select pg_temp.who(1); set role authenticated;
select test.ok(pg_temp.face() = 'null'::jsonb and api.team_faces_due() = '["PK-TF-2/b.jpg"]'::jsonb, 'team faces: a new photo starts again');
reset role;
