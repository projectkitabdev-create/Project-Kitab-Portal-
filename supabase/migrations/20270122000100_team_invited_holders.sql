-- =============================================================================
-- Meet the team: a seat can be held by someone who is invited but has not signed in yet
-- (owner, 27 Dec 2026; spec docs/departments/meet-the-team.md).
--
-- Seats never gave access to anything, so this shows a person on the page and does nothing else:
-- their account stays "invited" until their own first sign-in. Cancelling the invitation makes the
-- member inactive, which takes them off the page as before. Each function below is unchanged
-- except for its status check.
-- =============================================================================
create or replace function app.team_can_hold(p_status text)
returns boolean language sql immutable set search_path = '' as $$ select p_status in ('active', 'invited') $$;
revoke all on function app.team_can_hold(text) from public, anon, authenticated;

create or replace function app.team_require_holder(p_member text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require(exists (select 1 from public.members m where m.member_id = p_member and app.team_can_hold(m.status)),
                      'TEAM_MEMBER_NOT_ACTIVE');
end $$;

create or replace function api.team_candidates()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  return coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name, 'invited', m.status = 'invited') order by m.display_name)
                     from public.members m where app.team_can_hold(m.status)), '[]'::jsonb);
end $$;

create or replace function api.meet_team()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_version int; v_seen public.team_seen;
begin
  select coalesce(max(version), 0) into v_version from public.team_changes;
  select * into v_seen from public.team_seen where member_id = v_me;
  return jsonb_build_object(
    'version', v_version,
    'seenVersion', v_seen.version,
    'toured', v_seen.member_id is not null,
    'canManage', app.is_team_manager(v_me),
    'mine', (select jsonb_build_object('ask', c.team_ask, 'about', c.team_about) from public.member_cards c where c.member_id = v_me),
    'seats', coalesce((
      select jsonb_agg(jsonb_build_object(
               'seatId', s.seat_id, 'group', s.group_code, 'title', s.title, 'position', s.position,
               'open', m.member_id is null,
               'memberId', m.member_id, 'name', m.display_name, 'photoPath', p.photo_path,
               'ask', c.team_ask, 'about', c.team_about, 'since', s.since)
             order by case s.group_code when 'council' then 1 when 'operations' then 2 when 'campaigns' then 3 else 4 end, s.position, s.created_at)
        from public.team_seats s
        left join public.members m on m.member_id = s.holder_member_id and app.team_can_hold(m.status)
        left join public.team_photos p on p.member_id = m.member_id
        left join public.member_cards c on c.member_id = m.member_id), '[]'::jsonb),
    'past', coalesce((
      select jsonb_agg(jsonb_build_object(
               'pastId', t.past_id, 'memberId', t.member_id, 'name', m.display_name, 'group', t.group_code,
               'title', t.title, 'since', t.since, 'until', t.until, 'photoPath', p.photo_path)
             order by t.until desc)
        from public.team_past t
        join public.members m on m.member_id = t.member_id
        left join public.team_photos p on p.member_id = t.member_id), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'version', ch.version, 'kind', ch.kind, 'seatId', ch.seat_id, 'group', ch.group_code, 'title', ch.title,
               'memberId', ch.member_id, 'previousMemberId', ch.previous_member_id, 'previousName', pm.display_name, 'at', ch.at)
             order by ch.version)
        from public.team_changes ch
        left join public.members pm on pm.member_id = ch.previous_member_id
       where v_seen.member_id is not null and ch.version > v_seen.version), '[]'::jsonb));
end $$;

create or replace function app.team_photo_shown(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_photos f
                   join public.members m on m.member_id = f.member_id and app.team_can_hold(m.status)
                   join public.team_seats s on s.holder_member_id = f.member_id
                  where f.photo_path = p_path)
$$;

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
              join public.members m on m.member_id = s.holder_member_id and app.team_can_hold(m.status)
              left join public.team_photos f on f.member_id = m.member_id
              left join public.member_cards c on c.member_id = m.member_id
             where v_all or f.photo_path is not null
             group by m.member_id, m.display_name, f.photo_path, f.face_x, f.face_y, f.face_size, c.team_ask) p), '[]'::jsonb));
end $$;

