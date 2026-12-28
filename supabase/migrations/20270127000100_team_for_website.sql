-- =============================================================================
-- Meet the team on the public website: full names (owner, 29 Dec 2026; spec
-- docs/departments/meet-the-team.md).
--
-- Anyone may read it: full name, role and team photo of everyone in a seat who has a team photo.
-- Removing the photo or the seat takes the person off. The volunteer portal's public page keeps its own
-- list (api.team_for_volunteers), which gives the public first names only.
-- "Ask me about", "Something about me", dates and the Past team are never part of the answer.
-- =============================================================================
create or replace function api.team_for_website()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('people', coalesce((
    -- One entry per person, even with two seats.
    select jsonb_agg(jsonb_build_object(
             'id', p.seat_id, 'name', btrim(p.display_name), 'title', p.titles, 'photoPath', p.photo_path,
             'face', case when p.face_size is not null then jsonb_build_object('x', p.face_x, 'y', p.face_y, 'size', p.face_size) end) order by p.n)
      from (select (array_agg(s.seat_id order by s.n))[1] as seat_id, string_agg(s.title, ', ' order by s.n) as titles, min(s.n) as n,
                   m.display_name, f.photo_path, f.face_x, f.face_y, f.face_size
              from (select t.seat_id, t.title, t.holder_member_id,
                           row_number() over (order by case t.group_code when 'council' then 1 when 'operations' then 2 when 'campaigns' then 3 else 4 end,
                                                       t.position, t.created_at) as n
                      from public.team_seats t) s
              join public.members m on m.member_id = s.holder_member_id and app.team_can_hold(m.status)
              join public.team_photos f on f.member_id = m.member_id
             group by m.member_id, m.display_name, f.photo_path, f.face_x, f.face_y, f.face_size) p), '[]'::jsonb))
$$;
revoke all on function api.team_for_website() from public;
grant execute on function api.team_for_website() to anon, authenticated;
