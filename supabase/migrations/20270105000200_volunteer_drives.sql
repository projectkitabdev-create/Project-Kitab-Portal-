-- =============================================================================
-- Volunteer Portal, step 2: volunteers on drives (owner, 23 Dec 2026). Spec: docs/VOLUNTEER-PORTAL.md.
--  - A drive is closed to volunteers until someone who runs it opens it and names the public area.
--  - Members and volunteers share a drive's places and one waitlist. Every change locks the drive's
--    row first, so it cannot be overfilled.
--  - Volunteers never read public.drives. api.volunteer_drives returns the date, area and places
--    left; the address, map pin, drive lead and briefing pack come only with a place on the drive.
--  - Attendance, lateness and hours follow the members' rules in api.close_drive.
--  - Volunteers get no notifications yet (step 4). Their screen shows every change.
-- Lock order everywhere: the volunteer, then the drive.
-- =============================================================================

alter table public.drives
  add column volunteers_welcome boolean not null default false,
  add column volunteer_area text check (length(volunteer_area) between 2 and 80),
  add constraint drives_volunteer_area check (not volunteers_welcome or volunteer_area is not null);

create table public.volunteer_signups (
  drive_id       text not null references public.drives(drive_id) on delete cascade,
  volunteer_id   text not null references public.volunteers(volunteer_id) on delete cascade,
  status         text not null default 'going' check (status in ('going', 'cancelled')),
  standby        boolean not null default false,
  rsvp_at        timestamptz not null default now(),
  confirmed_at   timestamptz,
  late_notice_at timestamptz,
  late_minutes   int check (late_minutes in (10, 20, 30)),
  cancelled_at   timestamptz,
  cancelled_late boolean not null default false,
  joins          int not null default 1,
  outcome        text check (outcome in ('attended', 'no_show')),
  primary key (drive_id, volunteer_id),
  check ((status = 'cancelled') = (cancelled_at is not null))
);
create index volunteer_signups_person on public.volunteer_signups (volunteer_id, status);

create table public.volunteer_attendance (
  drive_id     text not null,
  volunteer_id text not null,
  arrived_at   timestamptz not null,
  left_at      timestamptz check (left_at > arrived_at),
  recorded_by_member_id text not null references public.members(member_id),
  updated_at   timestamptz not null default now(),
  hours        numeric(5,2) check (hours >= 0),
  outcome      text check (outcome in ('counted', 'late_not_counted')),
  primary key (drive_id, volunteer_id),
  foreign key (drive_id, volunteer_id) references public.volunteer_signups on delete cascade
);

create table public.volunteer_feedback (
  drive_id     text not null,
  volunteer_id text not null,
  rating       int not null check (rating between 1 and 5),
  went_well    text not null default '' check (length(went_well) <= 1000),
  improve      text not null default '' check (length(improve) <= 1000),
  submitted_at timestamptz not null default now(),
  primary key (drive_id, volunteer_id),
  foreign key (drive_id, volunteer_id) references public.volunteer_attendance on delete cascade
);

alter table public.volunteer_signups enable row level security;
alter table public.volunteer_attendance enable row level security;
alter table public.volunteer_feedback enable row level security;
revoke all on public.volunteer_signups, public.volunteer_attendance, public.volunteer_feedback from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared places and one waitlist
-- ---------------------------------------------------------------------------
create or replace function app.drive_places_taken(p_drive_id text)
returns int language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and not standby)::int
       + (select count(*) from public.volunteer_signups where drive_id = p_drive_id and status = 'going' and not standby)::int
$$;

