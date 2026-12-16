-- Meet the team: a Campaigns team group (owner, 16 Dec 2026).
-- Adds 'campaigns' beside the Executive Council, Integrated Operations and the department leads.
-- The page lists it third, after Integrated Operations and before the department leads.

alter table public.team_seats drop constraint team_seats_group_code_check;
alter table public.team_seats add constraint team_seats_group_code_check
  check (group_code in ('council', 'operations', 'campaigns', 'leads'));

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
        left join public.members m on m.member_id = s.holder_member_id and m.status = 'active'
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

create or replace function api.team_add_seat(p_group text, p_title text, p_member text, p_announce boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_seat public.team_seats; v_title text; v_version int;
begin
  perform app.require(app.is_team_manager(v_me), 'TEAM_NOT_A_MANAGER');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_group in ('council', 'operations', 'campaigns', 'leads'), 'TEAM_GROUP_INVALID');
  v_title := app.clean_text(p_title, 2, 60, 'TEAM_TITLE_INVALID');
  perform app.team_require_holder(p_member);
  perform app.team_lock();
  insert into public.team_seats (group_code, title, holder_member_id, position, created_by)
  values (p_group, v_title, p_member,
          (select coalesce(max(position), 0) + 1 from public.team_seats where group_code = p_group), v_me)
  returning * into v_seat;
  if coalesce(p_announce, true) then v_version := app.team_announce('add', v_seat, null); end if;
  perform app.audit('team', 'team.seat_added', p_member, v_seat.seat_id, null, null,
                    jsonb_build_object('group', p_group, 'title', v_title, 'announced', v_version is not null));
  return jsonb_build_object('ok', true, 'seatId', v_seat.seat_id, 'version', v_version);
end $$;
