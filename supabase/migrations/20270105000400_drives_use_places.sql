-- =============================================================================
-- Drives happen at locations from the Places page (owner, 23 Dec 2026). Spec: docs/departments/places-register.md.
--  1. Only leadership adds places: heads in Programs and Education (Volunteer Management is one of its
--     departments), Campaigns leadership, Integrated Operations, and the Executive Council (with the
--     Managing Trustee). Expansions keeps its board, its checklists and the sites it already kept.
--  2. A new drive names its site. The address and map pin come from the site and follow it. Events keep
--     a typed location. Drives planned before this keep the text they have.
--  3. A site's POC can schedule a drive at that site and owns it. A site needs a POC to host, no coordinator.
--  4. A new drive is open to on-field volunteers from the start. They see the sector and city, never the
--     address, until they have a place. The drive lead can still close it to them.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Who adds places
-- ---------------------------------------------------------------------------
create or replace function app.places_adder(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (app.places_head(p_member)
          or app.member_in_group(p_member, 'places_member')   -- Integrated Operations and Campaigns leadership
          or app.places_head_in_division(p_member, 'programs_education')
          or app.member_in_group(p_member, 'department_head', 'volunteer_management'))
$$;

-- Whoever adds a site can also set its POC, drive days, notes and status.
create or replace function app.places_site_keeper(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.places_adder(p_member)
     or app.places_head_in_division(p_member, app.places_expansions_division()))
$$;

-- A division's director may belong to none of its departments, and must see the cities to add to.
create or replace function app.places_board_member(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null
     and exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active')
     and (exists (select 1 from public.member_departments md join public.departments d on d.department_id = md.department_id
                   where md.member_id = p_member and d.division_id = any (app.places_divisions()))
          or app.member_in_group(p_member, 'places_member') or app.member_in_group(p_member, 'places_reader')
          or app.member_in_group(p_member, 'board') or app.places_adder(p_member))
$$;

-- Latest body: 20261208004500_places_register.sql. Only the access check changes.
create or replace function api.add_place(p_kind text, p_parent_id text, p_name text, p_stage int default null,
                                         p_area text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_name text; v_parent public.places; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.places_adder(v_actor), 'PLACE_ADD_NOT_AUTHORISED');
  perform app.require(p_kind in ('state', 'city', 'sector', 'site'), 'PLACE_KIND_INVALID');
  v_name := app.clean_text(p_name, 2, 120, 'PLACE_NAME_INVALID');
  if p_kind <> 'state' then
    select * into v_parent from public.places where place_id = p_parent_id;
    perform app.require(found and v_parent.status = 'active'
                        and (p_kind = 'city' and v_parent.kind = 'state'
                             or p_kind = 'sector' and v_parent.kind = 'city'
                             or p_kind = 'site' and v_parent.kind in ('city', 'sector')), 'PLACE_PARENT_INVALID');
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

-- ---------------------------------------------------------------------------
-- 2. A drive's address, pin and volunteer area come from its site
-- ---------------------------------------------------------------------------
create or replace function app.site_address(p_name text, p_area text)
returns text language sql immutable set search_path = '' as $$
  select left(p_name || coalesce(', ' || p_area, ''), 200)
$$;

-- What volunteers see before they have a place: the sector and city. Never the site's name or its own
-- area text, which can be a landmark.
create or replace function app.site_public_area(p_site text)
returns text language sql stable security definer set search_path = '' as $$
  select left(case when up.kind = 'sector' then up.name || ', ' else '' end || c.name, 80)
    from public.places s join public.places up on up.place_id = s.parent_id
    join public.places c on c.place_id = app.place_city(s.place_id)
   where s.place_id = p_site and s.kind = 'site'
$$;

-- An active site in a city that is not paused, with its POC set. A site coordinator is no longer needed
-- to host a drive (owner, 23 Dec 2026).
create or replace function app.ready_site(p_site text)
returns public.places language plpgsql stable security definer set search_path = '' as $$
declare v public.places;
begin
  select s.* into v from public.places s join public.places c on c.place_id = app.place_city(s.place_id)
   where s.place_id = p_site and s.kind = 'site' and s.status = 'active' and c.paused_at is null;
  perform app.require(found, 'PLACE_NOT_FOUND');
  perform app.require(v.poc_member_id is not null, 'PLACE_SITE_NOT_READY');
  return v;
end $$;

-- Coming drives follow their site when it is renamed or its area or pin changes, unless the drive was
-- given its own.
create or replace function app.drives_follow_site()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.drives d
     set location = case when d.location = app.site_address(old.name, old.area) then app.site_address(new.name, new.area) else d.location end,
         lat = case when (d.lat, d.lng) is not distinct from (old.lat, old.lng) then new.lat else d.lat end,
         lng = case when (d.lat, d.lng) is not distinct from (old.lat, old.lng) then new.lng else d.lng end,
         updated_at = now()
   where d.site_id = new.place_id and d.status = 'open' and d.starts_at > now();
  return null;
end $$;
create trigger drives_follow_site after update of name, area, lat, lng on public.places
  for each row when (new.kind = 'site' and (old.name, old.area, old.lat, old.lng) is distinct from (new.name, new.area, new.lat, new.lng))
  execute function app.drives_follow_site();

-- ---------------------------------------------------------------------------
-- 3 and 4. Planning a drive. Latest body: 20261208004500_places_register.sql.
-- ---------------------------------------------------------------------------
create or replace function api.create_drive(
  p_department_id text, p_kind text, p_title text, p_location text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_details text default '', p_capacity int default null, p_poc_member_id text default null, p_site_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_poc text; v_dept text := p_department_id;
        v_title text; v_location text; v_details text; v_id text; v_site public.places; v_open boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  if app.can_plan_drives(p_department_id) is not true then
    -- A site's own POC: a drive at that site, theirs to run, under Volunteer Management.
    perform app.require(p_kind = 'drive' and exists (select 1 from public.places where place_id = p_site_id and kind = 'site' and poc_member_id = v_actor),
                        'DRIVE_ACTION_NOT_AUTHORISED');
    perform app.require(coalesce(nullif(btrim(p_poc_member_id), ''), v_actor) = v_actor, 'DRIVE_ACTION_NOT_AUTHORISED');
    v_dept := 'volunteer_management';
  end if;
  perform app.require(exists (select 1 from public.departments where department_id = v_dept and status = 'active'), 'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(coalesce(p_kind, '') in ('drive', 'event'), 'DRIVE_KIND_INVALID');
  perform app.require(p_kind = 'event' or p_site_id is not null, 'DRIVE_SITE_REQUIRED');
  if p_site_id is not null then v_site := app.ready_site(p_site_id); end if;
  v_title := app.clean_text(p_title, 3, 120, 'DRIVE_TITLE_REQUIRED');
  -- A drive's address is always its site's. An event may still type one.
  v_location := app.clean_text(case when p_kind = 'drive' then app.site_address(v_site.name, v_site.area)
                                    else coalesce(nullif(btrim(coalesce(p_location, '')), ''),
                                                  case when p_site_id is not null then app.site_address(v_site.name, v_site.area) end) end,
                               3, 200, 'DRIVE_LOCATION_REQUIRED');
  v_details := app.clean_text(p_details, 0, 2000, 'DRIVE_DETAILS_TOO_LONG');
  perform app.require(p_starts_at is not null and p_ends_at is not null, 'DRIVE_TIME_REQUIRED');
  perform app.require(p_starts_at > now(), 'DRIVE_MUST_BE_IN_FUTURE');
  perform app.require(p_ends_at > p_starts_at and p_ends_at <= p_starts_at + interval '12 hours', 'DRIVE_TIMES_INVALID');
  perform app.require(p_capacity is null or p_capacity between 1 and 500, 'DRIVE_CAPACITY_INVALID');
  v_poc := coalesce(nullif(btrim(p_poc_member_id), ''), v_site.poc_member_id, v_actor);
  perform app.require(exists (select 1 from public.members where member_id = v_poc and status = 'active'), 'DRIVE_POC_INVALID');
  v_open := p_kind = 'drive';
  insert into public.drives (department_id, kind, title, location, starts_at, ends_at, details, capacity, poc_member_id, created_by_member_id, site_id,
                             lat, lng, volunteers_welcome, volunteer_area)
  values (v_dept, p_kind, v_title, v_location, p_starts_at, p_ends_at, v_details, p_capacity, v_poc, v_actor, p_site_id,
          v_site.lat, v_site.lng, v_open, case when v_open then app.site_public_area(p_site_id) end)
  returning drive_id into v_id;
  perform app.audit('drives', 'drive.created', null, v_id, v_dept, null,
                    jsonb_build_object('kind', p_kind, 'startsAt', p_starts_at, 'poc', v_poc, 'site', p_site_id, 'volunteers', v_open));
  if v_poc <> v_actor then
    perform app.notify(v_poc, 'drives', 'drive.poc_assigned', 'You are the POC for a drive',
                       'You own "' || left(v_title, 80) || '" on ' || app.drive_when(p_starts_at) || '. Brief everyone 1–2 days before.',
                       'drives', v_id);
  end if;
  return jsonb_build_object('ok', true, 'driveId', v_id);
end $$;

-- A drive planned before this rule can be given its site: its address, pin and area then come from it.
-- A drive can change site but not lose it. Issues and partners are unchanged.
create or replace function api.link_place(p_kind text, p_ref_id text, p_place_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_ok boolean; v_d public.drives; v_site public.places;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_kind in ('drive', 'issue', 'partner'), 'PLACE_LINK_KIND_INVALID');
  if p_kind = 'drive' then
    select * into v_d from public.drives where drive_id = p_ref_id for update;
    v_ok := found and (app.is_department_head(v_d.department_id) or v_d.poc_member_id = v_actor or app.can_manage_drive(v_d.drive_id));
  elsif p_kind = 'issue' then
    select i.raised_by_member_id = v_actor or app.can_see_issue(i.issue_id) into v_ok from public.issues i where i.issue_id = p_ref_id for update;
  else
    select app.partner_can_edit(v_actor, p.partner_id) into v_ok from public.partners p where p.partner_id = p_ref_id for update;
  end if;
  perform app.require(coalesce(v_ok, false) or app.places_head(v_actor), 'PLACE_LINK_NOT_AUTHORISED');
  if p_kind = 'drive' then
    perform app.require(v_d.drive_id is not null, 'DRIVE_NOT_FOUND');
    perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
    perform app.require(p_place_id is not null or v_d.kind = 'event', 'DRIVE_SITE_REQUIRED');
    if p_place_id is null then
      update public.drives set site_id = null, updated_at = now() where drive_id = p_ref_id;
    else
      v_site := app.ready_site(p_place_id);
      update public.drives set site_id = p_place_id, location = app.site_address(v_site.name, v_site.area), lat = v_site.lat, lng = v_site.lng,
             volunteer_area = case when volunteers_welcome then app.site_public_area(p_place_id) else volunteer_area end, updated_at = now()
       where drive_id = p_ref_id;
    end if;
  else
    perform app.require(p_place_id is null or exists (
                          select 1 from public.places where place_id = p_place_id and status = 'active'
                             and kind = case when p_kind = 'partner' then 'city' else 'site' end), 'PLACE_NOT_FOUND');
    if p_kind = 'issue' then
      update public.issues set site_id = p_place_id where issue_id = p_ref_id;
    else
      update public.partners set city_place_id = p_place_id, updated_at = now() where partner_id = p_ref_id;
    end if;
  end if;
  if p_place_id is not null then
    perform app.place_event(p_place_id, 'edited', v_actor, p_kind || ' ' || p_ref_id || ' linked');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Opening an older drive to volunteers needs its site first. Latest body: 20270105000200.
create or replace function api.set_drive_volunteers(p_drive_id text, p_open boolean, p_area text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
  perform app.require(p_open is not null, 'DRIVE_NOT_OPEN');
  if p_open then
    perform app.require(v_d.site_id is not null or v_d.kind = 'event', 'DRIVE_SITE_REQUIRED');
    update public.drives set volunteers_welcome = true, volunteer_area = app.clean_text(p_area, 2, 80, 'DRIVE_VOLUNTEER_AREA_REQUIRED'), updated_at = now() where drive_id = p_drive_id;
  else
    perform app.require(not exists (select 1 from public.volunteer_signups where drive_id = p_drive_id and status = 'going'), 'DRIVE_HAS_VOLUNTEERS');
    update public.drives set volunteers_welcome = false, updated_at = now() where drive_id = p_drive_id;
  end if;
  perform app.audit('drives', case when p_open then 'drive.volunteers_opened' else 'drive.volunteers_closed' end, null, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true);
end $$;

-- The site picker also says who each site's POC is, so a POC is offered their own sites.
drop function api.drive_sites();
create function api.drive_sites()
returns table (place_id text, name text, area text, city text, ready boolean, in_launch boolean, poc_member_id text, poc_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select s.place_id, s.name, s.area, c.name, s.poc_member_id is not null,
           c.stage in (2, 3), s.poc_member_id, m.display_name
      from public.places s join public.places c on c.place_id = app.place_city(s.place_id)
      left join public.members m on m.member_id = s.poc_member_id
     where s.kind = 'site' and s.status = 'active' and c.paused_at is null
       and (app.places_board_member(v_actor) or app.place_on_map(s.place_id) or s.poc_member_id = v_actor)
     order by c.name, s.name;
end $$;

revoke all on function api.drive_sites() from public, anon;
grant execute on function api.drive_sites() to authenticated;
revoke all on function app.places_adder(text), app.site_public_area(text), app.ready_site(text), app.site_address(text, text), app.drives_follow_site()
  from public, anon, authenticated;
