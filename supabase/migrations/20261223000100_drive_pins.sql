-- A drive can carry its own map pin (owner, 22 Dec 2026), pasted from a Google Maps link or tapped on
-- the map, whether or not its site is in the places register. Public places only, never a home.
alter table public.drives add column lat numeric(9, 6), add column lng numeric(9, 6),
  add constraint drives_pin_pair check ((lat is null) = (lng is null)),
  add constraint drives_pin_india check (lat is null or (lat between 6.0 and 37.6 and lng between 68.0 and 97.5));

create or replace function api.set_drive_location(p_drive_id text, p_lat double precision, p_lng double precision)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.drives;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.managed_drive(p_drive_id);
  perform app.require((p_lat is null) = (p_lng is null), 'PLACE_PIN_INVALID');
  perform app.require(p_lat is null or (p_lat between 6.0 and 37.6 and p_lng between 68.0 and 97.5), 'PLACE_PIN_OUTSIDE_INDIA');
  update public.drives set lat = round(p_lat::numeric, 6), lng = round(p_lng::numeric, 6) where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.pinned', null, p_drive_id, v.department_id, null, jsonb_build_object('pinned', p_lat is not null));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function api.set_drive_location(text, double precision, double precision) from public, anon;
grant execute on function api.set_drive_location(text, double precision, double precision) to authenticated;
