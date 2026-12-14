-- =============================================================================
-- Migration 8200: Places, the deferred items of docs/departments/places-register.md
-- (owner, 14 Dec 2026: a real map of India from OpenStreetMap, each site pinned at its exact
-- latitude and longitude, plus the weekly standup view and the monthly city pipeline summary).
--
-- What this adds:
--   * places.lat / places.lng: a site's pin, both set or both empty, inside India.
--   * api.set_site_location: whoever keeps the site's details, or the site's own POC.
--   * api.place_partner_counts: active partners per city, for the board only.
--   * api.expansion_standup: each running or opening city's stage, what still blocks it and its
--     next date, for the board only.
--   * api.city_pipeline_summary: a month of the city pipeline, for the board only.
--
-- Who sees a pin is unchanged: it is a column of the site, so the places_read policy decides.
-- =============================================================================

alter table public.places add column lat double precision, add column lng double precision;
alter table public.places
  add constraint places_pin_pair check ((lat is null) = (lng is null)),
  add constraint places_pin_site check (kind = 'site' or lat is null),
  -- A box around India, the Andaman, Nicobar and Lakshadweep islands included. It catches swapped
  -- or mistyped numbers; it is not a statement about borders.
  add constraint places_pin_india check (lat between 6.0 and 37.6 and lng between 68.0 and 97.5);

-- A site's pin; both null removes it. Six decimals are about 10 cm, more than a phone can tell.
create or replace function api.set_site_location(p_site_id text, p_lat double precision, p_lng double precision)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_site_id, 'site');
  perform app.require(app.place_can_keep_site(v_actor, p_site_id)
                      or (v.poc_member_id = v_actor and app.place_can_read(p_site_id)), 'PLACE_NOT_AUTHORISED');
  perform app.require((p_lat is null) = (p_lng is null), 'PLACE_PIN_INVALID');
  perform app.require(p_lat is null or (p_lat between 6.0 and 37.6 and p_lng between 68.0 and 97.5), 'PLACE_PIN_OUTSIDE_INDIA');
  update public.places
     set lat = round(p_lat::numeric, 6), lng = round(p_lng::numeric, 6), updated_at = now()
   where place_id = p_site_id;
  perform app.place_event(p_site_id, 'edited', v_actor, case when p_lat is null then 'pin removed' else 'pin set' end);
  return jsonb_build_object('ok', true);
end $$;

-- Active partners (stage Active or Review, not closed) per city. Partner numbers are for the board,
-- as partner names already are.
create or replace function api.place_partner_counts()
returns table (place_id text, active_partners int)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  if not app.places_board_member(v_actor) then return; end if;
  return query
    select c.place_id, count(pt.partner_id)::int
      from public.places c
      left join public.partners pt on pt.city_place_id = c.place_id and pt.stage >= 8 and pt.closed_at is null
     where c.kind = 'city'
     group by c.place_id;
end $$;

-- The weekly 20-minute standup (expansions.md, Rhythm): every city that is not paused, with what
-- still blocks it and its next date. blockers holds checklist keys and a few keys of its own.
create or replace function api.expansion_standup()
returns table (place_id text, name text, state_name text, stage int, days_in_stage int, lead_name text, gate text,
               blockers text[], next_kind text, next_date date, sites int, active_partners int)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_today date := app.ist_today();
