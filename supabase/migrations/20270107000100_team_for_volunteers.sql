-- =============================================================================
-- Meet the team on the volunteer portal (owner, 24 Dec 2026; spec docs/departments/meet-the-team.md).
--
-- The team is still managed in the member portal; this only decides who else may see it:
--  * Anyone, on the public Coming Soon page: photo, first name and role, for everyone in a
--    seat who has a team photo. They gave those photos to be shown publicly (owner, 24 Dec 2026).
--    Removing the photo or the seat takes the person off the page.
--  * Approved volunteers (and members looking at the preview): everyone in a seat, with their full
--    name and "Ask me about".
-- "Something about me", the joining date and the Past team never leave the member portal.
-- =============================================================================
-- Members and approved volunteers see the whole team.
create or replace function app.sees_whole_team()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
      or exists (select 1 from public.volunteers v where v.auth_user_id = auth.uid() and v.status = 'approved')
$$;
revoke all on function app.sees_whole_team() from public, anon, authenticated;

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
             'ask', case when v_all then p.team_ask end) order by p.n)
      from (select (array_agg(s.seat_id order by s.n))[1] as seat_id, string_agg(s.title, ', ' order by s.n) as titles, min(s.n) as n,
                   m.display_name, f.photo_path, c.team_ask
              from (select t.seat_id, t.title, t.holder_member_id,
                           row_number() over (order by case t.group_code when 'council' then 1 when 'operations' then 2 when 'campaigns' then 3 else 4 end,
                                                       t.position, t.created_at) as n
                      from public.team_seats t) s
              join public.members m on m.member_id = s.holder_member_id and m.status = 'active'
              left join public.team_photos f on f.member_id = m.member_id
              left join public.member_cards c on c.member_id = m.member_id
             where v_all or f.photo_path is not null
             group by m.member_id, m.display_name, f.photo_path, c.team_ask) p), '[]'::jsonb));
end $$;
revoke all on function api.team_for_volunteers() from public;
grant execute on function api.team_for_volunteers() to anon, authenticated;

-- The photo files follow the same rule: only the current photo of someone who holds a seat.
create or replace function app.team_photo_shown(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_photos f
                   join public.members m on m.member_id = f.member_id and m.status = 'active'
                   join public.team_seats s on s.holder_member_id = f.member_id
                  where f.photo_path = p_path)
$$;
revoke all on function app.team_photo_shown(text) from public;
grant execute on function app.team_photo_shown(text) to anon, authenticated;
create policy team_photos_file_shown on storage.objects for select to anon, authenticated using (
  bucket_id = 'team-photos' and app.team_photo_shown(name));