-- A place opened: whoever has waited longest takes it, member or volunteer. The caller holds the drive's lock.
create or replace function app.drive_next_from_waitlist(p_drive_id text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives; v_next record;
begin
  select * into v_d from public.drives where drive_id = p_drive_id for update;
  if v_d.status <> 'open' or v_d.list_locked_at is not null or v_d.capacity is null or now() >= v_d.starts_at
     or app.drive_places_taken(p_drive_id) >= v_d.capacity then return; end if;
  select w.id, w.is_member into v_next from (
    select r.member_id as id, true as is_member, r.rsvp_at from public.drive_rsvps r
     where r.drive_id = p_drive_id and r.status = 'going' and r.standby
    union all
    select s.volunteer_id, false, s.rsvp_at from public.volunteer_signups s
     where s.drive_id = p_drive_id and s.status = 'going' and s.standby
       and app.volunteer_can_join(s.volunteer_id, (v_d.starts_at at time zone 'Asia/Kolkata')::date)) w
   order by w.rsvp_at, w.id limit 1;
  if not found then return; end if;
  if v_next.is_member then
    update public.drive_rsvps set standby = false where drive_id = p_drive_id and member_id = v_next.id;
    perform app.notify(v_next.id, 'drives', 'drive.standby_promoted', 'You''re on the list',
                       'A place opened at "' || left(v_d.title, 80) || '" and it is yours. If you can''t come, pull out on the Drives page.',
                       'drives', p_drive_id);
  else
    update public.volunteer_signups set standby = false where drive_id = p_drive_id and volunteer_id = v_next.id;
    perform app.audit('volunteers', 'volunteers.waitlist_promoted', null, v_next.id, v_d.department_id, null, jsonb_build_object('driveId', p_drive_id));
  end if;
end $$;

-- Members' sign-up: as migration 20261228000100, with places and the waitlist shared with volunteers.
create or replace function api.rsvp_drive(p_drive_id text, p_going boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_r public.drive_rsvps; v_late boolean; v_standby boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(app.has_capability('volunteer.hours.submit.self'), 'DRIVE_RSVP_NOT_AUTHORISED');
  select * into v_d from public.drives where drive_id = p_drive_id for update;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  select * into v_r from public.drive_rsvps where drive_id = p_drive_id and member_id = v_actor;
  if p_going is true then
    -- Joining is possible until the drive ends, so someone who turns up on the day can be recorded.
    perform app.require(now() < v_d.ends_at, 'DRIVE_ALREADY_ENDED');
    if v_r.status = 'going' then return jsonb_build_object('ok', true, 'unchanged', true, 'status', 'going', 'standby', v_r.standby); end if;
    -- Locked or full: join the waitlist.
    v_standby := v_d.list_locked_at is not null or coalesce(app.drive_places_taken(p_drive_id) >= v_d.capacity, false);
    insert into public.drive_rsvps (drive_id, member_id, standby) values (p_drive_id, v_actor, v_standby)
    on conflict (drive_id, member_id) do update
      set status = 'going', rsvp_at = now(), confirmed_at = null, late_notice_at = null, cancelled_at = null,
          cancelled_late = false, standby = v_standby;
    perform app.audit('drives', 'drive.rsvp_going', v_actor, p_drive_id, v_d.department_id, null, jsonb_build_object('standby', v_standby));
    if v_d.list_locked_at is not null and v_d.poc_member_id <> v_actor then
      perform app.notify(v_d.poc_member_id, 'drives', 'drive.standby_joined', 'Someone joined on standby',
                         'A volunteer signed up for "' || left(v_d.title, 80) || '" after the list was locked. Move them onto the list from the event desk if there is a place.', 'drives', p_drive_id);
    end if;
    return jsonb_build_object('ok', true, 'status', 'going', 'standby', v_standby);
  end if;
  perform app.require(v_r.status = 'going', 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(now() < v_d.starts_at, 'DRIVE_ALREADY_STARTED');
  perform app.require(not exists (select 1 from public.drive_attendance where drive_id = p_drive_id and member_id = v_actor), 'DRIVE_ALREADY_ATTENDED');
  v_late := v_d.starts_at - now() < interval '24 hours';
  update public.drive_rsvps set status = 'cancelled', cancelled_at = now(), cancelled_late = v_late
   where drive_id = p_drive_id and member_id = v_actor;
  perform app.audit('drives', 'drive.rsvp_cancelled', v_actor, p_drive_id, v_d.department_id, null, jsonb_build_object('lateNotice', v_late));
  if not v_r.standby then perform app.drive_next_from_waitlist(p_drive_id); end if;
  if v_late and v_d.poc_member_id <> v_actor then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.late_cancellation', 'A volunteer pulled out late',
                       'Someone cancelled with under 24 hours'' notice for "' || left(v_d.title, 80) || '".', 'drives', p_drive_id);
  end if;
  return jsonb_build_object('ok', true, 'status', 'cancelled', 'lateNotice', v_late);
end $$;

create or replace function api.drive_going_counts()
returns table (drive_id text, going int, confirmed int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  return query
    select r.drive_id, count(*)::int, count(r.confirmed_at)::int
    from (select x.drive_id, x.confirmed_at from public.drive_rsvps x where x.status = 'going' and not x.standby
          union all
          select s.drive_id, s.confirmed_at from public.volunteer_signups s where s.status = 'going' and not s.standby) r
    join public.drives d on d.drive_id = r.drive_id
    where d.starts_at > now() - interval '60 days'
    group by r.drive_id;
end $$;

-- Closing a drive also settles its volunteers, by the same rules as members:
-- 15 minutes late without saying so does not count; quarter hours; at most the length plus 30 minutes.
create or replace function app.close_volunteer_attendance(p_drive_id text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives; v_cap numeric;
begin
  select * into v_d from public.drives where drive_id = p_drive_id;
  v_cap := extract(epoch from (v_d.ends_at - v_d.starts_at)) / 3600.0 + 0.5;
  update public.volunteer_attendance a
     set outcome = case when x.late then 'late_not_counted' else 'counted' end,
         hours = case when x.late then 0
                 else floor(least(extract(epoch from (a.left_at - a.arrived_at)) / 3600.0, v_cap) * 4) / 4.0 end
    from (select s.volunteer_id, b.arrived_at > v_d.starts_at + interval '15 minutes'
                 and (s.late_notice_at is null or s.late_notice_at > v_d.starts_at + interval '15 minutes') as late
            from public.volunteer_signups s join public.volunteer_attendance b using (drive_id, volunteer_id)
           where s.drive_id = p_drive_id) x
   where a.drive_id = p_drive_id and a.volunteer_id = x.volunteer_id;
  update public.volunteer_signups s
     set outcome = case when exists (select 1 from public.volunteer_attendance a where a.drive_id = s.drive_id and a.volunteer_id = s.volunteer_id)
                        then 'attended' else 'no_show' end
   where s.drive_id = p_drive_id and s.status = 'going'
     and (not s.standby or exists (select 1 from public.volunteer_attendance a where a.drive_id = s.drive_id and a.volunteer_id = s.volunteer_id));
end $$;

-- Small changes to functions that stay otherwise as they are.
do $$
declare c record; v_src text;
begin
  for c in select * from (values
    ('api.cancel_drive(text, text)', $a$not exists (select 1 from public.drive_attendance where drive_id = p_drive_id), 'DRIVE_HAS_ATTENDANCE'$a$,
      $b$not exists (select 1 from public.drive_attendance where drive_id = p_drive_id)
                      and not exists (select 1 from public.volunteer_attendance where drive_id = p_drive_id), 'DRIVE_HAS_ATTENDANCE'$b$),
    ('api.promote_event_standby(text, text)', $a$select count(*) into v_going from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and not standby;$a$,
      $b$v_going := app.drive_places_taken(p_drive_id);$b$),
    ('api.close_drive(text)', $a$not exists (select 1 from public.drive_attendance where drive_id = p_drive_id and left_at is null), 'DRIVE_ATTENDANCE_OPEN'$a$,
      $b$not exists (select 1 from public.drive_attendance where drive_id = p_drive_id and left_at is null)
                      and not exists (select 1 from public.volunteer_attendance where drive_id = p_drive_id and left_at is null), 'DRIVE_ATTENDANCE_OPEN'$b$),
    ('api.close_drive(text)', $a$update public.drives set status = 'completed'$a$,
      $b$perform app.close_volunteer_attendance(p_drive_id);
  update public.drives set status = 'completed'$b$),
    -- Someone else can check a volunteer in while this waits, so do not block the reference they take.
    ('api.volunteer_decide(text, text, text)', $a$where volunteer_id = p_volunteer_id for update;$a$, $b$where volunteer_id = p_volunteer_id for no key update;$b$)
  ) t(fn, old, new) loop
    v_src := replace(pg_get_functiondef(c.fn::regprocedure), E'\r\n', E'\n');
    if position(replace(c.old, E'\r\n', E'\n') in v_src) = 0 then raise exception 'anchor not found in %', c.fn; end if;
    execute replace(v_src, replace(c.old, E'\r\n', E'\n'), c.new);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- The volunteer's own side
-- ---------------------------------------------------------------------------
-- Paused, declined, or a parent said no: coming places are given up at once.
create or replace function app.release_volunteer_places()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; v_standby boolean;
begin
  if new.status = 'approved' and new.consent_status <> 'refused' then return null; end if;
  for s in select g.drive_id from public.volunteer_signups g join public.drives d using (drive_id)
            where g.volunteer_id = new.volunteer_id and g.status = 'going' and d.status = 'open' and d.starts_at > now()
            order by g.drive_id loop
    perform 1 from public.drives where drive_id = s.drive_id for update;
    update public.volunteer_signups g set status = 'cancelled', cancelled_at = now()
     where g.drive_id = s.drive_id and g.volunteer_id = new.volunteer_id and g.status = 'going'
       and not exists (select 1 from public.volunteer_attendance a where a.drive_id = g.drive_id and a.volunteer_id = g.volunteer_id)
    returning g.standby into v_standby;
    if found then
      perform app.audit('volunteers', 'volunteers.place_released', null, new.volunteer_id, null, null, jsonb_build_object('driveId', s.drive_id));
      if not v_standby then perform app.drive_next_from_waitlist(s.drive_id); end if;
    end if;
  end loop;
  return null;
end $$;
create trigger release_volunteer_places after update of status, consent_status on public.volunteers
  for each row execute function app.release_volunteer_places();

create or replace function app.volunteer_clash(p_volunteer_id text, p_drive_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.drives me
    join public.drives o on o.drive_id <> me.drive_id and o.status = 'open' and o.starts_at < me.ends_at and o.ends_at > me.starts_at
    join public.volunteer_signups s on s.drive_id = o.drive_id and s.volunteer_id = p_volunteer_id and s.status = 'going'
   where me.drive_id = p_drive_id)
$$;

-- The signed-in volunteer, locked, then the drive, locked.
create or replace function app.volunteer_on_drive(p_drive_id text)
returns public.drives language plpgsql volatile security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id(); v_d public.drives;
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  perform 1 from public.volunteers where volunteer_id = v_id for no key update;
  select * into v_d from public.drives d where d.drive_id = p_drive_id
     and (d.volunteers_welcome or exists (select 1 from public.volunteer_signups s where s.drive_id = d.drive_id and s.volunteer_id = v_id)) for update;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  return v_d;
end $$;

create or replace function api.volunteer_drives()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id text := app.current_volunteer_id(); v public.volunteers;
begin
  perform app.require(v_id is not null, 'NOT_A_VOLUNTEER');
  select * into v from public.volunteers where volunteer_id = v_id;
  return jsonb_build_object('ok', true,
    'totalHours', (select coalesce(sum(hours), 0) from public.volunteer_attendance where volunteer_id = v_id and outcome = 'counted'),
    'drives', coalesce((
      select jsonb_agg(jsonb_build_object('driveId', d.drive_id, 'kind', d.kind, 'title', d.title, 'area', d.volunteer_area,
               'startsAt', d.starts_at, 'endsAt', d.ends_at, 'status', d.status, 'cancelReason', d.cancel_reason,
               'placesLeft', case when d.list_locked_at is not null then 0 else greatest(d.capacity - app.drive_places_taken(d.drive_id), 0) end,
               'canJoin', d.status = 'open' and now() < d.ends_at and app.volunteer_can_join(v_id, (d.starts_at at time zone 'Asia/Kolkata')::date),
               'clash', app.volunteer_clash(v_id, d.drive_id),
               'mine', case when s.volunteer_id is not null then jsonb_build_object('status', s.status, 'standby', s.standby,
                         'confirmedAt', s.confirmed_at, 'lateMinutes', s.late_minutes, 'arrivedAt', a.arrived_at, 'leftAt', a.left_at,
                         'hours', a.hours, 'outcome', coalesce(a.outcome, s.outcome), 'feedbackSent', f.volunteer_id is not null) end)
             -- Where to go and who to call: only with a place, and only while the drive is on.
             || case when s.status = 'going' and not s.standby and d.status = 'open' then jsonb_build_object('place', jsonb_build_object(
                  'location', d.location, 'lat', d.lat, 'lng', d.lng, 'details', d.details, 'leadName', m.display_name, 'briefedAt', d.briefed_at,
                  'brief', case when b.drive_id is not null then jsonb_build_object('reportingPoint', b.reporting_point, 'mapUrl', b.map_url,
                             'dressCode', b.dress_code, 'bring', b.bring, 'contact', b.contact, 'groupUrl', b.group_url, 'notes', b.notes) end)) else '{}'::jsonb end
             order by d.starts_at, d.drive_id)
        from public.drives d
        join public.members m on m.member_id = d.poc_member_id
        left join public.volunteer_signups s on s.drive_id = d.drive_id and s.volunteer_id = v_id
        left join public.volunteer_attendance a on a.drive_id = d.drive_id and a.volunteer_id = v_id
        left join public.volunteer_feedback f on f.drive_id = d.drive_id and f.volunteer_id = v_id
        left join public.drive_briefs b on b.drive_id = d.drive_id
       where s.volunteer_id is not null
          or (d.volunteers_welcome and d.status = 'open' and d.ends_at > now() and v.status in ('waiting', 'approved'))), '[]'::jsonb));
end $$;

create or replace function api.volunteer_join_drive(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.volunteer_on_drive(p_drive_id); v_id text := app.current_volunteer_id(); v_s public.volunteer_signups; v_standby boolean;
begin
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  perform app.require(now() < v_d.ends_at, 'DRIVE_ALREADY_ENDED');
  perform app.require(exists (select 1 from public.volunteers where volunteer_id = v_id and status = 'approved'), 'VOLUNTEER_NOT_APPROVED');
  perform app.require(app.volunteer_can_join(v_id, (v_d.starts_at at time zone 'Asia/Kolkata')::date), 'VOLUNTEER_CONSENT_NEEDED');
  select * into v_s from public.volunteer_signups where drive_id = p_drive_id and volunteer_id = v_id;
  if v_s.status = 'going' then return jsonb_build_object('ok', true, 'unchanged', true, 'standby', v_s.standby); end if;
  perform app.require(v_d.volunteers_welcome, 'DRIVE_NOT_OPEN');
  perform app.require(not app.volunteer_clash(v_id, p_drive_id), 'VOLUNTEER_DRIVE_CLASH');
  -- Each late pull-out alerts the drive lead, so joining again and again is limited.
  perform app.require(coalesce(v_s.joins, 0) < 5, 'VOLUNTEER_TOO_MANY_CHANGES');
  v_standby := v_d.list_locked_at is not null or coalesce(app.drive_places_taken(p_drive_id) >= v_d.capacity, false);
  insert into public.volunteer_signups (drive_id, volunteer_id, standby) values (p_drive_id, v_id, v_standby)
  on conflict (drive_id, volunteer_id) do update
    set status = 'going', standby = v_standby, rsvp_at = now(), confirmed_at = null, late_notice_at = null, late_minutes = null,
        cancelled_at = null, cancelled_late = false, joins = public.volunteer_signups.joins + 1;
  perform app.audit('volunteers', 'volunteers.drive_joined', null, v_id, v_d.department_id, null, jsonb_build_object('driveId', p_drive_id, 'standby', v_standby));
  if v_d.list_locked_at is not null then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.standby_joined', 'Someone joined on standby',
                       'A volunteer signed up for "' || left(v_d.title, 80) || '" after the list was locked. Move them onto the list from the event desk if there is a place.', 'drives', p_drive_id);
  end if;
  return jsonb_build_object('ok', true, 'standby', v_standby);
end $$;

create or replace function api.volunteer_leave_drive(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.volunteer_on_drive(p_drive_id); v_id text := app.current_volunteer_id(); v_s public.volunteer_signups; v_late boolean;
begin
  select * into v_s from public.volunteer_signups where drive_id = p_drive_id and volunteer_id = v_id;
  perform app.require(v_s.status = 'going' and v_d.status = 'open', 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(now() < v_d.starts_at, 'DRIVE_ALREADY_STARTED');
  perform app.require(not exists (select 1 from public.volunteer_attendance where drive_id = p_drive_id and volunteer_id = v_id), 'DRIVE_ALREADY_ATTENDED');
  -- Leaving the waitlist is never late: they had no place to give up.
  v_late := not v_s.standby and v_d.starts_at - now() < interval '24 hours';
  update public.volunteer_signups set status = 'cancelled', cancelled_at = now(), cancelled_late = v_late where drive_id = p_drive_id and volunteer_id = v_id;
  perform app.audit('volunteers', 'volunteers.drive_left', null, v_id, v_d.department_id, null, jsonb_build_object('driveId', p_drive_id, 'lateNotice', v_late));
  if not v_s.standby then perform app.drive_next_from_waitlist(p_drive_id); end if;
  if v_late then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.late_cancellation', 'A volunteer pulled out late',
                       'Someone cancelled with under 24 hours'' notice for "' || left(v_d.title, 80) || '".', 'drives', p_drive_id);
  end if;
  return jsonb_build_object('ok', true, 'lateNotice', v_late);
end $$;

create or replace function api.volunteer_confirm_drive(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.volunteer_on_drive(p_drive_id); v_id text := app.current_volunteer_id();
begin
  perform app.require(v_d.status = 'open' and exists (select 1 from public.volunteer_signups
                       where drive_id = p_drive_id and volunteer_id = v_id and status = 'going' and not standby), 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(now() >= v_d.starts_at - interval '48 hours' and now() < v_d.starts_at, 'DRIVE_CONFIRM_NOT_OPEN');
  update public.volunteer_signups set confirmed_at = coalesce(confirmed_at, now()) where drive_id = p_drive_id and volunteer_id = v_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.volunteer_running_late(p_drive_id text, p_minutes int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.volunteer_on_drive(p_drive_id); v_id text := app.current_volunteer_id(); v_s public.volunteer_signups;
begin
  perform app.require(p_minutes in (10, 20, 30), 'VOLUNTEER_LATE_MINUTES_REQUIRED');
  select * into v_s from public.volunteer_signups where drive_id = p_drive_id and volunteer_id = v_id;
  perform app.require(v_s.status = 'going' and not v_s.standby and v_d.status = 'open', 'DRIVE_RSVP_NOT_FOUND');
  perform app.require(now() >= v_d.starts_at - interval '3 hours', 'DRIVE_LATE_NOTICE_TOO_EARLY');
  perform app.require(now() <= v_d.starts_at + interval '15 minutes', 'DRIVE_LATE_NOTICE_TOO_LATE');
  if v_s.late_minutes = p_minutes then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  update public.volunteer_signups set late_notice_at = coalesce(late_notice_at, now()), late_minutes = p_minutes where drive_id = p_drive_id and volunteer_id = v_id;
  -- One alert per person. A changed answer shows on the register.
  if v_s.late_notice_at is null then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.running_late', 'A volunteer is running late',
                       (select left(display_name, 60) from public.volunteers where volunteer_id = v_id) || ' is running '
                       || case p_minutes when 30 then '30 minutes or more' else 'about ' || p_minutes || ' minutes' end || ' late for "' || left(v_d.title, 80) || '".',
                       'drives', p_drive_id, 'high');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.volunteer_send_feedback(p_drive_id text, p_rating int, p_went_well text, p_improve text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.volunteer_on_drive(p_drive_id); v_id text := app.current_volunteer_id();
begin
  perform app.require(exists (select 1 from public.volunteer_attendance where drive_id = p_drive_id and volunteer_id = v_id), 'DRIVE_FEEDBACK_ATTENDEES_ONLY');
  perform app.require(now() >= v_d.ends_at or v_d.status = 'completed', 'DRIVE_NOT_FINISHED');
  perform app.require(p_rating between 1 and 5, 'DRIVE_FEEDBACK_RATING_INVALID');
  perform app.require(not exists (select 1 from public.volunteer_feedback where drive_id = p_drive_id and volunteer_id = v_id), 'DRIVE_FEEDBACK_ALREADY_SENT');
  insert into public.volunteer_feedback (drive_id, volunteer_id, rating, went_well, improve)
  values (p_drive_id, v_id, p_rating, app.clean_text(p_went_well, 0, 1000, 'DRIVE_FEEDBACK_TOO_LONG'), app.clean_text(p_improve, 0, 1000, 'DRIVE_FEEDBACK_TOO_LONG'));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- The drive desk's side: whoever may run the drive (app.can_manage_drive)
-- ---------------------------------------------------------------------------
create or replace function api.set_drive_volunteers(p_drive_id text, p_open boolean, p_area text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
  perform app.require(p_open is not null, 'DRIVE_NOT_OPEN');
  if p_open then
    update public.drives set volunteers_welcome = true, volunteer_area = app.clean_text(p_area, 2, 80, 'DRIVE_VOLUNTEER_AREA_REQUIRED'), updated_at = now() where drive_id = p_drive_id;
  else
    perform app.require(not exists (select 1 from public.volunteer_signups where drive_id = p_drive_id and status = 'going'), 'DRIVE_HAS_VOLUNTEERS');
    update public.drives set volunteers_welcome = false, updated_at = now() where drive_id = p_drive_id;
  end if;
  perform app.audit('drives', case when p_open then 'drive.volunteers_opened' else 'drive.volunteers_closed' end, null, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.drive_volunteers(p_drive_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.can_manage_drive(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  return coalesce((
    select jsonb_agg(jsonb_build_object('member_id', s.volunteer_id, 'display_name', v.display_name, 'rsvp_status', s.status, 'standby', s.standby,
             'confirmed_at', s.confirmed_at, 'late_notice_at', s.late_notice_at, 'late_minutes', s.late_minutes, 'cancelled_late', s.cancelled_late,
             'arrived_at', a.arrived_at, 'left_at', a.left_at, 'hours', a.hours, 'attendance_outcome', a.outcome, 'rsvp_outcome', s.outcome,
             'past_no_shows', (select count(*) from public.volunteer_signups p where p.volunteer_id = s.volunteer_id and p.outcome = 'no_show' and p.drive_id <> s.drive_id),
             'on_no_show_list', false, 'volunteer', true, 'under18', v.is_minor, 'consent_in', v.consent_status in ('not_needed', 'agreed'),
             'feedback', case when f.volunteer_id is not null then jsonb_build_object('rating', f.rating, 'went_well', f.went_well, 'improve', f.improve, 'submitted_at', f.submitted_at) end)
             order by v.display_name, s.volunteer_id)
      from public.volunteer_signups s join public.volunteers v using (volunteer_id)
      left join public.volunteer_attendance a on a.drive_id = s.drive_id and a.volunteer_id = s.volunteer_id
      left join public.volunteer_feedback f on f.drive_id = s.drive_id and f.volunteer_id = s.volunteer_id
     where s.drive_id = p_drive_id), '[]'::jsonb);
end $$;

-- One phone number at a time, for a volunteer with a place on an open drive. Each look is recorded.
create or replace function api.drive_volunteer_phone(p_drive_id text, p_volunteer_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_phone text;
begin
  perform app.require(app.can_manage_drive(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  perform app.rate_limit('volunteer_contact', 60, interval '1 hour');
  select p.phone into v_phone from public.volunteer_signups s join public.drives d using (drive_id) join public.volunteer_private p using (volunteer_id)
   where s.drive_id = p_drive_id and s.volunteer_id = p_volunteer_id and s.status = 'going' and d.status = 'open';
  perform app.require(found, 'VOLUNTEER_NOT_FOUND');
  perform app.audit('volunteers', 'volunteers.phone_opened', null, p_volunteer_id, null, null, jsonb_build_object('driveId', p_drive_id));
  return jsonb_build_object('phone', v_phone);
end $$;

-- p_arrived_at null removes the record.
create or replace function api.record_volunteer_attendance(p_drive_id text, p_volunteer_id text, p_arrived_at timestamptz, p_left_at timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v_d.status = 'open', 'DRIVE_NOT_OPEN');
  if p_arrived_at is null then
    delete from public.volunteer_attendance where drive_id = p_drive_id and volunteer_id = p_volunteer_id;
    perform app.require(found, 'VOLUNTEER_NOT_FOUND');
    perform app.audit('drives', 'drive.volunteer_attendance_removed', null, p_volunteer_id, v_d.department_id, null, jsonb_build_object('driveId', p_drive_id));
    return jsonb_build_object('ok', true);
  end if;
  perform app.require(v_d.briefed_at is not null, 'DRIVE_NOT_BRIEFED');
  perform app.require(now() >= v_d.starts_at - interval '2 hours', 'DRIVE_NOT_STARTED');
  perform app.require(exists (select 1 from public.volunteer_signups where drive_id = p_drive_id and volunteer_id = p_volunteer_id and status = 'going'), 'VOLUNTEER_NOT_FOUND');
  perform app.require(p_arrived_at between v_d.starts_at - interval '2 hours' and v_d.ends_at + interval '2 hours'
                      and p_arrived_at <= now() + interval '5 minutes', 'DRIVE_ATTENDANCE_TIME_INVALID');
  perform app.require(p_left_at is null or (p_left_at > p_arrived_at and p_left_at <= now() + interval '5 minutes'
                      and p_left_at <= v_d.ends_at + interval '4 hours'), 'DRIVE_ATTENDANCE_TIME_INVALID');
  insert into public.volunteer_attendance (drive_id, volunteer_id, arrived_at, left_at, recorded_by_member_id)
  values (p_drive_id, p_volunteer_id, p_arrived_at, p_left_at, v_actor)
  on conflict (drive_id, volunteer_id) do update
    set arrived_at = excluded.arrived_at, left_at = excluded.left_at, recorded_by_member_id = v_actor, updated_at = now();
  perform app.audit('drives', 'drive.volunteer_attendance_recorded', null, p_volunteer_id, v_d.department_id, null,
                    jsonb_build_object('driveId', p_drive_id, 'arrivedAt', p_arrived_at, 'leftAt', p_left_at));
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.promote_volunteer_standby(p_drive_id text, p_volunteer_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
  perform app.require(exists (select 1 from public.volunteer_signups where drive_id = p_drive_id and volunteer_id = p_volunteer_id
                                and status = 'going' and standby), 'EVENT_NOT_ON_STANDBY');
  perform app.require(app.volunteer_can_join(p_volunteer_id, (v_d.starts_at at time zone 'Asia/Kolkata')::date), 'VOLUNTEER_CONSENT_NEEDED');
  perform app.require(v_d.capacity is null or app.drive_places_taken(p_drive_id) < v_d.capacity, 'DRIVE_FULL');
  update public.volunteer_signups set standby = false where drive_id = p_drive_id and volunteer_id = p_volunteer_id;
  perform app.audit('volunteers', 'volunteers.waitlist_promoted', null, p_volunteer_id, v_d.department_id, null, jsonb_build_object('driveId', p_drive_id));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function app.drive_places_taken(text), app.drive_next_from_waitlist(text), app.close_volunteer_attendance(text),
  app.release_volunteer_places(), app.volunteer_clash(text, text), app.volunteer_on_drive(text) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['api.volunteer_drives()', 'api.volunteer_join_drive(text)', 'api.volunteer_leave_drive(text)',
    'api.volunteer_confirm_drive(text)', 'api.volunteer_running_late(text, int)', 'api.volunteer_send_feedback(text, int, text, text)',
    'api.set_drive_volunteers(text, boolean, text)', 'api.drive_volunteers(text)', 'api.drive_volunteer_phone(text, text)',
    'api.record_volunteer_attendance(text, text, timestamptz, timestamptz)', 'api.promote_volunteer_standby(text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