begin
  perform app.require(app.places_board_member(v_actor), 'PLACE_NOT_AUTHORISED');
  return query
    select c.place_id, c.name, s.name, c.stage, (v_today - c.stage_entered_on)::int, l.display_name, c.gate,
           b.blockers, n.kind, n.on_date,
           (select count(*)::int from app.city_sites(c.place_id) x where x.status = 'active'),
           (select count(*)::int from public.partners pt where pt.city_place_id = c.place_id and pt.stage >= 8 and pt.closed_at is null)
      from public.places c
      join public.places s on s.place_id = c.parent_id
      left join public.members l on l.member_id = c.lead_member_id
      cross join lateral (select app.city_checklist(c.place_id) as list) k
      cross join lateral (
        select coalesce(array_agg(u.key order by u.ord), '{}') as blockers from (
          -- The checklist of the stage the city is in (none while its gate is with the Council).
          select t.line ->> 'key' as key, t.ord
            from jsonb_array_elements(k.list -> case c.stage when 1 then 'scout' when 2 then 'setup' when 3 then 'gate_b' end)
                 with ordinality as t(line, ord)
           where c.gate is null and not (t.line ->> 'done')::boolean
          union all
          select 'two_city_limit', 100
           where c.stage = 1 and c.gate is null and app.cities_in_launch() >= 2
          union all
          select 'sites_not_ready', 101
           where c.stage >= 4 and exists (select 1 from app.city_sites(c.place_id) x
                                           where x.status = 'active' and (x.poc_member_id is null or x.coordinator_contact_id is null))
          union all
          select 'checkin_overdue', 102 where app.city_checkin_due(c) < v_today
          union all
          -- Gate B's checklist already carries the safety line.
          select 'no_safety_issue', 103
           where c.stage <> 3 and exists (select 1 from public.issues i
                                           where i.site_id in (select x.place_id from app.city_sites(c.place_id) x)
                                             and i.status = 'open' and i.category = 'reputation_safety')
        ) u) b
      left join lateral (
        select e.kind, e.on_date from (
          -- With a gate at the Council, the vote is what the city waits for.
          select 'council' as kind, (cd.earliest_resolution_at at time zone 'Asia/Kolkata')::date as on_date, 0 as pri
            from public.council_decisions cd where cd.decision_id = c.gate_decision_id
          union all
          select 'drive', (min(d.starts_at) at time zone 'Asia/Kolkata')::date, 1
            from public.drives d
           where d.site_id in (select x.place_id from app.city_sites(c.place_id) x) and d.status = 'open' and d.starts_at > now()
          union all
          select 'checkin', app.city_checkin_due(c), 1
          union all
          select 'deadline', c.stage_entered_on + 30, 1 where c.stage in (1, 2) and c.gate is null
        ) e where e.on_date is not null
        order by e.pri, e.on_date limit 1) n on true
     where c.kind = 'city' and c.status = 'active' and c.paused_at is null
     order by c.stage, c.name;
end $$;

-- A month of the city pipeline for the management monthly report, worked out from the dated
-- history, so a past month reads the same whenever it is opened. p_period: any day of the month.
create or replace function api.city_pipeline_summary(p_period date)
returns table (place_id text, name text, state_name text, stage_start int, stage_end int, paused boolean, moves int,
               sites_added int, drives_held int, volunteers int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_from timestamptz; v_to timestamptz;
begin
  perform app.require(app.places_board_member(v_actor), 'PLACE_NOT_AUTHORISED');
  perform app.require(p_period is not null, 'PLACE_PERIOD_INVALID');
  v_from := date_trunc('month', p_period::timestamp) at time zone 'Asia/Kolkata';
  v_to := (date_trunc('month', p_period::timestamp) + interval '1 month') at time zone 'Asia/Kolkata';
  return query
    select c.place_id, c.name, s.name,
           (select e.to_stage from public.place_events e
             where e.place_id = c.place_id and e.kind in ('added', 'stage', 'restarted') and e.to_stage is not null and e.created_at < v_from
             order by e.created_at desc, e.event_id desc limit 1),
           (select e.to_stage from public.place_events e
             where e.place_id = c.place_id and e.kind in ('added', 'stage', 'restarted') and e.to_stage is not null and e.created_at < v_to
             order by e.created_at desc, e.event_id desc limit 1),
           coalesce((select e.kind = 'paused' from public.place_events e
             where e.place_id = c.place_id and e.kind in ('paused', 'restarted') and e.created_at < v_to
             order by e.created_at desc, e.event_id desc limit 1), false),
           (select count(*)::int from public.place_events e
             where e.place_id = c.place_id and e.kind in ('stage', 'restarted') and e.from_stage is not null
               and e.created_at >= v_from and e.created_at < v_to),
           (select count(*)::int from app.city_sites(c.place_id) x where x.created_at >= v_from and x.created_at < v_to),
           (select count(*)::int from public.drives d
             where d.site_id in (select x.place_id from app.city_sites(c.place_id) x) and d.status = 'completed'
               and d.starts_at >= v_from and d.starts_at < v_to),
           (select count(distinct a.member_id)::int from public.drive_attendance a join public.drives d on d.drive_id = a.drive_id
             where d.site_id in (select x.place_id from app.city_sites(c.place_id) x) and d.status = 'completed'
               and d.starts_at >= v_from and d.starts_at < v_to)
      from public.places c
      join public.places s on s.place_id = c.parent_id
     where c.kind = 'city' and c.created_at < v_to
     order by s.name, c.name;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'api.set_site_location(text, double precision, double precision)',
    'api.place_partner_counts()',
    'api.expansion_standup()',
    'api.city_pipeline_summary(date)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
