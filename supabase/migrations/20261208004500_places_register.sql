-- =============================================================================
-- Migration 4500: Feature G, the places register (spec: docs/departments/places-register.md,
-- signed off by the owner on 8 Dec 2026, every proposal accepted).
--
-- What this adds:
--   * places: one table for the map, state -> city -> sector -> site. A city carries its
--     expansion stage (0 Signal, 1 Scout, 2 Set up, 3 Pilot, 4 Sustain, 5 Grow, or paused), its
--     City Lead, its checklist ticks and any gate sent to the Council. A sector carries its Sector
--     Lead and volunteer group link. A site carries its partner and coordinator, its POC, its
--     drive days, notes and status.
--   * place_events: stage moves, gates, pauses, leads, check-ins and edits, kept for good.
--   * site_id on drives and issues, city_place_id on partners.
--   * api.create_drive takes an optional site (decision 6: required for drives in cities at Set
--     up or Pilot; the portal can only know a drive's city through its site, so a pilot drive
--     counts only when it names its site).
--   * Gates go to the Council (decision 4): sending one opens a Council decision (category
--     strategic); a trigger applies the Council's result to the city.
--   * Two counted KPI numbers for Expansions and two tracked ones (feature F).
--
-- Who (decisions 1 and 2; lists in role groups and app.places_divisions()):
--   * Every signed-in member sees the map of active places: states, cities at Sustain or Grow,
--     their sectors and active sites, with POCs and drive days.
--   * Members of Expansions, PR and Outreach, Volunteer Management and Integrated Operations,
--     the board and HR also see the expansion board, paused and closed places and checklists.
--   * Expansions members add cities and move them; the City Lead or an Expansions head ticks
--     the checklist; Volunteer Management heads and Expansions heads keep sites; PR (the
--     partner's owner or a PR head) links a site's partner and coordinator; Integrated
--     Operations heads and the board do all of it and set City and Sector Leads.
--
-- Rules: at most two cities in Set up or Pilot, counting Gate A decisions still open (decision
-- 3); Gate B's thresholds are evidence for the Council, not a block (decision 5); existing
-- places are entered by hand and may start at Sustain (decision 7). Not in this version: a
-- drawn map, the weekly standup view and the monthly city summary in reports.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Role groups and divisions
-- -----------------------------------------------------------------------------
insert into public.role_groups (group_code, role_code)
select g, r from (values
  -- Organisation-wide roles that see the expansion board (they belong to no department).
  ('places_member', array['integrated_operations', 'integrated_operations_director']),
  -- Organisation-wide roles that run the whole register beside the board.
  ('places_head', array['integrated_operations_director']),
  -- Who reads every place, paused and closed ones included.
  ('places_reader', array['hr_admin', 'executive_council', 'managing_trustee'])
) as v(g, rs), unnest(rs) as r;

-- Divisions whose members see the expansion board; the division that runs it; the departments
-- whose members may be a site's POC. Ids are data (supabase/content/official_structure.sql).
create or replace function app.places_divisions()
returns text[] language sql immutable set search_path = '' as $$
  select array['expansions', 'pr_outreach', 'programs_education', 'integrated_operations']
$$;
create or replace function app.places_expansions_division()
returns text language sql immutable set search_path = '' as $$ select 'expansions' $$;
create or replace function app.places_poc_departments()
returns text[] language sql stable set search_path = '' as $$
  select array['volunteer_management'] || coalesce((select array_agg(department_id) from public.departments
                                                     where division_id = 'expansions'), '{}')
$$;

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places'));

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.places (
  place_id        text primary key default app.new_id('PLC-', 12),
  kind            text not null check (kind in ('state', 'city', 'sector', 'site')),
  parent_id       text references public.places(place_id),
  name            text not null check (length(name) between 2 and 120),
  name_key        text not null,
  -- City: its expansion stage, lead, checklist ticks and gate.
  stage           int  check (stage between 0 and 5),
  stage_entered_on date,
  paused_at       timestamptz,
  paused_reason   text check (paused_reason is null or length(paused_reason) between 4 and 300),
  lead_member_id  text references public.members(member_id),     -- City Lead or Sector Lead
  checks          jsonb not null default '{}'::jsonb,            -- item -> {value, note, by, at}
  gate            text check (gate in ('A', 'B')),
  gate_decision_id text references public.council_decisions(decision_id),
  gate_sent_by    text references public.members(member_id),
  sustained_on    date,
  checkins_done   int not null default 0 check (checkins_done between 0 and 3),
  -- Sector: its volunteer group.
  group_link      text check (group_link is null or group_link ~* '^https://[^\s]+$'),
  -- Site.
  area            text check (area is null or length(area) between 2 and 160),
  partner_id      text references public.partners(partner_id),
  coordinator_contact_id text references public.partner_contacts(contact_id) on delete set null,
  poc_member_id   text references public.members(member_id),
  drive_days      text[] not null default '{}' check (drive_days <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  drive_from      time,
  drive_to        time,
  notes           text check (notes is null or length(notes) <= 1000),   -- travel and safety
  language        text check (language is null or length(language) between 2 and 80),
  status          text not null default 'active' check (status in ('active', 'paused', 'closed')),
  status_reason   text check (status_reason is null or length(status_reason) between 4 and 300),
  created_by_member_id text not null references public.members(member_id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint places_parent_kind check ((kind = 'state') = (parent_id is null)),
  constraint places_city_stage check ((kind = 'city') = (stage is not null)),
  constraint places_paused_complete check ((paused_at is null) = (paused_reason is null)),
  constraint places_gate_complete check ((gate is null) = (gate_decision_id is null)),
  constraint places_site_only check (kind = 'site' or (partner_id is null and poc_member_id is null and area is null
                                                     and drive_days = '{}' and drive_from is null and drive_to is null)),
  constraint places_drive_window check ((drive_from is null) = (drive_to is null) and (drive_to is null or drive_to > drive_from)),
  constraint places_status_reason check (status = 'active' or status_reason is not null)
);
create index places_parent_idx on public.places (parent_id);
create unique index places_name_unique on public.places (coalesce(parent_id, ''), kind, name_key);
create index places_gate_idx on public.places (gate_decision_id) where gate_decision_id is not null;

create table public.place_events (
  event_id     bigint generated always as identity primary key,
  place_id     text not null references public.places(place_id) on delete cascade,
  kind         text not null check (kind in ('added', 'edited', 'stage', 'gate_sent', 'gate_decided', 'paused', 'restarted',
                                             'check', 'lead', 'status', 'partner', 'checkin')),
  from_stage   int,
  to_stage     int,
  actor_member_id text not null references public.members(member_id),
  note         text,
  created_at   timestamptz not null default now()
);
create index place_events_place_idx on public.place_events (place_id, created_at);

alter table public.drives add column site_id text references public.places(place_id);
alter table public.issues add column site_id text references public.places(place_id);
alter table public.partners add column city_place_id text references public.places(place_id);
create index drives_site_idx on public.drives (site_id) where site_id is not null;
create index issues_site_idx on public.issues (site_id) where site_id is not null;
create index partners_city_place_idx on public.partners (city_place_id) where city_place_id is not null;

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
create or replace function app.places_in_division(p_member text, p_division text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_departments md join public.departments d on d.department_id = md.department_id
                  where md.member_id = p_member and d.division_id = p_division)
$$;

create or replace function app.places_head_in_division(p_member text, p_division text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                   join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'department_head'
                   join public.departments d on d.department_id = ra.department_id
                  where ra.member_id = p_member and ra.revoked_at is null and d.division_id = p_division)
$$;

-- Sees the expansion board: a member of one of the divisions, an IO role, or a reader.
create or replace function app.places_board_member(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (exists (select 1 from public.member_departments md join public.departments d on d.department_id = md.department_id
                   where md.member_id = p_member and d.division_id = any (app.places_divisions()))
          or app.member_in_group(p_member, 'places_member') or app.member_in_group(p_member, 'places_reader')
          or app.member_in_group(p_member, 'board'))
$$;

-- Integrated Operations heads and the board: all of it, and the leads.
create or replace function app.places_head(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.member_in_group(p_member, 'board') or app.member_in_group(p_member, 'places_head')
                                   or app.places_head_in_division(p_member, 'integrated_operations'))
$$;

-- Adds and moves cities: Expansions members, and the heads above.
create or replace function app.places_expansions(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.places_head(p_member)
     or (exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
         and app.places_in_division(p_member, app.places_expansions_division())))
$$;

-- Keeps sites: Volunteer Management heads, Expansions heads and the heads above.
create or replace function app.places_site_keeper(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.places_head(p_member)
     or app.member_in_group(p_member, 'department_head', 'volunteer_management')
     or app.places_head_in_division(p_member, app.places_expansions_division()))
$$;

-- The city a place belongs to (itself for a city), and its stage.
create or replace function app.place_city(p_place text)
returns text language sql stable security definer set search_path = '' as $$
  with recursive up as (
    select place_id, parent_id, kind from public.places where place_id = p_place
    union all
    select p.place_id, p.parent_id, p.kind from public.places p join up on p.place_id = up.parent_id where up.kind <> 'city'
  ) select place_id from up where kind = 'city' limit 1
$$;

-- Seen on the public map: states; cities at Sustain or Grow, not paused; their sectors and active sites.
create or replace function app.place_on_map(p_place text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.places p where p.place_id = p_place and (
           p.kind = 'state'
        or (p.status = 'active' and exists (select 1 from public.places c where c.place_id = app.place_city(p.place_id)
                                               and c.stage >= 4 and c.paused_at is null and c.status = 'active'))))
$$;

create or replace function app.place_can_read(p_place text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
     and (app.places_board_member(app.current_member_id()) or app.place_on_map(p_place))
$$;

-- Edits a site's details (POC, drive days, notes, status): site keepers, and Expansions members
-- while the site's city is below Sustain (they find the possible sites when scouting).
create or replace function app.place_can_keep_site(p_actor text, p_site text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.places_site_keeper(p_actor)
      or (app.places_expansions(p_actor)
          and exists (select 1 from public.places c where c.place_id = app.place_city(p_site) and c.stage < 4))
$$;

-- -----------------------------------------------------------------------------
-- RLS: select only; every write is an api.* function.
-- -----------------------------------------------------------------------------
alter table public.places enable row level security;
alter table public.place_events enable row level security;
create policy places_read on public.places for select to authenticated using (app.place_can_read(place_id));
create policy place_events_read on public.place_events for select to authenticated
  using (app.places_board_member(app.current_member_id()));
revoke all on public.places, public.place_events from anon, authenticated;
grant select on public.places, public.place_events to authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function app.place_event(p_place text, p_kind text, p_actor text, p_note text,
                                           p_from int default null, p_to int default null)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.place_events (place_id, kind, from_stage, to_stage, actor_member_id, note)
  values (p_place, p_kind, p_from, p_to, p_actor, p_note);
  select app.audit('places', 'place.' || p_kind, null, p_place, null, p_note, jsonb_build_object('from', p_from, 'to', p_to));
$$;

create or replace function app.place_lock(p_place text, p_kind text)
returns public.places language plpgsql volatile security definer set search_path = '' as $$
declare v public.places;
begin
  select * into v from public.places where place_id = p_place and kind = p_kind for update;
  perform app.require(found, 'PLACE_NOT_FOUND');
  return v;
end $$;

-- The city's sites (directly or through a sector).
create or replace function app.city_sites(p_city text)
returns setof public.places language sql stable security definer set search_path = '' as $$
  select s.* from public.places s
   where s.kind = 'site' and (s.parent_id = p_city
         or s.parent_id in (select place_id from public.places where kind = 'sector' and parent_id = p_city))
$$;

-- The checklist and Gate B evidence for a city, computed lines and ticks together.
-- Each line: {key, label, done, auto, value, note}.
create or replace function app.city_checklist(p_city text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.places; v_sites int; v_sites_ready int; v_partner int; v_agreed int; v_pocs boolean;
  v_pilot_from date; v_drives int; v_confirmed int; v_attended int; v_first int; v_returned int; v_safety int;
  v_ticks jsonb;
begin
  select * into c from public.places where place_id = p_city and kind = 'city';
  if not found then return null; end if;
  v_ticks := c.checks;
  select count(*), count(*) filter (where s.coordinator_contact_id is not null),
         coalesce(bool_and(s.poc_member_id is not null), false) and count(*) > 0
    into v_sites, v_sites_ready, v_pocs from app.city_sites(p_city) s where s.status = 'active';
  select count(*) filter (where p.stage >= 3), count(*) filter (where p.stage >= 7)
    into v_partner, v_agreed from public.partners p where p.city_place_id = p_city and p.closed_at is null;
  -- Pilot drives: completed drives at the city's sites since the city entered Pilot.
  select min(e.created_at)::date into v_pilot_from from public.place_events e
   where e.place_id = p_city and e.kind = 'stage' and e.to_stage = 3
     and e.created_at >= coalesce((select max(x.created_at) from public.place_events x
                                    where x.place_id = p_city and x.kind in ('restarted')), '-infinity');
  select count(*) into v_drives from public.drives d
   where d.site_id in (select place_id from app.city_sites(p_city)) and d.status = 'completed'
     and v_pilot_from is not null and d.starts_at >= v_pilot_from;
  select count(*) filter (where r.confirmed_at is not null and r.status = 'going'),
         count(*) filter (where r.outcome = 'attended' or exists (select 1 from public.drive_attendance a
                                                                   where a.drive_id = r.drive_id and a.member_id = r.member_id))
    into v_confirmed, v_attended
    from public.drive_rsvps r join public.drives d on d.drive_id = r.drive_id
   where d.site_id in (select place_id from app.city_sites(p_city)) and d.status = 'completed'
     and v_pilot_from is not null and d.starts_at >= v_pilot_from;
  -- First-time volunteers at the city's drives, and how many came to a second one there.
  with att as (
    select a.member_id, count(*) as n,
           not exists (select 1 from public.drive_attendance a2 join public.drives d2 on d2.drive_id = a2.drive_id
                        where a2.member_id = a.member_id
                          and d2.starts_at < min(d.starts_at)) as first_time
      from public.drive_attendance a join public.drives d on d.drive_id = a.drive_id
     where d.site_id in (select place_id from app.city_sites(p_city)) and d.status = 'completed'
     group by a.member_id)
  select count(*) filter (where first_time), count(*) filter (where first_time and n >= 2) into v_first, v_returned from att;
  select count(*) into v_safety from public.issues i
   where i.site_id in (select place_id from app.city_sites(p_city)) and i.status = 'open' and i.category = 'reputation_safety';

  return jsonb_build_object(
    'scout', jsonb_build_array(
      jsonb_build_object('key', 'lead_candidate', 'auto', false, 'done', v_ticks ? 'lead_candidate', 'note', v_ticks #>> '{lead_candidate,note}'),
      jsonb_build_object('key', 'sites', 'auto', true, 'done', v_sites_ready >= 2, 'value', v_sites_ready),
      jsonb_build_object('key', 'anchor_partner', 'auto', true, 'done', v_partner >= 1, 'value', v_partner),
      jsonb_build_object('key', 'volunteer_interest', 'auto', false, 'done', v_ticks ? 'volunteer_interest', 'note', v_ticks #>> '{volunteer_interest,note}'),
      jsonb_build_object('key', 'language', 'auto', false, 'done', v_ticks ? 'language', 'note', v_ticks #>> '{language,note}'),
      jsonb_build_object('key', 'travel_safety', 'auto', false, 'done', v_ticks ? 'travel_safety', 'note', v_ticks #>> '{travel_safety,note}'),
      jsonb_build_object('key', 'costs', 'auto', false, 'done', v_ticks ? 'costs', 'note', v_ticks #>> '{costs,note}')),
    'setup', jsonb_build_array(
      jsonb_build_object('key', 'city_lead', 'auto', true, 'done', c.lead_member_id is not null),
      jsonb_build_object('key', 'site_pocs', 'auto', true, 'done', v_pocs, 'value', v_sites),
      jsonb_build_object('key', 'agreement', 'auto', true, 'done', v_agreed >= 1, 'value', v_agreed),
      jsonb_build_object('key', 'briefing_pack', 'auto', false, 'done', v_ticks ? 'briefing_pack', 'note', v_ticks #>> '{briefing_pack,note}'),
      jsonb_build_object('key', 'curriculum', 'auto', false, 'done', v_ticks ? 'curriculum', 'note', v_ticks #>> '{curriculum,note}'),
      jsonb_build_object('key', 'social', 'auto', false, 'done', v_ticks ? 'social', 'value', v_ticks #>> '{social,value}',
                         'note', v_ticks #>> '{social,note}')),
    'pilot', jsonb_build_array(
      jsonb_build_object('key', 'pilot_drives', 'auto', true, 'done', v_drives >= 4, 'value', v_drives)),
    'gate_b', jsonb_build_array(
      jsonb_build_object('key', 'pilot_drives', 'auto', true, 'done', v_drives >= 4, 'value', v_drives),
      jsonb_build_object('key', 'turnout', 'auto', true, 'done', v_confirmed > 0 and v_attended >= 0.6 * v_confirmed,
                         'value', case when v_confirmed > 0 then round(100.0 * v_attended / v_confirmed) end),
      jsonb_build_object('key', 'returned', 'auto', true, 'done', v_first > 0 and v_returned >= 0.4 * v_first,
                         'value', case when v_first > 0 then round(100.0 * v_returned / v_first) end),
      jsonb_build_object('key', 'coordinator_happy', 'auto', false, 'done', v_ticks ? 'coordinator_happy', 'note', v_ticks #>> '{coordinator_happy,note}'),
      jsonb_build_object('key', 'no_safety_issue', 'auto', true, 'done', v_safety = 0, 'value', v_safety)));
end $$;

create or replace function app.checklist_done(p_list jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(bool_and((l ->> 'done')::boolean), false) from jsonb_array_elements(p_list) l
$$;

-- Cities taking up Set up or Pilot room: in those stages, or with a Gate A decision still open.
create or replace function app.cities_in_launch()
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.places c
   where c.kind = 'city' and c.paused_at is null and c.status = 'active'
     and (c.stage in (2, 3) or c.gate = 'A')
$$;

-- When a check-in is due for a city at Sustain or Grow: 3, 6 and 12 months after it reached Sustain.
create or replace function app.city_checkin_due(c public.places)
returns date language sql stable set search_path = '' as $$
  select case when c.stage >= 4 and c.sustained_on is not null and c.checkins_done < 3 and c.paused_at is null
              then (c.sustained_on + make_interval(months => (array[3, 6, 12])[c.checkins_done + 1]))::date end
$$;

-- -----------------------------------------------------------------------------
-- api: adding and editing places
-- -----------------------------------------------------------------------------
-- p_kind state: no parent. city: parent a state; Expansions members add them at Signal, Scout
-- or (existing cities, decision 7) Sustain. sector: parent a city. site: parent a city or sector.
create or replace function api.add_place(p_kind text, p_parent_id text, p_name text, p_stage int default null,
                                         p_area text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_name text; v_parent public.places; v_id text; v_city text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_kind in ('state', 'city', 'sector', 'site'), 'PLACE_KIND_INVALID');
  v_name := app.clean_text(p_name, 2, 120, 'PLACE_NAME_INVALID');
  if p_kind <> 'state' then
    select * into v_parent from public.places where place_id = p_parent_id;
    perform app.require(found and v_parent.status = 'active'
                        and (p_kind = 'city' and v_parent.kind = 'state'
                             or p_kind = 'sector' and v_parent.kind = 'city'
                             or p_kind = 'site' and v_parent.kind in ('city', 'sector')), 'PLACE_PARENT_INVALID');
  end if;
  if p_kind in ('state', 'city') then
    perform app.require(app.places_expansions(v_actor), 'PLACE_NOT_AUTHORISED');
  elsif p_kind = 'sector' then
    perform app.require(app.places_expansions(v_actor) or app.places_site_keeper(v_actor), 'PLACE_NOT_AUTHORISED');
  else
    v_city := app.place_city(p_parent_id);
    perform app.require(app.places_site_keeper(v_actor)
                        or (app.places_expansions(v_actor) and exists (select 1 from public.places where place_id = v_city and stage < 4)),
                        'PLACE_NOT_AUTHORISED');
  end if;
  perform app.require(p_kind = 'city' and coalesce(p_stage, 0) in (0, 1, 4) or p_kind <> 'city' and p_stage is null, 'PLACE_STAGE_INVALID');
  perform app.require(not exists (select 1 from public.places where coalesce(parent_id, '') = coalesce(p_parent_id, '')
                                     and kind = p_kind and name_key = app.partner_key(v_name)), 'PLACE_DUPLICATE');
  insert into public.places (kind, parent_id, name, name_key, stage, stage_entered_on, sustained_on, area, created_by_member_id)
  values (p_kind, case when p_kind <> 'state' then p_parent_id end, v_name, app.partner_key(v_name),
          case when p_kind = 'city' then coalesce(p_stage, 0) end, case when p_kind = 'city' then app.ist_today() end,
          case when p_kind = 'city' and p_stage = 4 then app.ist_today() end,
          case when p_kind = 'site' then app.partner_optional_text(p_area, 2, 160, 'PLACE_AREA_INVALID') end, v_actor)
  returning place_id into v_id;
  perform app.place_event(v_id, 'added', v_actor, p_kind, null, case when p_kind = 'city' then coalesce(p_stage, 0) end);
  if p_kind = 'city' and coalesce(p_stage, 0) <> 0 then
    perform app.place_event(v_id, 'stage', v_actor, 'added at this stage', null, p_stage);
  end if;
  return jsonb_build_object('ok', true, 'placeId', v_id);
end $$;

create or replace function api.rename_place(p_place_id text, p_name text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_name text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.places where place_id = p_place_id for update;
  perform app.require(found, 'PLACE_NOT_FOUND');
  perform app.require(case v.kind when 'site' then app.place_can_keep_site(v_actor, p_place_id)
                                  when 'sector' then app.places_expansions(v_actor) or app.places_site_keeper(v_actor)
                                  else app.places_expansions(v_actor) end, 'PLACE_NOT_AUTHORISED');
  v_name := app.clean_text(p_name, 2, 120, 'PLACE_NAME_INVALID');
  perform app.require(not exists (select 1 from public.places where coalesce(parent_id, '') = coalesce(v.parent_id, '')
                                     and kind = v.kind and name_key = app.partner_key(v_name) and place_id <> p_place_id), 'PLACE_DUPLICATE');
  update public.places set name = v_name, name_key = app.partner_key(v_name), updated_at = now() where place_id = p_place_id;
  perform app.place_event(p_place_id, 'edited', v_actor, 'renamed');
  return jsonb_build_object('ok', true);
end $$;

-- A site's details. The POC is an active member of Volunteer Management or an Expansions team.
create or replace function api.update_site(p_site_id text, p_area text, p_poc_member_id text, p_drive_days text[],
                                           p_drive_from time, p_drive_to time, p_notes text, p_language text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_site_id, 'site');
  perform app.require(app.place_can_keep_site(v_actor, p_site_id), 'PLACE_NOT_AUTHORISED');
  perform app.require(p_poc_member_id is null or exists (
                        select 1 from public.members m join public.member_departments md on md.member_id = m.member_id
                         where m.member_id = p_poc_member_id and m.status = 'active'
                           and md.department_id = any (app.places_poc_departments())), 'PLACE_POC_INVALID');
  perform app.require(coalesce(p_drive_days, '{}') <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], 'PLACE_DRIVE_DAYS_INVALID');
  perform app.require((p_drive_from is null) = (p_drive_to is null) and (p_drive_to is null or p_drive_to > p_drive_from),
                      'PLACE_DRIVE_TIME_INVALID');
  update public.places
     set area = app.partner_optional_text(p_area, 2, 160, 'PLACE_AREA_INVALID'),
         poc_member_id = p_poc_member_id,
         drive_days = coalesce((select array_agg(distinct d) from unnest(p_drive_days) d), '{}'),
         drive_from = p_drive_from, drive_to = p_drive_to,
         notes = app.partner_optional_text(p_notes, 1, 1000, 'PLACE_NOTES_INVALID'),
         language = app.partner_optional_text(p_language, 2, 80, 'PLACE_LANGUAGE_INVALID'),
         updated_at = now()
   where place_id = p_site_id;
  perform app.place_event(p_site_id, 'edited', v_actor, null);
  if p_poc_member_id is not null and p_poc_member_id is distinct from v.poc_member_id and p_poc_member_id <> v_actor then
    perform app.notify(p_poc_member_id, 'places', 'place.poc', 'You are a site POC',
                       'You are now the Project Kitab POC for ' || left(v.name, 100) || '.', 'places', p_site_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- The site's partner and coordinator (a contact of that partner). PR: the partner's owner or a
-- PR head (anyone who can edit the partner), and the heads. Null partner clears both.
create or replace function api.set_site_partner(p_site_id text, p_partner_id text, p_coordinator_contact_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_site_id, 'site');
  perform app.require(app.places_head(v_actor)
                      or (p_partner_id is not null and app.partner_can_edit(v_actor, p_partner_id))
                      or (p_partner_id is null and v.partner_id is not null and app.partner_can_edit(v_actor, v.partner_id)),
                      'PLACE_NOT_AUTHORISED');
  perform app.require(p_partner_id is null or exists (select 1 from public.partners where partner_id = p_partner_id and closed_at is null),
                      'PARTNER_NOT_FOUND');
  perform app.require(p_coordinator_contact_id is null or (p_partner_id is not null and exists (
                        select 1 from public.partner_contacts where contact_id = p_coordinator_contact_id and partner_id = p_partner_id)),
                      'PLACE_COORDINATOR_INVALID');
  update public.places set partner_id = p_partner_id, coordinator_contact_id = p_coordinator_contact_id, updated_at = now()
   where place_id = p_site_id;
  -- The partner's city links to this site's city when it has none.
  if p_partner_id is not null then
    update public.partners set city_place_id = app.place_city(p_site_id) where partner_id = p_partner_id and city_place_id is null;
  end if;
  perform app.place_event(p_site_id, 'partner', v_actor, coalesce(p_partner_id, 'cleared'));
  return jsonb_build_object('ok', true);
end $$;

-- A site's status: active, paused or closed (with a reason for the last two).
create or replace function api.set_site_status(p_site_id text, p_status text, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_site_id, 'site');
  perform app.require(app.place_can_keep_site(v_actor, p_site_id), 'PLACE_NOT_AUTHORISED');
  perform app.require(p_status in ('active', 'paused', 'closed') and p_status <> v.status, 'PLACE_STATUS_INVALID');
  v_reason := case when p_status = 'active' then null else app.clean_text(p_reason, 4, 300, 'PLACE_REASON_REQUIRED') end;
  update public.places set status = p_status, status_reason = v_reason, updated_at = now() where place_id = p_site_id;
  perform app.place_event(p_site_id, 'status', v_actor, p_status || coalesce(': ' || v_reason, ''));
  return jsonb_build_object('ok', true);
end $$;

-- City Lead or Sector Lead (decision 1: Integrated Operations heads and the board). Null clears it.
create or replace function api.set_place_lead(p_place_id text, p_member_id text, p_group_link text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.places where place_id = p_place_id and kind in ('city', 'sector') for update;
  perform app.require(found, 'PLACE_NOT_FOUND');
  perform app.require(app.places_head(v_actor), 'PLACE_NOT_AUTHORISED');
  perform app.require(p_member_id is null or exists (select 1 from public.members where member_id = p_member_id and status = 'active'),
                      'PLACE_LEAD_INVALID');
  update public.places
     set lead_member_id = p_member_id,
         group_link = case when v.kind = 'sector' then app.https_url_or_null(p_group_link, 'PLACE_LINK_INVALID') else group_link end,
         updated_at = now()
   where place_id = p_place_id;
  perform app.place_event(p_place_id, 'lead', v_actor, coalesce(p_member_id, 'cleared'));
  if p_member_id is not null and p_member_id is distinct from v.lead_member_id and p_member_id <> v_actor then
    perform app.notify(p_member_id, 'places', 'place.lead',
                       case v.kind when 'city' then 'You are a City Lead' else 'You are a Sector Lead' end,
                       'You now lead ' || left(v.name, 100) || '.', 'places', p_place_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: the expansion board
-- -----------------------------------------------------------------------------
-- Ticks a checklist line that people confirm (the computed ones fill themselves in). The City
-- Lead, an Expansions head or the heads. p_value: 'done', or for social 'done' / 'not_announcing';
-- null clears the line.
create or replace function api.tick_city_check(p_city_id text, p_item text, p_value text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_city_id, 'city');
  perform app.require(v.lead_member_id = v_actor or app.places_head(v_actor)
                      or app.places_head_in_division(v_actor, app.places_expansions_division()), 'PLACE_NOT_AUTHORISED');
  perform app.require(p_item in ('lead_candidate', 'volunteer_interest', 'language', 'travel_safety', 'costs',
                                 'briefing_pack', 'curriculum', 'social', 'coordinator_happy'), 'PLACE_CHECK_INVALID');
  perform app.require(p_value is null or p_value = 'done' or (p_item = 'social' and p_value = 'not_announcing'), 'PLACE_CHECK_INVALID');
  perform app.require(v.paused_at is null and v.status = 'active' and v.stage < 4, 'PLACE_STAGE_INVALID');
  v_note := app.partner_optional_text(p_note, 1, 300, 'PLACE_NOTE_INVALID');
  update public.places
     set checks = case when p_value is null then checks - p_item
                       else checks || jsonb_build_object(p_item, jsonb_build_object('value', p_value, 'note', v_note,
                                                                                    'by', v_actor, 'at', now())) end,
         updated_at = now()
   where place_id = p_city_id;
  perform app.place_event(p_city_id, 'check', v_actor, p_item || ': ' || coalesce(p_value, 'cleared'));
  return jsonb_build_object('ok', true);
end $$;

-- One step forward where no gate stands in the way (0 -> 1, 2 -> 3 with the Set up checklist
-- complete, 4 -> 5), or one step back with a note. Gates move 1 -> 2 and 3 -> 4.
create or replace function api.move_city_stage(p_city_id text, p_to_stage int, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_city_id, 'city');
  perform app.require(app.places_expansions(v_actor), 'PLACE_NOT_AUTHORISED');
  perform app.require(v.paused_at is null and v.status = 'active', 'PLACE_PAUSED');
  perform app.require(v.gate is null, 'PLACE_GATE_OPEN');
  perform app.require(p_to_stage in (v.stage + 1, v.stage - 1) and p_to_stage between 0 and 5, 'PLACE_STAGE_INVALID');
  if p_to_stage > v.stage then
    perform app.require(v.stage in (0, 2, 4), 'PLACE_GATE_REQUIRED');
    perform app.require(v.stage <> 2 or app.checklist_done(app.city_checklist(p_city_id) -> 'setup'), 'PLACE_CHECKLIST_INCOMPLETE');
    v_note := app.partner_optional_text(p_note, 1, 300, 'PLACE_NOTE_INVALID');
  else
    v_note := app.clean_text(p_note, 4, 300, 'PLACE_BACK_NOTE_REQUIRED');
  end if;
  update public.places
     set stage = p_to_stage, stage_entered_on = app.ist_today(), updated_at = now(),
         sustained_on = case when p_to_stage < 4 then null else sustained_on end,
         checkins_done = case when p_to_stage < 4 then 0 else checkins_done end
   where place_id = p_city_id;
  perform app.place_event(p_city_id, 'stage', v_actor, v_note, v.stage, p_to_stage);
  return jsonb_build_object('ok', true, 'stage', p_to_stage);
end $$;

-- Sends Gate A (from Scout, checklist complete, room under the two-city limit) or Gate B (from
-- Pilot; its evidence goes with it but does not block, decision 5) to the Council.
create or replace function api.send_city_gate(p_city_id text, p_summary text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v public.places; v_gate text; v_list jsonb; v_policy public.governance_policies;
  v_id text; v_evidence text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_city_id, 'city');
  perform app.require(app.places_expansions(v_actor), 'PLACE_NOT_AUTHORISED');
  perform app.require(v.paused_at is null and v.status = 'active', 'PLACE_PAUSED');
  perform app.require(v.gate is null, 'PLACE_GATE_OPEN');
  perform app.require(v.stage in (1, 3), 'PLACE_STAGE_INVALID');
  v_gate := case v.stage when 1 then 'A' else 'B' end;
  v_list := app.city_checklist(p_city_id);
  if v_gate = 'A' then
    perform app.require(app.checklist_done(v_list -> 'scout'), 'PLACE_CHECKLIST_INCOMPLETE');
    perform app.require(app.cities_in_launch() < 2, 'PLACE_TWO_CITY_LIMIT');
  end if;
  select string_agg((l ->> 'key') || ': ' || case when (l ->> 'done')::boolean then 'yes' else 'no' end
                    || coalesce(' (' || (l ->> 'value') || ')', ''), E'\n')
    into v_evidence from jsonb_array_elements(v_list -> case v_gate when 'A' then 'scout' else 'gate_b' end) l;
  v_policy := app.current_policy();
  perform app.require(v_policy.version is not null, 'EXEC_POLICY_NOT_CONFIGURED');
  insert into public.council_decisions (title, summary, category, is_major, policy_version, quorum_percent, approval_percent,
         founder_signoff_required, earliest_resolution_at, requested_by_member_id)
  values (left(case v_gate when 'A' then 'Gate A (go or no-go): ' else 'Gate B (sustain or pause): ' end || v.name, 180),
          app.clean_text(p_summary, 20, 2000, 'PLACE_GATE_SUMMARY_INVALID') || E'\n\nChecklist:\n' || coalesce(v_evidence, '')
            || E'\nCity: ' || p_city_id,
          'strategic', false, v_policy.version, v_policy.decision_quorum_percent, v_policy.decision_approval_percent, false,
          now() + make_interval(days => v_policy.minimum_voting_days), v_actor)
  returning decision_id into v_id;
  update public.places set gate = v_gate, gate_decision_id = v_id, gate_sent_by = v_actor, updated_at = now()
   where place_id = p_city_id;
  perform app.place_event(p_city_id, 'gate_sent', v_actor, 'Gate ' || v_gate || ': ' || v_id, v.stage, null);
  perform app.audit('executive_council', 'executive.resolution_created', null, v_id, null, 'Gate ' || v_gate || ': ' || v.name);
  perform app.notify(c, 'executive', 'executive.resolution_opened', 'A city gate needs the Council',
                     'Gate ' || v_gate || ' for a city is open for Council review and voting.', 'executive', v_id, 'high')
    from app.council_member_ids() c where c <> v_actor;
  return jsonb_build_object('ok', true, 'decisionId', v_id, 'gate', v_gate);
end $$;

-- The Council's result reaches the city: approved Gate A -> Set up, approved Gate B -> Sustain;
-- not approved Gate A -> back to Signal, not approved Gate B -> paused; withdrawn -> no gate.
create or replace function app.places_on_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.places; v_to int; v_actor text;
begin
  if new.status is not distinct from old.status or new.status not in ('approved', 'not_approved', 'withdrawn') then
    return new;
  end if;
  for c in select * from public.places where gate_decision_id = new.decision_id for update loop
    v_actor := coalesce(c.gate_sent_by, new.requested_by_member_id);
    if new.status = 'withdrawn' then
      update public.places set gate = null, gate_decision_id = null, gate_sent_by = null, updated_at = now() where place_id = c.place_id;
      perform app.place_event(c.place_id, 'gate_decided', v_actor, 'Gate ' || c.gate || ' withdrawn');
    elsif new.status = 'approved' then
      v_to := case c.gate when 'A' then 2 else 4 end;
      update public.places set gate = null, gate_decision_id = null, gate_sent_by = null, stage = v_to, stage_entered_on = app.ist_today(),
                               sustained_on = case when v_to = 4 then app.ist_today() else sustained_on end, updated_at = now()
       where place_id = c.place_id;
      perform app.place_event(c.place_id, 'gate_decided', v_actor, 'Gate ' || c.gate || ' approved: ' || new.decision_id, c.stage, v_to);
      perform app.place_event(c.place_id, 'stage', v_actor, 'Council approved Gate ' || c.gate, c.stage, v_to);
    elsif c.gate = 'A' then
      update public.places set gate = null, gate_decision_id = null, gate_sent_by = null, stage = 0, stage_entered_on = app.ist_today(),
                               updated_at = now()
       where place_id = c.place_id;
      perform app.place_event(c.place_id, 'gate_decided', v_actor, 'Gate A not approved: ' || new.decision_id, c.stage, 0);
      perform app.place_event(c.place_id, 'stage', v_actor, 'No-go at Gate A', c.stage, 0);
    else
      update public.places set gate = null, gate_decision_id = null, gate_sent_by = null, paused_at = now(),
                               paused_reason = 'Gate B not approved by the Council', updated_at = now()
       where place_id = c.place_id;
      perform app.place_event(c.place_id, 'gate_decided', v_actor, 'Gate B not approved: ' || new.decision_id, c.stage, null);
      perform app.place_event(c.place_id, 'paused', v_actor, 'Gate B not approved by the Council');
    end if;
    if c.lead_member_id is not null then
      perform app.notify(c.lead_member_id, 'places', 'place.gate', 'The Council decided a city gate',
                         'Gate ' || c.gate || ' for ' || left(c.name, 100) || ': ' || replace(new.status, '_', ' ') || '.', 'places', c.place_id);
    end if;
  end loop;
  return new;
end $$;
create trigger council_decisions_places after update of status on public.council_decisions
  for each row execute function app.places_on_decision();

create or replace function api.pause_city(p_city_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_city_id, 'city');
  perform app.require(app.places_expansions(v_actor), 'PLACE_NOT_AUTHORISED');
  perform app.require(v.paused_at is null, 'PLACE_PAUSED');
  perform app.require(v.gate is null, 'PLACE_GATE_OPEN');
  v_reason := app.clean_text(p_reason, 4, 300, 'PLACE_REASON_REQUIRED');
  update public.places set paused_at = now(), paused_reason = v_reason, updated_at = now() where place_id = p_city_id;
  perform app.place_event(p_city_id, 'paused', v_actor, v_reason, v.stage, null);
  return jsonb_build_object('ok', true);
end $$;

-- A paused city restarts at Signal or Scout; its old ticks are kept for reference.
create or replace function api.restart_city(p_city_id text, p_stage int, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_city_id, 'city');
  perform app.require(app.places_expansions(v_actor), 'PLACE_NOT_AUTHORISED');
  perform app.require(v.paused_at is not null, 'PLACE_NOT_PAUSED');
  perform app.require(p_stage in (0, 1), 'PLACE_STAGE_INVALID');
  v_note := app.clean_text(p_note, 4, 300, 'PLACE_REASON_REQUIRED');
  update public.places set paused_at = null, paused_reason = null, stage = p_stage, stage_entered_on = app.ist_today(),
                           sustained_on = null, checkins_done = 0, updated_at = now()
   where place_id = p_city_id;
  perform app.place_event(p_city_id, 'restarted', v_actor, v_note, v.stage, p_stage);
  return jsonb_build_object('ok', true);
end $$;

-- The 3, 6 and 12 month check-ins for a city at Sustain or Grow.
create or replace function api.log_city_checkin(p_city_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.places; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v := app.place_lock(p_city_id, 'city');
  perform app.require(app.places_expansions(v_actor), 'PLACE_NOT_AUTHORISED');
  perform app.require(app.city_checkin_due(v) is not null, 'PLACE_CHECKIN_NOT_DUE');
  perform app.require(app.city_checkin_due(v) <= app.ist_today() + 14, 'PLACE_CHECKIN_NOT_DUE');
  v_note := app.clean_text(p_note, 4, 500, 'PLACE_NOTE_INVALID');
  update public.places set checkins_done = checkins_done + 1, updated_at = now() where place_id = p_city_id;
  perform app.place_event(p_city_id, 'checkin', v_actor, (array['3', '6', '12'])[v.checkins_done + 1] || ' months: ' || v_note);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: links from drives, issues and partners
-- -----------------------------------------------------------------------------
-- A drive's or issue's site, or a partner's city; p_place_id null removes it.
create or replace function api.link_place(p_kind text, p_ref_id text, p_place_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_ok boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_kind in ('drive', 'issue', 'partner'), 'PLACE_LINK_KIND_INVALID');
  if p_kind = 'drive' then
    select app.is_department_head(d.department_id) or d.poc_member_id = v_actor or app.can_manage_drive(d.drive_id) into v_ok
      from public.drives d where d.drive_id = p_ref_id for update;
  elsif p_kind = 'issue' then
    select i.raised_by_member_id = v_actor or app.can_see_issue(i.issue_id) into v_ok from public.issues i where i.issue_id = p_ref_id for update;
  else
    select app.partner_can_edit(v_actor, p.partner_id) into v_ok from public.partners p where p.partner_id = p_ref_id for update;
  end if;
  perform app.require(coalesce(v_ok, false) or app.places_head(v_actor), 'PLACE_LINK_NOT_AUTHORISED');
  perform app.require(p_place_id is null or exists (
                        select 1 from public.places where place_id = p_place_id and status = 'active'
                           and kind = case when p_kind = 'partner' then 'city' else 'site' end), 'PLACE_NOT_FOUND');
  if p_kind = 'drive' then
    perform app.require(p_place_id is null or exists (select 1 from public.places where place_id = p_place_id
                                                         and coordinator_contact_id is not null and poc_member_id is not null),
                        'PLACE_SITE_NOT_READY');
    update public.drives set site_id = p_place_id, updated_at = now() where drive_id = p_ref_id;
  elsif p_kind = 'issue' then
    update public.issues set site_id = p_place_id where issue_id = p_ref_id;
  else
    update public.partners set city_place_id = p_place_id, updated_at = now() where partner_id = p_ref_id;
  end if;
  if p_place_id is not null then
    perform app.place_event(p_place_id, 'edited', v_actor, p_kind || ' ' || p_ref_id || ' linked');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- api.create_drive gains p_site_id (rule 3 and decision 6). A site must have a coordinator and a
-- POC; picking one fills in the location when none is given. Unchanged otherwise (latest body:
-- 20261206004102_role_groups_and_rate_limits.sql).
drop function api.create_drive(text, text, text, text, timestamptz, timestamptz, text, int, text);
create or replace function api.create_drive(
  p_department_id text, p_kind text, p_title text, p_location text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_details text default '', p_capacity int default null, p_poc_member_id text default null, p_site_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_poc text := coalesce(nullif(btrim(p_poc_member_id), ''), v_actor);
        v_title text; v_location text; v_details text; v_id text; v_site public.places;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(app.can_plan_drives(p_department_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.departments where department_id = p_department_id and status = 'active'), 'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(coalesce(p_kind, '') in ('drive', 'event'), 'DRIVE_KIND_INVALID');
  if p_site_id is not null then
    select * into v_site from public.places where place_id = p_site_id and kind = 'site' and status = 'active';
    perform app.require(found, 'PLACE_NOT_FOUND');
    perform app.require(v_site.coordinator_contact_id is not null and v_site.poc_member_id is not null, 'PLACE_SITE_NOT_READY');
  end if;
  v_title := app.clean_text(p_title, 3, 120, 'DRIVE_TITLE_REQUIRED');
  v_location := app.clean_text(coalesce(nullif(btrim(coalesce(p_location, '')), ''),
                                        case when p_site_id is not null then left(v_site.name || coalesce(', ' || v_site.area, ''), 200) end),
                               3, 200, 'DRIVE_LOCATION_REQUIRED');
  v_details := app.clean_text(p_details, 0, 2000, 'DRIVE_DETAILS_TOO_LONG');
  perform app.require(p_starts_at is not null and p_ends_at is not null, 'DRIVE_TIME_REQUIRED');
  perform app.require(p_starts_at > now(), 'DRIVE_MUST_BE_IN_FUTURE');
  perform app.require(p_ends_at > p_starts_at and p_ends_at <= p_starts_at + interval '12 hours', 'DRIVE_TIMES_INVALID');
  perform app.require(p_capacity is null or p_capacity between 1 and 500, 'DRIVE_CAPACITY_INVALID');
  perform app.require(exists (select 1 from public.members where member_id = v_poc and status = 'active'), 'DRIVE_POC_INVALID');
  insert into public.drives (department_id, kind, title, location, starts_at, ends_at, details, capacity, poc_member_id, created_by_member_id, site_id)
  values (p_department_id, p_kind, v_title, v_location, p_starts_at, p_ends_at, v_details, p_capacity, v_poc, v_actor, p_site_id)
  returning drive_id into v_id;
  perform app.audit('drives', 'drive.created', null, v_id, p_department_id, null,
                    jsonb_build_object('kind', p_kind, 'startsAt', p_starts_at, 'poc', v_poc, 'site', p_site_id));
  if v_poc <> v_actor then
    perform app.notify(v_poc, 'drives', 'drive.poc_assigned', 'You are the POC for a drive',
                       'You own "' || left(v_title, 80) || '" on ' || app.drive_when(p_starts_at) || '. Brief everyone 1–2 days before.',
                       'drives', v_id);
  end if;
  return jsonb_build_object('ok', true, 'driveId', v_id);
end $$;

-- -----------------------------------------------------------------------------
-- api: reading. Names come only through here.
-- -----------------------------------------------------------------------------
-- Every place the member may see, flat, with what the page needs to draw the tree and the board.
create or replace function api.places_overview()
returns table (place_id text, kind text, parent_id text, name text, stage int, stage_entered_on date, paused boolean,
               paused_reason text, lead_name text, area text, poc_member_id text, poc_name text, drive_days text[],
               drive_from time, drive_to time, status text, gate text, gate_status text, checkin_due date,
               partner_name text, can_edit boolean, sites int, next_drive timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_board boolean := app.places_board_member(v_actor);
begin
  return query
    select p.place_id, p.kind, p.parent_id, p.name, p.stage, p.stage_entered_on, p.paused_at is not null,
           case when v_board then p.paused_reason end, l.display_name, p.area, p.poc_member_id, pm.display_name,
           p.drive_days, p.drive_from, p.drive_to, p.status, p.gate, cd.status, app.city_checkin_due(p),
           case when v_board then pt.name end,
           case p.kind when 'site' then app.place_can_keep_site(v_actor, p.place_id)
                       when 'sector' then app.places_expansions(v_actor) or app.places_site_keeper(v_actor)
                       else app.places_expansions(v_actor) end,
           case when p.kind = 'city' then (select count(*)::int from app.city_sites(p.place_id) s where s.status = 'active') end,
           case when p.kind = 'site' then (select min(d.starts_at) from public.drives d
                                            where d.site_id = p.place_id and d.status = 'open' and d.starts_at > now()) end
      from public.places p
      left join public.members l on l.member_id = p.lead_member_id
      left join public.members pm on pm.member_id = p.poc_member_id
      left join public.partners pt on pt.partner_id = p.partner_id
      left join public.council_decisions cd on cd.decision_id = p.gate_decision_id
     where v_board or app.place_on_map(p.place_id)
     order by p.kind = 'state' desc, p.name;
end $$;

create or replace function api.place_detail(p_place_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_board boolean := app.places_board_member(v_actor); v jsonb; p public.places;
begin
  select * into p from public.places where place_id = p_place_id;
  perform app.require(found and (v_board or app.place_on_map(p_place_id)), 'PLACE_NOT_FOUND');
  select jsonb_build_object(
    'place', jsonb_build_object(
      'place_id', p.place_id, 'kind', p.kind, 'parent_id', p.parent_id, 'name', p.name, 'stage', p.stage,
      'stage_entered_on', p.stage_entered_on, 'paused', p.paused_at is not null,
      'paused_reason', case when v_board then p.paused_reason end,
      'lead_member_id', p.lead_member_id, 'lead_name', (select display_name from public.members where member_id = p.lead_member_id),
      'group_link', p.group_link, 'area', p.area, 'poc_member_id', p.poc_member_id,
      'poc_name', (select display_name from public.members where member_id = p.poc_member_id),
      'drive_days', to_jsonb(p.drive_days), 'drive_from', p.drive_from, 'drive_to', p.drive_to,
      'notes', p.notes, 'language', p.language, 'status', p.status,
      'status_reason', case when v_board then p.status_reason end,
      'gate', p.gate, 'gate_decision_id', p.gate_decision_id,
      'gate_status', (select status from public.council_decisions where decision_id = p.gate_decision_id),
      'sustained_on', p.sustained_on, 'checkins_done', p.checkins_done, 'checkin_due', app.city_checkin_due(p),
      'partner_id', case when v_board then p.partner_id end,
      'partner_name', case when v_board then (select name from public.partners where partner_id = p.partner_id) end,
      'coordinator', case when p.partner_id is not null and app.partner_can_read(p.partner_id) then
                       (select jsonb_build_object('contact_id', c.contact_id, 'name', c.name,
                                                  'phone', case when app.partner_can_read_contacts(p.partner_id) then c.phone end,
                                                  'email', case when app.partner_can_read_contacts(p.partner_id) then c.email end)
                          from public.partner_contacts c where c.contact_id = p.coordinator_contact_id) end,
      'city_id', app.place_city(p.place_id),
      'can_edit', case p.kind when 'site' then app.place_can_keep_site(v_actor, p.place_id)
                              when 'sector' then app.places_expansions(v_actor) or app.places_site_keeper(v_actor)
                              else app.places_expansions(v_actor) end,
      'can_tick', p.kind = 'city' and (p.lead_member_id = v_actor or app.places_head(v_actor)
                                       or app.places_head_in_division(v_actor, app.places_expansions_division())),
      'can_set_lead', p.kind in ('city', 'sector') and app.places_head(v_actor),
      'can_set_partner', p.kind = 'site' and (app.places_head(v_actor) or app.partner_register_member(v_actor) or app.partner_head(v_actor)),
      'launch_room', 2 - app.cities_in_launch()),
    'checklist', case when p.kind = 'city' and v_board then app.city_checklist(p.place_id) end,
    'children', coalesce((select jsonb_agg(jsonb_build_object('place_id', c.place_id, 'kind', c.kind, 'name', c.name,
                            'status', c.status, 'area', c.area) order by c.kind, c.name)
                            from public.places c where c.parent_id = p.place_id and (v_board or app.place_on_map(c.place_id))), '[]'),
    'drives', case when p.kind = 'site' then coalesce((select jsonb_agg(jsonb_build_object('drive_id', d.drive_id, 'title', d.title,
                    'starts_at', d.starts_at, 'status', d.status,
                    'going', (select count(*) from public.drive_rsvps r where r.drive_id = d.drive_id and r.status = 'going'),
                    'attended', (select count(*) from public.drive_attendance a where a.drive_id = d.drive_id))
                    order by d.starts_at desc)
                    from (select * from public.drives d0 where d0.site_id = p.place_id order by d0.starts_at desc limit 20) d), '[]') end,
    'partners', case when p.kind = 'city' and v_board then coalesce((select jsonb_agg(jsonb_build_object('partner_id', x.partner_id,
                    'name', x.name, 'stage', x.stage, 'closed', x.closed_at is not null) order by x.name)
                    from public.partners x where x.city_place_id = p.place_id and app.partner_can_read(x.partner_id)), '[]') end,
    'events', case when v_board then coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'from_stage', e.from_stage,
                    'to_stage', e.to_stage, 'by', m.display_name, 'note', e.note, 'at', e.created_at) order by e.created_at desc)
                    from public.place_events e join public.members m on m.member_id = e.actor_member_id
                   where e.place_id = p.place_id), '[]') end)
    into v;
  return v;
end $$;

-- Who may be a site's POC, a lead, and which partners a site may link (for the forms).
create or replace function api.place_people()
returns table (member_id text, display_name text, can_be_poc boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.places_expansions(v_actor) or app.places_site_keeper(v_actor), 'PLACE_NOT_AUTHORISED');
  return query
    select m.member_id, m.display_name,
           exists (select 1 from public.member_departments md where md.member_id = m.member_id
                      and md.department_id = any (app.places_poc_departments()))
      from public.members m where m.status = 'active' order by m.display_name;
end $$;

-- Active sites ready for drives (coordinator and POC), for the site picker on Plan a drive.
create or replace function api.drive_sites()
returns table (place_id text, name text, area text, city text, ready boolean, in_launch boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select s.place_id, s.name, s.area, c.name, s.coordinator_contact_id is not null and s.poc_member_id is not null,
           c.stage in (2, 3)
      from public.places s join public.places c on c.place_id = app.place_city(s.place_id)
     where s.kind = 'site' and s.status = 'active' and c.paused_at is null
       and (app.places_board_member(v_actor) or app.place_on_map(s.place_id))
     order by c.name, s.name;
end $$;

-- -----------------------------------------------------------------------------
-- KPI numbers for Expansions (feature F). City numbers are organisation-wide.
-- -----------------------------------------------------------------------------
alter function app.kpi_metric(text, text, date) rename to kpi_metric_partners;
revoke all on function app.kpi_metric_partners(text, text, date) from public, anon, authenticated;

create or replace function app.kpi_metric_codes()
returns text[] language sql immutable set search_path = '' as $$
  select array['tasks_assigned', 'tasks_approved', 'tasks_overdue', 'tasks_with_deadline_pct', 'reviews_48h_pct',
               'hours_approved', 'hours_reviewed_on_time_pct', 'issues_raised', 'issues_first_response_24h_pct',
               'issues_settled_48h_pct', 'unauthorised_escalations', 'issues_open', 'requests_answered_1wd_pct',
               'drives_held', 'members_active', 'joiners',
               'partner_contacts_same_day_pct', 'partners_checked_in_pct', 'partners_new', 'partners_active',
               'cities_gate_a_30d_pct', 'cities_running_3m_pct', 'cities_in_pipeline', 'city_volunteers_avg']
$$;

create or replace function app.kpi_metric(p_code text, p_department text, p_period date)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (p_period::timestamp at time zone 'Asia/Kolkata');
  v_to   timestamptz := ((p_period + interval '1 month')::timestamp at time zone 'Asia/Kolkata');
  v_end  date := (p_period + interval '1 month')::date;
  v numeric;
begin
  case p_code
  when 'cities_gate_a_30d_pct' then
    -- Cities whose 30 days of scouting ended this month: the share that sent Gate A in time.
    with scout as (
      select e.place_id, e.created_at as started,
             (select min(g.created_at) from public.place_events g
               where g.place_id = e.place_id and g.kind = 'gate_sent' and g.note like 'Gate A%' and g.created_at >= e.created_at) as sent
        from public.place_events e
       where e.kind = 'stage' and e.to_stage = 1
         and e.created_at + interval '30 days' >= v_from and e.created_at + interval '30 days' < v_to)
    select round(100.0 * count(*) filter (where sent is not null and sent <= started + interval '30 days') / nullif(count(*), 0), 1)
      into v from scout;
  when 'cities_running_3m_pct' then
    -- Cities that reached Sustain at least 3 months before the month ended: the share still running.
    select round(100.0 * count(*) filter (where c.stage >= 4 and c.paused_at is null and c.status = 'active') / nullif(count(*), 0), 1)
      into v from public.places c
     where c.kind = 'city' and exists (select 1 from public.place_events e where e.place_id = c.place_id and e.kind = 'stage'
                                          and e.to_stage = 4 and e.created_at < v_to - interval '3 months');
  when 'cities_in_pipeline' then
    select count(*) into v from public.places c where c.kind = 'city' and c.stage < 4 and c.paused_at is null and c.status = 'active';
  when 'city_volunteers_avg' then
    -- Distinct volunteers at each running city's drives this month, averaged over those cities.
    select round(avg(n), 1) into v from (
      select app.place_city(d.site_id) as city, count(distinct a.member_id) as n
        from public.drive_attendance a join public.drives d on d.drive_id = a.drive_id
       where d.site_id is not null and d.starts_at >= v_from and d.starts_at < v_to
       group by 1) x;
  else
    v := app.kpi_metric_partners(p_code, p_department, p_period);
  end case;
  return v;
end $$;
revoke all on function app.kpi_metric(text, text, date) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function app.place_event(text, text, text, text, int, int) from public, anon, authenticated;
revoke all on function app.place_lock(text, text) from public, anon, authenticated;
revoke all on function app.city_checklist(text) from public, anon, authenticated;
revoke all on function app.city_sites(text) from public, anon, authenticated;
revoke all on function app.cities_in_launch() from public, anon, authenticated;
revoke all on function app.places_on_decision() from public, anon, authenticated;
revoke all on function app.places_in_division(text, text) from public, anon;
revoke all on function app.places_head_in_division(text, text) from public, anon;
revoke all on function app.places_board_member(text) from public, anon;
revoke all on function app.places_head(text) from public, anon;
revoke all on function app.places_expansions(text) from public, anon;
revoke all on function app.places_site_keeper(text) from public, anon;
revoke all on function app.place_city(text) from public, anon;
revoke all on function app.place_on_map(text) from public, anon;
revoke all on function app.place_can_read(text) from public, anon;
revoke all on function app.place_can_keep_site(text, text) from public, anon;
grant execute on function app.places_in_division(text, text), app.places_head_in_division(text, text),
  app.places_board_member(text), app.places_head(text), app.places_expansions(text), app.places_site_keeper(text),
  app.place_city(text), app.place_on_map(text), app.place_can_read(text), app.place_can_keep_site(text, text) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.add_place(text, text, text, int, text)',
    'api.rename_place(text, text)',
    'api.update_site(text, text, text, text[], time, time, text, text)',
    'api.set_site_partner(text, text, text)',
    'api.set_site_status(text, text, text)',
    'api.set_place_lead(text, text, text)',
    'api.tick_city_check(text, text, text, text)',
    'api.move_city_stage(text, int, text)',
    'api.send_city_gate(text, text)',
    'api.pause_city(text, text)',
    'api.restart_city(text, int, text)',
    'api.log_city_checkin(text, text)',
    'api.link_place(text, text, text)',
    'api.create_drive(text, text, text, text, timestamptz, timestamptz, text, int, text, text)',
    'api.places_overview()',
    'api.place_detail(text)',
    'api.place_people()',
    'api.drive_sites()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
