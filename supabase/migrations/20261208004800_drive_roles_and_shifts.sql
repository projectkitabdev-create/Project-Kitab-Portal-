-- =============================================================================
-- Migration 4800: roles and shifts on drives and events (spec: "Roles and shifts" in
-- docs/departments/volunteer-management.md, 8 Dec 2026).
--
-- The Volunteer Management plan for events: one week before, assign roles and shifts and keep
-- backups on standby. This adds:
--   * drive_shifts: a role with its own times and number of places ("Registration desk,
--     09:30 to 11:00, 2 places"). Shifts can start up to 3 hours before the drive and end up to
--     2 hours after it, for set-up and clean-up.
--   * drive_shift_members: who is on each shift, either in one of its places or as a backup
--     (at most 5 backups a shift).
--
-- Rules:
--   * Only the drive's managers (its POC, its department's leaders, or organisation-wide work
--     authority: app.can_manage_drive) add, change and remove shifts and put people on them, while
--     the drive is open and has not ended.
--   * Only someone who said they're going can be put on a shift. Nobody is in two places on
--     shifts that overlap.
--   * The volunteer is told when they're put on a shift, moved to backup, taken off, or when their
--     shift changes or is removed.
--   * Pulling out of the drive takes the volunteer off its shifts. If that leaves a place empty,
--     the POC is told, with the number of backups on that shift.
--
-- Who sees what: shift roles, times and places are visible to every active member, like the
-- drive itself. Who is on a shift is visible only to that person and to the drive's managers,
-- the same people who already see the drive's register. Nobody new sees member data.
-- =============================================================================

