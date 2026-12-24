-- =============================================================================
-- Team photos are shown zoomed in a little, with the face in the middle (owner, 24 Dec 2026;
-- spec docs/departments/meet-the-team.md, Faces).
--
-- A manager's own browser finds where the face is and saves only that: the centre and size, as
-- fractions of the square photo. It does not recognise anyone, and no photo goes to another service.
-- face_checked_at with no position means the photo was looked at and no face was found.
-- =============================================================================
alter table public.team_photos
  add column face_x          numeric(4,3) check (face_x between 0 and 1),
  add column face_y          numeric(4,3) check (face_y between 0 and 1),
  add column face_size       numeric(4,3) check (face_size > 0 and face_size <= 1),
  add column face_checked_at timestamptz,
  add constraint team_photos_face_whole check (num_nulls(face_x, face_y, face_size) in (0, 3));

-- A new photo starts again: the old position belongs to the old picture.
create or replace function app.team_photo_replaced()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.face_x := null; new.face_y := null; new.face_size := null; new.face_checked_at := null;
  return new;
end $$;
revoke all on function app.team_photo_replaced() from public, anon, authenticated;
create trigger team_photo_replaced before update of photo_path on public.team_photos
  for each row when (old.photo_path is distinct from new.photo_path) execute function app.team_photo_replaced();

-- The photos of current seat holders that nobody's browser has looked at yet. Managers only.
create or replace function api.team_faces_due()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  return coalesce((select jsonb_agg(f.photo_path order by f.updated_at) from public.team_photos f
                    where f.face_checked_at is null
                      and exists (select 1 from public.team_seats s where s.holder_member_id = f.member_id)), '[]'::jsonb);
end $$;

-- Saves a face's position, or that there is none (all three empty). By path, so an answer about a
-- photo that has since been replaced changes nothing.
create or replace function api.team_set_face(p_path text, p_x numeric default null, p_y numeric default null, p_size numeric default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(num_nulls(p_x, p_y, p_size) = 3
                      or (num_nulls(p_x, p_y, p_size) = 0 and p_x between 0 and 1 and p_y between 0 and 1 and p_size between 0.01 and 1),
                      'TEAM_FACE_INVALID');
  update public.team_photos set face_x = p_x, face_y = p_y, face_size = p_size, face_checked_at = now() where photo_path = p_path;
  return jsonb_build_object('ok', true, 'saved', found);
end $$;

do $$
declare f text;
begin
  foreach f in array array['api.team_faces_due()', 'api.team_set_face(text, numeric, numeric, numeric)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- As in migration 20270107000100, plus the face's position.
create or replace function api.team_for_volunteers()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := app.sees_whole_team();
begin
  return jsonb_build_object('full', v_all, 'people', coalesce((
    -- One tile per person, even with two seats.
    select jsonb_agg(jsonb_build_object(
             'id', p.seat_id,
             'name', case when v_all then p.display_name else split_part(btrim(p.display_name), ' ', 1) end,
             'title', p.titles, 'photoPath', p.photo_path,
             'face', case when p.face_size is not null then jsonb_build_object('x', p.face_x, 'y', p.face_y, 'size', p.face_size) end,
             'ask', case when v_all then p.team_ask end) order by p.n)
      from (select (array_agg(s.seat_id order by s.n))[1] as seat_id, string_agg(s.title, ', ' order by s.n) as titles, min(s.n) as n,
                   m.display_name, f.photo_path, f.face_x, f.face_y, f.face_size, c.team_ask
              from (select t.seat_id, t.title, t.holder_member_id,
                           row_number() over (order by case t.group_code when 'council' then 1 when 'operations' then 2 when 'campaigns' then 3 else 4 end,
                                                       t.position, t.created_at) as n
                      from public.team_seats t) s
              join public.members m on m.member_id = s.holder_member_id and m.status = 'active'
              left join public.team_photos f on f.member_id = m.member_id
              left join public.member_cards c on c.member_id = m.member_id
             where v_all or f.photo_path is not null
             group by m.member_id, m.display_name, f.photo_path, f.face_x, f.face_y, f.face_size, c.team_ask) p), '[]'::jsonb));
end $$;
