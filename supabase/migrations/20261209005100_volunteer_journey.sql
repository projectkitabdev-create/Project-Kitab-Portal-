-- =============================================================================
-- Migration 5100: the volunteer journey (spec: the "Volunteer journey" section of
-- docs/departments/volunteer-management.md, 9 Dec 2026).
--
-- From the deck: fills the form, added and welcomed within 3 days, briefed and first drive,
-- second drive, regular, brings a friend. And "ask new volunteers how they heard about us".
--
-- What this adds:
--   * volunteer_sources: how a volunteer heard about Project Kitab, and who brought them.
--   * api.volunteer_journey: each volunteer added since the welcome timer started, with their
--     stage, drives attended, last drive, how they heard, who brought them, and whether they
--     need a nudge.
--   * api.record_volunteer_source: the Volunteer Management team records how they heard.
--
-- Who sees it (owner, 9 Dec 2026): the same people as the welcome list (app.welcome_reader):
-- Volunteer Management members and heads, the board and HR. That includes each new volunteer's
-- count of drives attended and the date of their last one.
-- =============================================================================

create table public.volunteer_sources (
  member_id            text primary key references public.members(member_id) on delete cascade,
  heard_from           text not null check (heard_from in ('friend', 'social_media', 'university', 'event', 'drive', 'website', 'other')),
  brought_by_member_id text references public.members(member_id) on delete set null,
  recorded_by_member_id text not null references public.members(member_id),
  recorded_at          timestamptz not null default now(),
  check (brought_by_member_id is null or heard_from = 'friend'),
  check (brought_by_member_id is distinct from member_id)
);
create index volunteer_sources_brought_by_idx on public.volunteer_sources (brought_by_member_id);

-- A volunteer the journey covers: a regular member, invited or active, added since the welcome
-- timer started (migration 4900). No 60-day limit: a regular stays on the journey.
create or replace function app.is_journey_volunteer(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
                  where m.member_id = p_member and m.member_type = 'regular_member'
                    and m.status in ('invited', 'active')
                    and m.created_at >= (select c.started_at from public.volunteer_welcome_config c))
$$;

alter table public.volunteer_sources enable row level security;
create policy welcome_readers on public.volunteer_sources for select to authenticated
  using (app.welcome_reader());
revoke all on public.volunteer_sources from anon, authenticated;
grant select on public.volunteer_sources to authenticated;

-- -----------------------------------------------------------------------------
-- API
-- -----------------------------------------------------------------------------
-- Stages, highest first: brought_friend (someone they brought has joined), regular (4 or more
-- drives), second_drive (2 or 3), first_drive (1), welcomed, added.
-- A nudge is due when: welcomed 14 days ago and no drive yet; one drive and none for 30 days;
-- two or three drives and none for 45 days; a regular with none for 60 days.
create or replace function api.volunteer_journey()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.welcome_reader(), 'JOURNEY_NOT_AUTHORISED');
  return coalesce((
    with v as (
      select m.member_id, m.display_name, m.primary_department_id, m.created_at, m.status,
             w.welcomed_at, s.heard_from, s.brought_by_member_id, bb.display_name as brought_by_name,
             (select count(distinct a.drive_id) from public.drive_attendance a
               where a.member_id = m.member_id and a.outcome = 'counted') as drives,
             (select min(d.starts_at) from public.drive_attendance a join public.drives d on d.drive_id = a.drive_id
               where a.member_id = m.member_id and a.outcome = 'counted') as first_drive_at,
             (select max(d.starts_at) from public.drive_attendance a join public.drives d on d.drive_id = a.drive_id
               where a.member_id = m.member_id and a.outcome = 'counted') as last_drive_at,
             (select count(*) from public.volunteer_sources f
               join public.members fm on fm.member_id = f.member_id and fm.status in ('invited', 'active')
               where f.brought_by_member_id = m.member_id) as friends
        from public.members m
        left join public.volunteer_welcomes w on w.member_id = m.member_id
        left join public.volunteer_sources s on s.member_id = m.member_id
        left join public.members bb on bb.member_id = s.brought_by_member_id
       where app.is_journey_volunteer(m.member_id)
    ), staged as (
      select v.*,
             case when v.friends > 0 then 'brought_friend'
                  when v.drives >= 4 then 'regular'
                  when v.drives >= 2 then 'second_drive'
                  when v.drives = 1 then 'first_drive'
                  when v.welcomed_at is not null then 'welcomed'
                  else 'added' end as stage,
             case when v.drives = 0 and v.welcomed_at is not null and v.welcomed_at < now() - interval '14 days'
                    then 'No drive yet, 2 weeks after the welcome'
                  when v.drives = 1 and v.last_drive_at < now() - interval '30 days'
                    then 'No second drive in a month'
                  when v.drives between 2 and 3 and v.last_drive_at < now() - interval '45 days'
                    then 'No drive in 6 weeks'
                  when v.drives >= 4 and v.last_drive_at < now() - interval '60 days'
                    then 'A regular who hasn''t come in 2 months'
                  else null end as nudge
        from v
    )
    select jsonb_agg(jsonb_build_object(
             'memberId', member_id, 'name', display_name, 'departmentId', primary_department_id,
             'addedAt', created_at, 'signedIn', status = 'active', 'welcomedAt', welcomed_at,
             'drives', drives, 'firstDriveAt', first_drive_at, 'lastDriveAt', last_drive_at,
             'heardFrom', heard_from, 'broughtBy', brought_by_member_id, 'broughtByName', brought_by_name,
             'friendsBrought', friends, 'stage', stage, 'nudge', nudge)
           order by (nudge is null), created_at)
      from staged), '[]'::jsonb);
