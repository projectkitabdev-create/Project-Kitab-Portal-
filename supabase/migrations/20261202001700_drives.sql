-- =============================================================================
-- Migration 1700: Drives and events (feature C in docs/departments/README.md).
--
-- The Volunteer Management plan for every drive, and the Volunteer Guidelines:
--   * A department leader plans a drive (or event) and names its POC.
--   * Volunteers say they're going; inside the last 48 hours they confirm they're still
--     coming. Pulling out with under 24 hours' notice is recorded as a late cancellation.
--   * "No briefing, no drive": attendance can't be recorded until the POC marks the
--     briefing done.
--   * On the day the POC records entry and exit times. Arriving more than 15 minutes late
--     without telling anyone means the drive doesn't count.
--   * Closing the drive turns attendance into volunteering hours: time on location,
--     rounded down to the quarter hour, at most the scheduled length plus 30 minutes for
--     cleanup. The POC's close-out is the verification, so the hours are approved at once,
--     except the closer's own, which go to the usual reviewer. Anyone who said they were
--     going and never arrived is a no-show.
--   * Attendees send a short feedback form; the POC adds the photo-folder link.
-- Open decisions left open: the "3 no-shows → inactive" rule is shown as a count only
-- (README conflict 2), and certificate levels are unchanged (conflict 1).
-- Managing a drive uses the existing department leadership capability
-- (work.assign.department, or work.assign.all), plus the drive's own POC.
-- =============================================================================

