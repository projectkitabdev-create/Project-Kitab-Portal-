-- The profile card in Messages looks like the member card (owner, 22 Dec 2026): it needs the card design,
-- the join date and department ids. Your own card opens even before you share a conversation with anyone.
create or replace function api.member_profile_card(p_member text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_m public.members;
begin
  select * into v_m from public.members where member_id = p_member and status = 'active';
  perform app.require(v_m.member_id is not null and (p_member = v_me or app.shares_channel(v_me, p_member)), 'MEMBER_NOT_FOUND');
  return jsonb_build_object(
    'memberId', p_member, 'name', v_m.display_name, 'mine', p_member = v_me, 'badge', app.member_badge(p_member),
    'departments', coalesce((select jsonb_agg(jsonb_build_object('id', d.department_id, 'name', d.name, 'role', md.department_role)
                                              order by (d.department_id = v_m.primary_department_id) desc nulls last, d.name)
                               from public.member_departments md join public.departments d on d.department_id = md.department_id
                              where md.member_id = p_member), '[]'),
    'cardStyle', coalesce((select c.card_style from public.member_cards c where c.member_id = p_member), 'sun_halo'),
    'memberSince', coalesce(v_m.linked_at, v_m.created_at),
    'status', app.status_of(p_member), 'online', app.is_online(p_member),
    'lastSeen', (select p.last_seen_at from public.member_presence p where p.member_id = p_member));
end $$;