end $$;

-- Records (or corrects) how a volunteer heard about Project Kitab. "Brought by" is a Member ID,
-- as printed on every ID card, and only goes with "a friend".
create or replace function api.record_volunteer_source(p_member_id text, p_heard_from text, p_brought_by text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_by text := nullif(upper(btrim(coalesce(p_brought_by, ''))), '');
  v_by_name text;
  v_old public.volunteer_sources;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.welcome_reader(), 'JOURNEY_NOT_AUTHORISED');
  perform app.require(p_heard_from in ('friend', 'social_media', 'university', 'event', 'drive', 'website', 'other'), 'JOURNEY_SOURCE_INVALID');
  perform app.require(app.is_journey_volunteer(p_member_id), 'JOURNEY_MEMBER_NOT_FOUND');
  if v_by is not null then
    perform app.require(p_heard_from = 'friend', 'JOURNEY_BROUGHT_BY_INVALID');
    perform app.require(v_by <> p_member_id, 'JOURNEY_BROUGHT_BY_INVALID');
    select display_name into v_by_name from public.members where member_id = v_by and status in ('invited', 'active');
    perform app.require(v_by_name is not null, 'JOURNEY_BROUGHT_BY_NOT_FOUND');
  end if;

  select * into v_old from public.volunteer_sources where member_id = p_member_id for update;
  if found and v_old.heard_from = p_heard_from and v_old.brought_by_member_id is not distinct from v_by then
    return jsonb_build_object('ok', true, 'unchanged', true);
  end if;
  insert into public.volunteer_sources (member_id, heard_from, brought_by_member_id, recorded_by_member_id)
  values (p_member_id, p_heard_from, v_by, v_actor)
  on conflict (member_id) do update set heard_from = excluded.heard_from, brought_by_member_id = excluded.brought_by_member_id,
    recorded_by_member_id = excluded.recorded_by_member_id, recorded_at = now();
  perform app.audit('volunteers', 'journey.source_recorded', p_member_id, p_member_id, null, null,
                    jsonb_build_object('heardFrom', p_heard_from, 'broughtBy', v_by));
  return jsonb_build_object('ok', true, 'memberId', p_member_id, 'broughtByName', v_by_name);
end $$;

revoke execute on function app.is_journey_volunteer(text) from public, anon, authenticated;
revoke execute on function api.volunteer_journey() from public, anon;
revoke execute on function api.record_volunteer_source(text, text, text) from public, anon;
grant execute on function api.volunteer_journey() to authenticated;
grant execute on function api.record_volunteer_source(text, text, text) to authenticated;