create table public.drives (
  drive_id             text primary key default app.new_id('DRV-', 16),
  department_id        text not null references public.departments(department_id),
  kind                 text not null default 'drive' check (kind in ('drive', 'event')),
  title                text not null check (length(title) between 3 and 120),
  location             text not null check (length(location) between 3 and 200),
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,
  details              text not null default '' check (length(details) <= 2000),
  capacity             int check (capacity between 1 and 500),
  poc_member_id        text not null references public.members(member_id),
  status               text not null default 'open' check (status in ('open', 'completed', 'cancelled')),
  briefed_at           timestamptz,
  briefed_by_member_id text references public.members(member_id),
  reminders_sent_at    timestamptz,
  photo_url            text check (photo_url ~* '^https://[^\s]+$'),
  closed_at            timestamptz,
  closed_by_member_id  text references public.members(member_id),
  cancel_reason        text,
  created_by_member_id text not null references public.members(member_id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint drive_times check (ends_at > starts_at and ends_at <= starts_at + interval '12 hours'),
  constraint drive_closed_complete check ((status = 'completed') = (closed_at is not null)),
  constraint drive_cancel_reason check (status <> 'cancelled' or cancel_reason is not null)
);
create index drives_upcoming_idx on public.drives (starts_at) where status = 'open';
create index drives_department_idx on public.drives (department_id, starts_at desc);

create table public.drive_rsvps (
  drive_id        text not null references public.drives(drive_id) on delete cascade,
  member_id       text not null references public.members(member_id),
  status          text not null default 'going' check (status in ('going', 'cancelled')),
  rsvp_at         timestamptz not null default now(),
  confirmed_at    timestamptz,
  late_notice_at  timestamptz,
  cancelled_at    timestamptz,
  cancelled_late  boolean not null default false,
  outcome         text check (outcome in ('attended', 'no_show')),
  primary key (drive_id, member_id),
  constraint rsvp_cancel_complete check ((status = 'cancelled') = (cancelled_at is not null))
);
create index drive_rsvps_member_idx on public.drive_rsvps (member_id, rsvp_at desc);

create table public.drive_attendance (
  drive_id        text not null references public.drives(drive_id) on delete cascade,
  member_id       text not null references public.members(member_id),
  arrived_at      timestamptz not null,
  left_at         timestamptz,
  recorded_by_member_id text not null references public.members(member_id),
  updated_at      timestamptz not null default now(),
  -- Filled in when the drive is closed.
  late            boolean,
  hours           numeric(5,2) check (hours >= 0),
  outcome         text check (outcome in ('counted', 'late_not_counted', 'programme_removed')),
  entry_id        text references public.volunteering_entries(entry_id),
  primary key (drive_id, member_id),
  constraint attendance_times check (left_at is null or left_at > arrived_at)
);

create table public.drive_feedback (
  drive_id      text not null references public.drives(drive_id) on delete cascade,
  member_id     text not null references public.members(member_id),
  rating        int not null check (rating between 1 and 5),
  went_well     text not null default '' check (length(went_well) <= 1000),
  improve       text not null default '' check (length(improve) <= 1000),
  submitted_at  timestamptz not null default now(),
  primary key (drive_id, member_id)
);

-- Inbox links can open the Drives page.
alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives'));

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
-- Department leaders (or organisation-wide work authority) and the drive's own POC.
create or replace function app.can_manage_drive(p_drive_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.drives d
    where d.drive_id = p_drive_id
      and (d.poc_member_id = app.current_member_id()
           or app.has_department_capability('work.assign.department', d.department_id)
           or app.has_capability('work.assign.all')))
$$;

create or replace function app.can_plan_drives(p_department_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_department_capability('work.assign.department', p_department_id) or app.has_capability('work.assign.all')
$$;

-- The drive, locked, for someone allowed to manage it.
create or replace function app.managed_drive(p_drive_id text)
returns public.drives language plpgsql volatile security definer set search_path = '' as $$
declare v public.drives;
begin
  select * into v from public.drives where drive_id = p_drive_id for update;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  perform app.require(app.can_manage_drive(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  return v;
end $$;

create or replace function app.drive_when(p_at timestamptz)
returns text language sql stable set search_path = '' as $$
  select to_char(p_at at time zone 'Asia/Kolkata', 'FMDD Mon, HH24:MI')
$$;

-- -----------------------------------------------------------------------------
-- Row Level Security: every active member sees the drives; RSVPs, attendance and
-- feedback are visible to the member themself and to the drive's managers.
-- -----------------------------------------------------------------------------
alter table public.drives enable row level security;
alter table public.drive_rsvps enable row level security;
alter table public.drive_attendance enable row level security;
alter table public.drive_feedback enable row level security;
create policy member_read on public.drives for select to authenticated using (app.is_active_member());
create policy self_or_manager on public.drive_rsvps for select to authenticated
  using (member_id = app.current_member_id() or app.can_manage_drive(drive_id));
create policy self_or_manager on public.drive_attendance for select to authenticated
  using (member_id = app.current_member_id() or app.can_manage_drive(drive_id));
create policy self_or_manager on public.drive_feedback for select to authenticated
  using (member_id = app.current_member_id() or app.can_manage_drive(drive_id));
grant select on public.drives, public.drive_rsvps, public.drive_attendance, public.drive_feedback to authenticated;

-- -----------------------------------------------------------------------------
-- api: plan, cancel
-- -----------------------------------------------------------------------------
create or replace function api.create_drive(
  p_department_id text, p_kind text, p_title text, p_location text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_details text default '', p_capacity int default null, p_poc_member_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_poc text := coalesce(nullif(btrim(p_poc_member_id), ''), v_actor);
        v_title text; v_location text; v_details text; v_id text;
begin
  perform app.require(app.can_plan_drives(p_department_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.departments where department_id = p_department_id and status = 'active'), 'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(coalesce(p_kind, '') in ('drive', 'event'), 'DRIVE_KIND_INVALID');
  v_title := app.clean_text(p_title, 3, 120, 'DRIVE_TITLE_REQUIRED');
  v_location := app.clean_text(p_location, 3, 200, 'DRIVE_LOCATION_REQUIRED');
  v_details := app.clean_text(p_details, 0, 2000, 'DRIVE_DETAILS_TOO_LONG');
  perform app.require(p_starts_at is not null and p_ends_at is not null, 'DRIVE_TIME_REQUIRED');
  perform app.require(p_starts_at > now(), 'DRIVE_MUST_BE_IN_FUTURE');
  perform app.require(p_ends_at > p_starts_at and p_ends_at <= p_starts_at + interval '12 hours', 'DRIVE_TIMES_INVALID');
  perform app.require(p_capacity is null or p_capacity between 1 and 500, 'DRIVE_CAPACITY_INVALID');
  perform app.require(exists (select 1 from public.members where member_id = v_poc and status = 'active'), 'DRIVE_POC_INVALID');
  insert into public.drives (department_id, kind, title, location, starts_at, ends_at, details, capacity, poc_member_id, created_by_member_id)
  values (p_department_id, p_kind, v_title, v_location, p_starts_at, p_ends_at, v_details, p_capacity, v_poc, v_actor)
  returning drive_id into v_id;
  perform app.audit('drives', 'drive.created', null, v_id, p_department_id, null,
                    jsonb_build_object('kind', p_kind, 'startsAt', p_starts_at, 'poc', v_poc));
  if v_poc <> v_actor then
    perform app.notify(v_poc, 'drives', 'drive.poc_assigned', 'You are the POC for a drive',
                       'You own "' || left(v_title, 80) || '" on ' || app.drive_when(p_starts_at) || '. Brief everyone 1–2 days before.',
                       'drives', v_id);
  end if;
  return jsonb_build_object('ok', true, 'driveId', v_id);
end $$;

create or replace function api.cancel_drive(p_drive_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id); v_reason text;
begin
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  perform app.require(not exists (select 1 from public.drive_attendance where drive_id = p_drive_id), 'DRIVE_HAS_ATTENDANCE');
  v_reason := app.clean_text(p_reason, 10, 500, 'DRIVE_CANCEL_REASON_REQUIRED');
  update public.drives set status = 'cancelled', cancel_reason = v_reason, updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.cancelled', null, p_drive_id, v_d.department_id, v_reason, '{}');
  perform app.notify(r.member_id, 'drives', 'drive.cancelled', 'Drive cancelled',
                     '"' || left(v_d.title, 80) || '" on ' || app.drive_when(v_d.starts_at) || ' is cancelled: ' || left(v_reason, 150),
                     'drives', p_drive_id, 'high')
  from public.drive_rsvps r where r.drive_id = p_drive_id and r.status = 'going' and r.member_id <> v_actor;
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end $$;

-- -----------------------------------------------------------------------------
-- api: the volunteer's side (going, still coming, running late, feedback)
-- -----------------------------------------------------------------------------
create or replace function api.rsvp_drive(p_drive_id text, p_going boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_r public.drive_rsvps; v_going int; v_late boolean;
begin
  perform app.require(app.has_capability('volunteer.hours.submit.self'), 'DRIVE_RSVP_NOT_AUTHORISED');
  select * into v_d from public.drives where drive_id = p_drive_id for update;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  select * into v_r from public.drive_rsvps where drive_id = p_drive_id and member_id = v_actor;
  if p_going is true then
    -- Joining is possible until the drive ends, so someone who turns up on the day can be recorded.
    perform app.require(now() < v_d.ends_at, 'DRIVE_ALREADY_ENDED');
    if v_r.status = 'going' then return jsonb_build_object('ok', true, 'unchanged', true, 'status', 'going'); end if;
    select count(*) into v_going from public.drive_rsvps where drive_id = p_drive_id and status = 'going';
    perform app.require(v_d.capacity is null or v_going < v_d.capacity, 'DRIVE_FULL');
    insert into public.drive_rsvps (drive_id, member_id) values (p_drive_id, v_actor)
    on conflict (drive_id, member_id) do update
      set status = 'going', rsvp_at = now(), confirmed_at = null, late_notice_at = null, cancelled_at = null, cancelled_late = false;
    perform app.audit('drives', 'drive.rsvp_going', v_actor, p_drive_id, v_d.department_id, null, '{}');
    return jsonb_build_object('ok', true, 'status', 'going');
  end if;
  perform app.require(v_r.status = 'going', 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(now() < v_d.starts_at, 'DRIVE_ALREADY_STARTED');
  perform app.require(not exists (select 1 from public.drive_attendance where drive_id = p_drive_id and member_id = v_actor), 'DRIVE_ALREADY_ATTENDED');
  v_late := v_d.starts_at - now() < interval '24 hours';
  update public.drive_rsvps set status = 'cancelled', cancelled_at = now(), cancelled_late = v_late
   where drive_id = p_drive_id and member_id = v_actor;
  perform app.audit('drives', 'drive.rsvp_cancelled', v_actor, p_drive_id, v_d.department_id, null, jsonb_build_object('lateNotice', v_late));
  if v_late and v_d.poc_member_id <> v_actor then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.late_cancellation', 'A volunteer pulled out late',
                       'Someone cancelled with under 24 hours'' notice for "' || left(v_d.title, 80) || '".', 'drives', p_drive_id);
  end if;
  return jsonb_build_object('ok', true, 'status', 'cancelled', 'lateNotice', v_late);
end $$;

-- "Still coming": open from 48 hours before the start until the start.
create or replace function api.confirm_drive(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_r public.drive_rsvps;
begin
  select * into v_d from public.drives where drive_id = p_drive_id;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  select * into v_r from public.drive_rsvps where drive_id = p_drive_id and member_id = v_actor for update;
  perform app.require(v_r.status = 'going' and v_d.status = 'open', 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(now() >= v_d.starts_at - interval '48 hours' and now() < v_d.starts_at, 'DRIVE_CONFIRM_NOT_OPEN');
  if v_r.confirmed_at is not null then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  update public.drive_rsvps set confirmed_at = now() where drive_id = p_drive_id and member_id = v_actor;
  return jsonb_build_object('ok', true, 'confirmedAt', now());
end $$;

-- "Running late": telling the POC before the 15-minute mark keeps the drive counting.
create or replace function api.tell_drive_running_late(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_r public.drive_rsvps;
begin
  select * into v_d from public.drives where drive_id = p_drive_id;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  select * into v_r from public.drive_rsvps where drive_id = p_drive_id and member_id = v_actor for update;
  perform app.require(v_r.status = 'going' and v_d.status = 'open', 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(now() >= v_d.starts_at - interval '3 hours', 'DRIVE_LATE_NOTICE_TOO_EARLY');
  perform app.require(now() <= v_d.starts_at + interval '15 minutes', 'DRIVE_LATE_NOTICE_TOO_LATE');
  if v_r.late_notice_at is not null then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  update public.drive_rsvps set late_notice_at = now() where drive_id = p_drive_id and member_id = v_actor;
  if v_d.poc_member_id <> v_actor then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.running_late', 'A volunteer is running late',
                       (select left(display_name, 60) from public.members where member_id = v_actor) || ' is running late for "' || left(v_d.title, 80) || '".',
                       'drives', p_drive_id, 'high');
  end if;
  return jsonb_build_object('ok', true, 'lateNoticeAt', now());
end $$;

create or replace function api.submit_drive_feedback(p_drive_id text, p_rating int, p_went_well text, p_improve text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives;
begin
  select * into v_d from public.drives where drive_id = p_drive_id;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  perform app.require(exists (select 1 from public.drive_attendance where drive_id = p_drive_id and member_id = v_actor), 'DRIVE_FEEDBACK_ATTENDEES_ONLY');
  perform app.require(now() >= v_d.ends_at or v_d.status = 'completed', 'DRIVE_NOT_FINISHED');
  perform app.require(p_rating between 1 and 5, 'DRIVE_FEEDBACK_RATING_INVALID');
  perform app.require(not exists (select 1 from public.drive_feedback where drive_id = p_drive_id and member_id = v_actor), 'DRIVE_FEEDBACK_ALREADY_SENT');
  insert into public.drive_feedback (drive_id, member_id, rating, went_well, improve)
  values (p_drive_id, v_actor, p_rating, app.clean_text(p_went_well, 0, 1000, 'DRIVE_FEEDBACK_TOO_LONG'),
          app.clean_text(p_improve, 0, 1000, 'DRIVE_FEEDBACK_TOO_LONG'));
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: the POC's side (brief, remind, register, attendance, photos, close)
-- -----------------------------------------------------------------------------
create or replace function api.mark_drive_briefed(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  if v_d.briefed_at is not null then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  update public.drives set briefed_at = now(), briefed_by_member_id = v_actor, updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.briefed', null, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true, 'briefedAt', now());
end $$;

-- The 48 h / 24 h confirmations: notify everyone going who hasn't confirmed yet.
create or replace function api.send_drive_reminders(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id); v_count int;
begin
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  perform app.require(now() >= v_d.starts_at - interval '48 hours' and now() < v_d.starts_at, 'DRIVE_CONFIRM_NOT_OPEN');
  perform app.notify(r.member_id, 'drives', 'drive.confirm_reminder', 'Are you still coming?',
                     'Confirm you''re still coming to "' || left(v_d.title, 80) || '" on ' || app.drive_when(v_d.starts_at)
                     || '. Can''t make it? Tell us at least 24 hours before.', 'drives', p_drive_id)
  from public.drive_rsvps r where r.drive_id = p_drive_id and r.status = 'going' and r.confirmed_at is null and r.member_id <> v_actor;
  select count(*) into v_count from public.drive_rsvps r
   where r.drive_id = p_drive_id and r.status = 'going' and r.confirmed_at is null and r.member_id <> v_actor;
  update public.drives set reminders_sent_at = now(), updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.reminders_sent', null, p_drive_id, v_d.department_id, null, jsonb_build_object('count', v_count));
  return jsonb_build_object('ok', true, 'reminded', v_count);
end $$;

-- The POC's register: everyone who said they were going, with names, confirmations,
-- attendance and how many drives each has missed before (the no-show count).
create or replace function api.drive_register(p_drive_id text)
returns table (member_id text, display_name text, rsvp_status text, rsvp_at timestamptz, confirmed_at timestamptz,
               late_notice_at timestamptz, cancelled_late boolean, arrived_at timestamptz, left_at timestamptz,
               hours numeric, attendance_outcome text, rsvp_outcome text, past_no_shows int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(exists (select 1 from public.drives where drive_id = p_drive_id), 'DRIVE_NOT_FOUND');
  perform app.require(app.can_manage_drive(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  return query
    select r.member_id, m.display_name, r.status, r.rsvp_at, r.confirmed_at, r.late_notice_at, r.cancelled_late,
           a.arrived_at, a.left_at, a.hours, a.outcome, r.outcome,
           (select count(*)::int from public.drive_rsvps p where p.member_id = r.member_id and p.outcome = 'no_show' and p.drive_id <> r.drive_id)
    from public.drive_rsvps r
    join public.members m on m.member_id = r.member_id
    left join public.drive_attendance a on a.drive_id = r.drive_id and a.member_id = r.member_id
    where r.drive_id = p_drive_id
    order by r.status, m.display_name;
end $$;

-- How many are going to each drive (names stay with the POC).
create or replace function api.drive_going_counts()
returns table (drive_id text, going int, confirmed int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  return query
    select r.drive_id, count(*)::int, (count(*) filter (where r.confirmed_at is not null))::int
    from public.drive_rsvps r join public.drives d on d.drive_id = r.drive_id
    where r.status = 'going' and d.starts_at > now() - interval '60 days'
    group by r.drive_id;
end $$;

-- Entry and exit, recorded by the POC. Times can be corrected until the drive is closed.
create or replace function api.record_drive_attendance(p_drive_id text, p_member_id text, p_arrived_at timestamptz, p_left_at timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  perform app.require(v_d.briefed_at is not null, 'DRIVE_NOT_BRIEFED');
  perform app.require(now() >= v_d.starts_at - interval '2 hours', 'DRIVE_NOT_STARTED');
  perform app.require(exists (select 1 from public.drive_rsvps where drive_id = p_drive_id and member_id = p_member_id and status = 'going'),
                      'DRIVE_RSVP_NOT_FOUND');
  perform app.require(p_arrived_at is not null, 'DRIVE_ATTENDANCE_TIME_INVALID');
  perform app.require(p_arrived_at between v_d.starts_at - interval '2 hours' and v_d.ends_at + interval '2 hours'
                      and p_arrived_at <= now() + interval '5 minutes', 'DRIVE_ATTENDANCE_TIME_INVALID');
  perform app.require(p_left_at is null or (p_left_at > p_arrived_at and p_left_at <= now() + interval '5 minutes'
                      and p_left_at <= v_d.ends_at + interval '4 hours'), 'DRIVE_ATTENDANCE_TIME_INVALID');
  insert into public.drive_attendance (drive_id, member_id, arrived_at, left_at, recorded_by_member_id)
  values (p_drive_id, p_member_id, p_arrived_at, p_left_at, v_actor)
  on conflict (drive_id, member_id) do update
    set arrived_at = excluded.arrived_at, left_at = excluded.left_at, recorded_by_member_id = v_actor, updated_at = now();
  perform app.audit('drives', 'drive.attendance_recorded', p_member_id, p_drive_id, v_d.department_id, null,
                    jsonb_build_object('arrivedAt', p_arrived_at, 'leftAt', p_left_at));
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.remove_drive_attendance(p_drive_id text, p_member_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  delete from public.drive_attendance where drive_id = p_drive_id and member_id = p_member_id;
  perform app.require(found, 'DRIVE_ATTENDANCE_NOT_FOUND');
  perform app.audit('drives', 'drive.attendance_removed', p_member_id, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.set_drive_photo_link(p_drive_id text, p_url text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id); v_url text;
begin
  perform app.require(v_d.status <> 'cancelled', 'DRIVE_NOT_OPEN');
  v_url := app.https_url_or_null(p_url, 'DRIVE_PHOTO_URL_INVALID');
  update public.drives set photo_url = v_url, updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.photo_link_set', null, p_drive_id, v_d.department_id, null, jsonb_build_object('set', v_url is not null));
  return jsonb_build_object('ok', true);
end $$;

-- Close the drive: late rule, hours, volunteering entries, no-shows, milestones.
create or replace function api.close_drive(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id); v_cfg public.volunteering_config;
  a record; v_late boolean; v_hours numeric; v_cap numeric; v_entry text; v_counted int := 0; v_late_n int := 0; v_no_show int := 0;
  v_group text; v_own boolean;
begin
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  perform app.require(v_d.briefed_at is not null, 'DRIVE_NOT_BRIEFED');
  perform app.require(now() >= v_d.ends_at, 'DRIVE_NOT_FINISHED');
  perform app.require(not exists (select 1 from public.drive_attendance where drive_id = p_drive_id and left_at is null), 'DRIVE_ATTENDANCE_OPEN');
  select * into v_cfg from public.volunteering_config where singleton;
  perform app.require(v_cfg.singleton is not null, 'VOLUNTEERING_PROGRAMME_NOT_INITIALISED');
  perform app.require(v_d.starts_at >= v_cfg.programme_launch_at, 'VOLUNTEERING_PRE_LAUNCH_USE_LEGACY');
  v_group := coalesce(app.department_rule_group(v_d.department_id), 'field_teaching');
  v_cap := extract(epoch from (v_d.ends_at - v_d.starts_at)) / 3600.0 + 0.5;

  for a in select da.*, r.late_notice_at, m.display_name
             from public.drive_attendance da
             join public.drive_rsvps r on r.drive_id = da.drive_id and r.member_id = da.member_id
             join public.members m on m.member_id = da.member_id
            where da.drive_id = p_drive_id loop
    v_late := a.arrived_at > v_d.starts_at + interval '15 minutes'
              and (a.late_notice_at is null or a.late_notice_at > v_d.starts_at + interval '15 minutes');
    v_hours := least(floor(extract(epoch from (a.left_at - a.arrived_at)) / 900.0) / 4.0, v_cap);
    v_hours := trim_scale(round(floor(v_hours * 4) / 4.0, 2));
    v_entry := null;
    if v_late then
      v_late_n := v_late_n + 1;
      update public.drive_attendance set late = true, hours = 0, outcome = 'late_not_counted' where drive_id = p_drive_id and member_id = a.member_id;
    elsif app.volunteering_programme_removed(a.member_id) then
      update public.drive_attendance set late = false, hours = 0, outcome = 'programme_removed' where drive_id = p_drive_id and member_id = a.member_id;
    else
      v_counted := v_counted + 1;
      v_own := a.member_id = v_actor;
      if v_hours > 0 then
        insert into public.volunteering_enrolments (member_id) values (a.member_id) on conflict do nothing;
        insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
               activity_completed_at, calculated_hours, max_awarded_hours, approved_hours, output_description, evidence_url,
               input_values, unique_reference, status, review_route, late_band, review_due_at,
               reviewer_member_id, reviewed_at, review_decision, review_note, output_verified)
        values (a.member_id, v_d.department_id, v_group, 'drive_attendance', 'Drive attendance (from the drive register)', v_cfg.rule_version,
                (a.left_at at time zone 'Asia/Kolkata')::date, a.left_at, v_hours, v_hours, case when v_own then 0 else v_hours end,
                left('Attended "' || v_d.title || '" at ' || v_d.location || ' (entry and exit recorded by the POC).', 1200), v_d.photo_url,
                jsonb_build_object('driveId', p_drive_id, 'arrivedAt', a.arrived_at, 'leftAt', a.left_at), p_drive_id,
                case when v_own then 'pending_review' else 'approved' end, 'department_manager', 'on_time',
                case when v_own then app.add_working_days(now(), 5, v_cfg.holiday_dates) else now() end,
                case when v_own then null else v_actor end, case when v_own then null else now() end,
                case when v_own then null else 'approve' end,
                case when v_own then null else 'Verified from the drive register.' end, not v_own)
        returning entry_id into v_entry;
        if not v_own then
          perform app.apply_volunteering_milestones(a.member_id, 'live');
          perform app.notify(a.member_id, 'drives', 'drive.hours_added', 'Drive hours added',
                             v_hours || ' hours from "' || left(v_d.title, 80) || '" were added to your volunteering total. Tell us how it went.',
                             'drives', p_drive_id);
        end if;
      end if;
      update public.drive_attendance set late = false, hours = v_hours, outcome = 'counted', entry_id = v_entry
       where drive_id = p_drive_id and member_id = a.member_id;
    end if;
    update public.drive_rsvps set outcome = 'attended' where drive_id = p_drive_id and member_id = a.member_id;
  end loop;

  update public.drive_rsvps r set outcome = 'no_show'
   where r.drive_id = p_drive_id and r.status = 'going'
     and not exists (select 1 from public.drive_attendance da where da.drive_id = r.drive_id and da.member_id = r.member_id);
  get diagnostics v_no_show = row_count;

  update public.drives set status = 'completed', closed_at = now(), closed_by_member_id = v_actor, updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.closed', null, p_drive_id, v_d.department_id, null,
                    jsonb_build_object('counted', v_counted, 'late', v_late_n, 'noShows', v_no_show));
  return jsonb_build_object('ok', true, 'counted', v_counted, 'late', v_late_n, 'noShows', v_no_show);
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'api.create_drive(text, text, text, text, timestamptz, timestamptz, text, int, text)', 'api.cancel_drive(text, text)',
    'api.rsvp_drive(text, boolean)', 'api.confirm_drive(text)', 'api.tell_drive_running_late(text)',
    'api.submit_drive_feedback(text, int, text, text)', 'api.mark_drive_briefed(text)', 'api.send_drive_reminders(text)',
    'api.drive_register(text)', 'api.drive_going_counts()', 'api.record_drive_attendance(text, text, timestamptz, timestamptz)',
    'api.remove_drive_attendance(text, text)', 'api.set_drive_photo_link(text, text)', 'api.close_drive(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app.managed_drive(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
