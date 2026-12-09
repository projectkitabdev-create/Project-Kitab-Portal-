-- =============================================================================
-- Migration 5000: the briefing pack for drives and events (spec: the "Briefing pack and check-in
-- by role" section of docs/departments/volunteer-management.md, 9 Dec 2026).
--
-- From the event kit and the four-step plan: before a drive, everyone going gets the reporting
-- point, the venue map, the dress code, what to bring, who to call on the day and the drive's
-- group. "No briefing, no drive": a drive can't be marked briefed until its pack is written.
--
-- What this adds:
--   * drive_briefs: one pack per drive.
--   * api.save_drive_brief: the drive's managers write or change it while the drive is open.
--   * api.mark_drive_briefed now needs the pack, and tells everyone going that it's ready.
--
-- Who sees the pack: the drive's managers and the people going. It can hold a phone number
-- ("who to call on the day"), so it is not shown to every member like the drive itself.
-- =============================================================================

create table public.drive_briefs (
  drive_id         text primary key references public.drives(drive_id) on delete cascade,
  reporting_point  text not null check (length(reporting_point) between 3 and 200),
  map_url          text check (map_url is null or (map_url ~* '^https://[^\s]+$' and length(map_url) <= 500)),
  dress_code       text not null default '' check (length(dress_code) <= 200),
  bring            text not null default '' check (length(bring) <= 300),
  contact          text not null check (length(contact) between 3 and 200),
  group_url        text check (group_url is null or (group_url ~* '^https://[^\s]+$' and length(group_url) <= 500)),
  notes            text not null default '' check (length(notes) <= 1000),
  updated_by_member_id text not null references public.members(member_id),
  updated_at       timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
create or replace function app.is_going_to_drive(p_drive_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.drive_rsvps r
                  where r.drive_id = p_drive_id and r.member_id = app.current_member_id() and r.status = 'going')
$$;

alter table public.drive_briefs enable row level security;
create policy going_or_manager on public.drive_briefs for select to authenticated
  using (app.can_manage_drive(drive_id) or app.is_going_to_drive(drive_id));
revoke all on public.drive_briefs from anon, authenticated;
grant select on public.drive_briefs to authenticated;

-- -----------------------------------------------------------------------------
-- API
-- -----------------------------------------------------------------------------
create or replace function api.save_drive_brief(
  p_drive_id text, p_reporting_point text, p_contact text, p_map_url text default null, p_dress_code text default '',
  p_bring text default '', p_group_url text default null, p_notes text default '')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_d public.drives := app.managed_drive(p_drive_id);
  v_old public.drive_briefs;
  v_point text; v_contact text; v_map text; v_dress text; v_bring text; v_group text; v_notes text;
  r record;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
  v_point   := app.clean_text(p_reporting_point, 3, 200, 'DRIVE_BRIEF_POINT_REQUIRED');
  v_contact := app.clean_text(p_contact, 3, 200, 'DRIVE_BRIEF_CONTACT_REQUIRED');
  v_dress   := app.clean_text(p_dress_code, 0, 200, 'DRIVE_BRIEF_TOO_LONG');
  v_bring   := app.clean_text(p_bring, 0, 300, 'DRIVE_BRIEF_TOO_LONG');
  v_notes   := app.clean_text(p_notes, 0, 1000, 'DRIVE_BRIEF_TOO_LONG');
  v_map     := nullif(btrim(coalesce(p_map_url, '')), '');
  v_group   := nullif(btrim(coalesce(p_group_url, '')), '');
  perform app.require(v_map is null or (v_map ~* '^https://[^\s]+$' and length(v_map) <= 500), 'DRIVE_BRIEF_LINK_INVALID');
  perform app.require(v_group is null or (v_group ~* '^https://[^\s]+$' and length(v_group) <= 500), 'DRIVE_BRIEF_LINK_INVALID');

  select * into v_old from public.drive_briefs where drive_id = p_drive_id for update;
  if found and v_old.reporting_point = v_point and v_old.contact = v_contact and v_old.map_url is not distinct from v_map
     and v_old.dress_code = v_dress and v_old.bring = v_bring and v_old.group_url is not distinct from v_group and v_old.notes = v_notes then
    return jsonb_build_object('ok', true, 'unchanged', true);
  end if;

  insert into public.drive_briefs (drive_id, reporting_point, map_url, dress_code, bring, contact, group_url, notes, updated_by_member_id)
  values (p_drive_id, v_point, v_map, v_dress, v_bring, v_contact, v_group, v_notes, v_actor)
  on conflict (drive_id) do update set reporting_point = excluded.reporting_point, map_url = excluded.map_url,
    dress_code = excluded.dress_code, bring = excluded.bring, contact = excluded.contact, group_url = excluded.group_url,
    notes = excluded.notes, updated_by_member_id = excluded.updated_by_member_id, updated_at = now();

  -- Once everyone has been briefed, a change reaches them too.
  if v_d.briefed_at is not null then
    for r in select member_id from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and member_id <> v_actor loop
      perform app.notify(r.member_id, 'drives', 'drive.brief_changed', 'Briefing changed: ' || v_d.title,
        'The briefing for ' || v_d.title || ' has changed. Read it again before you go.', 'drives', p_drive_id);
    end loop;
  end if;
  perform app.audit('drives', case when v_old.drive_id is null then 'drive.brief_written' else 'drive.brief_changed' end,
                    null, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true, 'driveId', p_drive_id);
end $$;

-- "No briefing, no drive": the pack comes first, and everyone going is told it's ready.
create or replace function api.mark_drive_briefed(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id); r record;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  if v_d.briefed_at is not null then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  perform app.require(exists (select 1 from public.drive_briefs where drive_id = p_drive_id), 'DRIVE_BRIEF_MISSING');
  update public.drives set briefed_at = now(), briefed_by_member_id = v_actor, updated_at = now() where drive_id = p_drive_id;
  for r in select member_id from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and member_id <> v_actor loop
    perform app.notify(r.member_id, 'drives', 'drive.briefed', 'Your briefing: ' || v_d.title,
      'Where to report, what to wear and bring, and who to call on the day. Read it before you go.', 'drives', p_drive_id);
  end loop;
  perform app.audit('drives', 'drive.briefed', null, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true, 'briefedAt', now());
end $$;

revoke execute on function api.save_drive_brief(text, text, text, text, text, text, text, text) from public, anon;
grant execute on function api.save_drive_brief(text, text, text, text, text, text, text, text) to authenticated;
