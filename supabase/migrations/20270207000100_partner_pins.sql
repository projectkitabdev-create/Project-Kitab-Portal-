-- =============================================================================
-- Outreach tools (docs/departments/partner-register.md, "Outreach tools"): a partner's pin on the map.
--   * partners.lat / partners.lng: where the partner is, both set or both empty, inside India.
--   * api.set_partner_pin: whoever may edit the partner. Both empty removes the pin.
--   * api.partner_pins: the open partners with a pin that the caller may already read, for planning a
--     day of visits. Nobody sees a partner here that the register does not show them.
-- Everything else in the outreach tools (messages, the card reader, the map search) runs in the browser.
-- =============================================================================
alter table public.partners add column lat double precision, add column lng double precision;
alter table public.partners
  add constraint partners_pin_pair check ((lat is null) = (lng is null)),
  -- The same box as places_pin_india: it catches swapped numbers, and says nothing about borders.
  add constraint partners_pin_india check (lat between 6.0 and 37.6 and lng between 68.0 and 97.5);

create or replace function api.set_partner_pin(p_partner_id text, p_lat double precision, p_lng double precision)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.partner_lock(v_actor, p_partner_id);
  perform app.require((p_lat is null) = (p_lng is null), 'PLACE_PIN_INVALID');
  perform app.require(p_lat is null or (p_lat between 6.0 and 37.6 and p_lng between 68.0 and 97.5), 'PLACE_PIN_OUTSIDE_INDIA');
  update public.partners set lat = round(p_lat::numeric, 6), lng = round(p_lng::numeric, 6), updated_at = now()
   where partner_id = p_partner_id;
  perform app.partner_event(p_partner_id, 'edited', v_actor, case when p_lat is null then 'pin removed' else 'pin set' end);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.partner_pins()
returns table (partner_id text, name text, city text, lat double precision, lng double precision, is_mine boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select p.partner_id, p.name, p.city, p.lat, p.lng, coalesce(p.owner_member_id = v_actor, false)
      from public.partners p
     where p.lat is not null and p.closed_at is null and app.partner_can_read(p.partner_id)
     order by p.city, p.name;
end $$;

revoke all on function api.set_partner_pin(text, double precision, double precision), api.partner_pins() from public, anon;
grant execute on function api.set_partner_pin(text, double precision, double precision), api.partner_pins() to authenticated;
