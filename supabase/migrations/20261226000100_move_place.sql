-- =============================================================================
-- Places: change which state a city sits in, or which city or sector a sector or site sits in
-- (owner, 22 Dec 2026). Whatever is under the place moves with it.
-- =============================================================================
create or replace function api.move_place(p_place_id text, p_parent_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_to public.places;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.places where place_id = p_place_id for update;
  perform app.require(found, 'PLACE_NOT_FOUND');
  perform app.require(case v.kind when 'site' then app.place_can_keep_site(v_actor, p_place_id)
                                  when 'sector' then app.places_expansions(v_actor) or app.places_site_keeper(v_actor)
                                  else app.places_expansions(v_actor) end, 'PLACE_NOT_AUTHORISED');
  select * into v_to from public.places where place_id = p_parent_id;
  perform app.require(found and v_to.status = 'active'
                      and (v.kind = 'city' and v_to.kind = 'state'
                           or v.kind = 'sector' and v_to.kind = 'city'
                           or v.kind = 'site' and v_to.kind in ('city', 'sector')), 'PLACE_PARENT_INVALID');
  -- A site may only land where this person could have added it.
  perform app.require(v.kind <> 'site' or app.places_site_keeper(v_actor)
                      or (app.places_expansions(v_actor)
                          and exists (select 1 from public.places c where c.place_id = app.place_city(p_parent_id) and c.stage < 4)),
                      'PLACE_NOT_AUTHORISED');
  if v.parent_id = p_parent_id then return jsonb_build_object('ok', true); end if;
  perform app.require(not exists (select 1 from public.places where parent_id = p_parent_id and kind = v.kind
                                     and name_key = v.name_key), 'PLACE_DUPLICATE');
  update public.places set parent_id = p_parent_id, updated_at = now() where place_id = p_place_id;
  perform app.place_event(p_place_id, 'edited', v_actor, 'moved to ' || v_to.name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function api.move_place(text, text) from public, anon;
grant execute on function api.move_place(text, text) to authenticated;