create table public.drive_shifts (
  shift_id             text primary key default app.new_id('SHF-', 12),
  drive_id             text not null references public.drives(drive_id) on delete cascade,
  role                 text not null check (length(role) between 2 and 60),
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,
  places               int not null check (places between 1 and 100),
  notes                text not null default '' check (length(notes) <= 300),
  created_by_member_id text not null references public.members(member_id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint drive_shift_times check (ends_at > starts_at)
);
create index drive_shifts_drive_idx on public.drive_shifts (drive_id, starts_at);

create table public.drive_shift_members (
  shift_id              text not null references public.drive_shifts(shift_id) on delete cascade,
  drive_id              text not null references public.drives(drive_id) on delete cascade,
  member_id             text not null references public.members(member_id),
  backup                boolean not null default false,
  assigned_by_member_id text not null references public.members(member_id),
  assigned_at           timestamptz not null default now(),
  primary key (shift_id, member_id)
);
create index drive_shift_members_member_idx on public.drive_shift_members (member_id);
create index drive_shift_members_drive_idx on public.drive_shift_members (drive_id);

alter table public.drive_shifts enable row level security;
alter table public.drive_shift_members enable row level security;
create policy member_read on public.drive_shifts for select to authenticated using (app.is_active_member());
create policy self_or_manager on public.drive_shift_members for select to authenticated
  using (member_id = app.current_member_id() or app.can_manage_drive(drive_id));
revoke all on public.drive_shifts, public.drive_shift_members from anon, authenticated;
grant select on public.drive_shifts, public.drive_shift_members to authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
-- "Registration desk, 9:30 to 11:00" in India time.
create or replace function app.drive_shift_label(p_role text, p_starts_at timestamptz, p_ends_at timestamptz)
returns text language sql stable set search_path = '' as $$
  select p_role || ', ' || to_char(p_starts_at at time zone 'Asia/Kolkata', 'FMHH24:MI') || ' to '
         || to_char(p_ends_at at time zone 'Asia/Kolkata', 'FMHH24:MI')
$$;

-- The shift and its drive, locked, for someone allowed to manage it, while the drive is open.
create or replace function app.managed_drive_shift(p_shift_id text)
returns public.drive_shifts language plpgsql volatile security definer set search_path = '' as $$
declare v public.drive_shifts; v_d public.drives;
begin
  select * into v from public.drive_shifts where shift_id = p_shift_id for update;
  perform app.require(found, 'DRIVE_SHIFT_NOT_FOUND');
  v_d := app.managed_drive(v.drive_id);
  perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
  return v;
end $$;

-- True when the member already has a place (not a backup) on another shift of the drive that
-- overlaps the given times.
create or replace function app.drive_shift_clash(p_drive_id text, p_member_id text, p_except_shift text,
                                                 p_starts_at timestamptz, p_ends_at timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.drive_shift_members m
    join public.drive_shifts s on s.shift_id = m.shift_id
    where m.drive_id = p_drive_id and m.member_id = p_member_id and not m.backup
      and s.shift_id <> coalesce(p_except_shift, '')
      and s.starts_at < p_ends_at and s.ends_at > p_starts_at)
$$;

-- -----------------------------------------------------------------------------
-- api: shifts
-- -----------------------------------------------------------------------------
-- Add a shift (p_shift_id null) or change one.
create or replace function api.save_drive_shift(
  p_drive_id text, p_role text, p_starts_at timestamptz, p_ends_at timestamptz, p_places int,
  p_notes text default '', p_shift_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_old public.drive_shifts; v_role text; v_notes text;
        v_id text; v_taken int; v_member text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  if p_shift_id is not null then
    v_old := app.managed_drive_shift(p_shift_id);
    perform app.require(v_old.drive_id = p_drive_id, 'DRIVE_SHIFT_NOT_FOUND');
  end if;
  v_d := app.managed_drive(p_drive_id);
  perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
  v_role := app.clean_text(p_role, 2, 60, 'DRIVE_SHIFT_ROLE_REQUIRED');
  v_notes := btrim(coalesce(p_notes, ''));
  perform app.require(length(v_notes) <= 300, 'DRIVE_SHIFT_NOTES_TOO_LONG');
  perform app.require(p_starts_at is not null and p_ends_at is not null and p_ends_at > p_starts_at
                      and p_starts_at >= v_d.starts_at - interval '3 hours' and p_ends_at <= v_d.ends_at + interval '2 hours',
                      'DRIVE_SHIFT_TIMES_INVALID');
  perform app.require(p_places between 1 and 100, 'DRIVE_SHIFT_PLACES_INVALID');

  if p_shift_id is null then
    perform app.require((select count(*) from public.drive_shifts where drive_id = p_drive_id) < 30, 'DRIVE_SHIFT_LIMIT');
    insert into public.drive_shifts (drive_id, role, starts_at, ends_at, places, notes, created_by_member_id)
    values (p_drive_id, v_role, p_starts_at, p_ends_at, p_places, v_notes, v_actor)
    returning shift_id into v_id;
    perform app.audit('drives', 'drive.shift_added', null, p_drive_id, v_d.department_id, null,
                      jsonb_build_object('shiftId', v_id, 'role', v_role, 'places', p_places));
    return jsonb_build_object('ok', true, 'shiftId', v_id);
  end if;

  select count(*) into v_taken from public.drive_shift_members where shift_id = p_shift_id and not backup;
  perform app.require(p_places >= v_taken, 'DRIVE_SHIFT_PLACES_BELOW_ASSIGNED');
  perform app.require(not exists (
    select 1 from public.drive_shift_members m where m.shift_id = p_shift_id and not m.backup
      and app.drive_shift_clash(p_drive_id, m.member_id, p_shift_id, p_starts_at, p_ends_at)), 'DRIVE_SHIFT_OVERLAP');
  update public.drive_shifts set role = v_role, starts_at = p_starts_at, ends_at = p_ends_at, places = p_places,
         notes = v_notes, updated_at = now()
   where shift_id = p_shift_id;
  perform app.audit('drives', 'drive.shift_changed', null, p_drive_id, v_d.department_id, null,
                    jsonb_build_object('shiftId', p_shift_id, 'role', v_role, 'places', p_places));
  if v_old.role <> v_role or v_old.starts_at <> p_starts_at or v_old.ends_at <> p_ends_at then
    for v_member in select member_id from public.drive_shift_members where shift_id = p_shift_id and member_id <> v_actor loop
      perform app.notify(v_member, 'drives', 'drive.shift_changed', 'Your shift changed',
                         'For "' || left(v_d.title, 80) || '" you are now on ' || app.drive_shift_label(v_role, p_starts_at, p_ends_at) || '.',
                         'drives', p_drive_id);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'shiftId', p_shift_id);
end $$;

create or replace function api.delete_drive_shift(p_shift_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_s public.drive_shifts; v_d public.drives; v_member text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_s := app.managed_drive_shift(p_shift_id);
  select * into v_d from public.drives where drive_id = v_s.drive_id;
  for v_member in select member_id from public.drive_shift_members where shift_id = p_shift_id and member_id <> v_actor loop
    perform app.notify(v_member, 'drives', 'drive.shift_removed', 'A shift was removed',
                       'The ' || app.drive_shift_label(v_s.role, v_s.starts_at, v_s.ends_at) || ' shift for "' || left(v_d.title, 80)
                       || '" was removed. You are still going to the ' || v_d.kind || '.', 'drives', v_s.drive_id);
  end loop;
  delete from public.drive_shifts where shift_id = p_shift_id;
  perform app.audit('drives', 'drive.shift_removed', null, v_s.drive_id, v_d.department_id, null,
                    jsonb_build_object('shiftId', p_shift_id, 'role', v_s.role));
  return jsonb_build_object('ok', true);
end $$;

-- Put someone on a shift, in a place or as a backup. Calling it again switches between the two.
create or replace function api.assign_drive_shift(p_shift_id text, p_member_id text, p_backup boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_s public.drive_shifts; v_d public.drives; v_cur public.drive_shift_members;
        v_backup boolean := coalesce(p_backup, false);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_s := app.managed_drive_shift(p_shift_id);
  select * into v_d from public.drives where drive_id = v_s.drive_id;
  perform app.require(exists (select 1 from public.drive_rsvps where drive_id = v_s.drive_id and member_id = p_member_id and status = 'going'),
                      'DRIVE_SHIFT_MEMBER_NOT_GOING');
  select * into v_cur from public.drive_shift_members where shift_id = p_shift_id and member_id = p_member_id;
  if found and v_cur.backup = v_backup then
    return jsonb_build_object('ok', true, 'unchanged', true);
  end if;
  if v_backup then
    perform app.require((select count(*) from public.drive_shift_members where shift_id = p_shift_id and backup) < 5, 'DRIVE_SHIFT_BACKUPS_FULL');
  else
    perform app.require((select count(*) from public.drive_shift_members where shift_id = p_shift_id and not backup) < v_s.places, 'DRIVE_SHIFT_FULL');
    perform app.require(not app.drive_shift_clash(v_s.drive_id, p_member_id, p_shift_id, v_s.starts_at, v_s.ends_at), 'DRIVE_SHIFT_OVERLAP');
  end if;
  insert into public.drive_shift_members (shift_id, drive_id, member_id, backup, assigned_by_member_id)
  values (p_shift_id, v_s.drive_id, p_member_id, v_backup, v_actor)
  on conflict (shift_id, member_id) do update set backup = excluded.backup, assigned_by_member_id = excluded.assigned_by_member_id, assigned_at = now();
  perform app.audit('drives', 'drive.shift_assigned', p_member_id, v_s.drive_id, v_d.department_id, null,
                    jsonb_build_object('shiftId', p_shift_id, 'role', v_s.role, 'backup', v_backup));
  if p_member_id <> v_actor then
    perform app.notify(p_member_id, 'drives', 'drive.shift_assigned',
                       case when v_backup then 'You''re a backup' else 'You have a shift' end,
                       case when v_backup then 'You''re on standby for ' else 'You''re on ' end
                       || app.drive_shift_label(v_s.role, v_s.starts_at, v_s.ends_at) || ' at "' || left(v_d.title, 80) || '".',
                       'drives', v_s.drive_id);
  end if;
  return jsonb_build_object('ok', true, 'backup', v_backup);
end $$;

create or replace function api.unassign_drive_shift(p_shift_id text, p_member_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_s public.drive_shifts; v_d public.drives;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_s := app.managed_drive_shift(p_shift_id);
  select * into v_d from public.drives where drive_id = v_s.drive_id;
  delete from public.drive_shift_members where shift_id = p_shift_id and member_id = p_member_id;
  perform app.require(found, 'DRIVE_SHIFT_MEMBER_NOT_FOUND');
  perform app.audit('drives', 'drive.shift_unassigned', p_member_id, v_s.drive_id, v_d.department_id, null,
                    jsonb_build_object('shiftId', p_shift_id, 'role', v_s.role));
  if p_member_id <> v_actor then
    perform app.notify(p_member_id, 'drives', 'drive.shift_unassigned', 'You were taken off a shift',
                       'You''re no longer on ' || app.drive_shift_label(v_s.role, v_s.starts_at, v_s.ends_at) || ' at "'
                       || left(v_d.title, 80) || '". You are still going.', 'drives', v_s.drive_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Pulling out of a drive takes the volunteer off its shifts and tells the POC about any gap.
-- -----------------------------------------------------------------------------
create or replace function app.drive_rsvp_cancelled_shifts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_d public.drives; v_gap record;
begin
  if new.status = 'cancelled' and old.status = 'going' then
    select * into v_d from public.drives where drive_id = new.drive_id;
    for v_gap in
      select s.role, s.starts_at, s.ends_at,
             (select count(*) from public.drive_shift_members b where b.shift_id = s.shift_id and b.backup) as backups
      from public.drive_shift_members m join public.drive_shifts s on s.shift_id = m.shift_id
      where m.drive_id = new.drive_id and m.member_id = new.member_id and not m.backup
    loop
      if v_d.poc_member_id <> new.member_id then
        perform app.notify(v_d.poc_member_id, 'drives', 'drive.shift_gap', 'A shift has a gap',
                           'Someone on ' || app.drive_shift_label(v_gap.role, v_gap.starts_at, v_gap.ends_at) || ' pulled out of "'
                           || left(v_d.title, 80) || '". '
                           || case when v_gap.backups > 0 then v_gap.backups || ' on backup for it.' else 'Nobody is on backup for it.' end,
                           'drives', new.drive_id);
      end if;
    end loop;
    delete from public.drive_shift_members where drive_id = new.drive_id and member_id = new.member_id;
  end if;
  return new;
end $$;
create trigger drive_rsvp_cancelled_shifts after update of status on public.drive_rsvps
  for each row execute function app.drive_rsvp_cancelled_shifts();

revoke all on function app.drive_rsvp_cancelled_shifts() from public, anon, authenticated;
revoke all on function app.managed_drive_shift(text) from public, anon, authenticated;
revoke all on function app.drive_shift_clash(text, text, text, timestamptz, timestamptz) from public, anon, authenticated;
