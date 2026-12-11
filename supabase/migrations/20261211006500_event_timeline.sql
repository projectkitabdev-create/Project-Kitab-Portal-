-- Event timeline (VM spec "Event timeline", signed off by the owner on 11 Dec 2026).
--
-- A big event (drives.kind = 'event') runs on a timeline counted back from its start: brief in
-- (21 days), call for volunteers (14 days), roles and backups (7 days), lock the list (7 days),
-- brief everyone (1 day), the day, and after. This migration adds the two new steps (the call and
-- the lock), lets sign-ups after the lock join as standby, and puts due or late stages in "Needs you".
--
-- Owner decisions: late events are allowed with a warning; the call reaches every active member;
-- sign-ups after the lock join as standby the POC can move onto the list; events only.

alter table public.drives
  add column volunteers_called_at timestamptz,
  add column list_locked_at timestamptz,
  add constraint drive_timeline_events_only check (kind = 'event' or (volunteers_called_at is null and list_locked_at is null));

-- Someone who signed up after the list was locked waits on standby until the POC moves them onto it.
alter table public.drive_rsvps add column standby boolean not null default false;

-- The register also says who is on standby.
drop function api.drive_register(text);
create function api.drive_register(p_drive_id text)
returns table (member_id text, display_name text, rsvp_status text, rsvp_at timestamptz, confirmed_at timestamptz,
               late_notice_at timestamptz, cancelled_late boolean, arrived_at timestamptz, left_at timestamptz,
               hours numeric, attendance_outcome text, rsvp_outcome text, past_no_shows int, on_no_show_list boolean,
               standby boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(exists (select 1 from public.drives where drive_id = p_drive_id), 'DRIVE_NOT_FOUND');
  perform app.require(app.can_manage_drive(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  return query
    select r.member_id, m.display_name, r.status, r.rsvp_at, r.confirmed_at, r.late_notice_at, r.cancelled_late,
           a.arrived_at, a.left_at, a.hours, a.outcome, r.outcome,
           (select count(*)::int from public.drive_rsvps p where p.member_id = r.member_id and p.outcome = 'no_show' and p.drive_id <> r.drive_id),
           exists (select 1 from public.no_show_list l where l.member_id = r.member_id and l.removed_at is null),
           r.standby
    from public.drive_rsvps r
    join public.members m on m.member_id = r.member_id
    left join public.drive_attendance a on a.drive_id = r.drive_id and a.member_id = r.member_id
    where r.drive_id = p_drive_id
    order by r.status, m.display_name;
end $$;
revoke all on function api.drive_register(text) from public, anon;
grant execute on function api.drive_register(text) to authenticated;

-- Signing up: once the list is locked a new sign-up joins on standby (and does not take a place).
-- Places are counted without standby. Otherwise unchanged from migration 4102.
create or replace function api.rsvp_drive(p_drive_id text, p_going boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_r public.drive_rsvps; v_going int; v_late boolean; v_standby boolean;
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
    v_standby := v_d.list_locked_at is not null;
    if not v_standby then
      select count(*) into v_going from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and not standby;
      perform app.require(v_d.capacity is null or v_going < v_d.capacity, 'DRIVE_FULL');
    end if;
    insert into public.drive_rsvps (drive_id, member_id, standby) values (p_drive_id, v_actor, v_standby)
    on conflict (drive_id, member_id) do update
      set status = 'going', rsvp_at = now(), confirmed_at = null, late_notice_at = null, cancelled_at = null,
          cancelled_late = false, standby = v_standby;
    perform app.audit('drives', 'drive.rsvp_going', v_actor, p_drive_id, v_d.department_id, null, jsonb_build_object('standby', v_standby));
    if v_standby and v_d.poc_member_id <> v_actor then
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
  if v_late and v_d.poc_member_id <> v_actor then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.late_cancellation', 'A volunteer pulled out late',
                       'Someone cancelled with under 24 hours'' notice for "' || left(v_d.title, 80) || '".', 'drives', p_drive_id);
  end if;
  return jsonb_build_object('ok', true, 'status', 'cancelled', 'lateNotice', v_late);
end $$;

-- The open event a manager acts on (the timeline steps exist only on open, upcoming events).
create or replace function app.managed_open_event(p_drive_id text)
returns public.drives language plpgsql volatile security definer set search_path = '' as $$
declare v_d public.drives := app.managed_drive(p_drive_id);
begin
  perform app.require(v_d.kind = 'event', 'EVENT_ONLY');
  perform app.require(v_d.status = 'open' and now() < v_d.starts_at, 'DRIVE_NOT_OPEN');
  return v_d;
end $$;
revoke all on function app.managed_open_event(text) from public, anon, authenticated;

-- Call for volunteers: one notice to every active member not already going, once per event.
create or replace function api.call_event_volunteers(p_drive_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_count int := 0; r record;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_d := app.managed_open_event(p_drive_id);
  perform app.require(v_d.volunteers_called_at is null, 'EVENT_ALREADY_CALLED');
  for r in
    select m.member_id from public.members m
     where m.status = 'active' and m.member_id <> v_actor
       and not exists (select 1 from public.drive_rsvps x where x.drive_id = p_drive_id and x.member_id = m.member_id and x.status = 'going')
  loop
    perform app.notify(r.member_id, 'drives', 'drive.volunteers_wanted', 'Volunteers wanted',
                       'Volunteers wanted for "' || left(v_d.title, 80) || '" on '
                       || to_char(v_d.starts_at at time zone 'Asia/Kolkata', 'FMDD Mon') || '. Open Drives to sign up.',
                       'drives', p_drive_id);
    v_count := v_count + 1;
  end loop;
  update public.drives set volunteers_called_at = now(), updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', 'event.volunteers_called', null, p_drive_id, v_d.department_id, null, jsonb_build_object('count', v_count));
  return jsonb_build_object('ok', true, 'told', v_count);
end $$;
revoke all on function api.call_event_volunteers(text) from public, anon;
grant execute on function api.call_event_volunteers(text) to authenticated;

-- Lock or unlock the list. Unlocking is possible until 48 hours before the start.
create or replace function api.set_event_list_locked(p_drive_id text, p_locked boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_d := app.managed_open_event(p_drive_id);
  perform app.require(p_locked is not null, 'EVENT_LOCK_INVALID');
  if p_locked = (v_d.list_locked_at is not null) then
    return jsonb_build_object('ok', true, 'unchanged', true, 'locked', p_locked);
  end if;
  if not p_locked then
    perform app.require(v_d.starts_at - now() > interval '48 hours', 'EVENT_UNLOCK_TOO_LATE');
  end if;
  update public.drives set list_locked_at = case when p_locked then now() end, updated_at = now() where drive_id = p_drive_id;
  perform app.audit('drives', case when p_locked then 'event.list_locked' else 'event.list_unlocked' end,
                    null, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true, 'locked', p_locked);
end $$;
revoke all on function api.set_event_list_locked(text, boolean) from public, anon;
grant execute on function api.set_event_list_locked(text, boolean) to authenticated;

-- Move someone from standby onto the list, if there is a place.
create or replace function api.promote_event_standby(p_drive_id text, p_member_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives := app.managed_drive(p_drive_id); v_going int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(v_d.status = 'open' and now() < v_d.ends_at, 'DRIVE_NOT_OPEN');
  perform app.require(exists (select 1 from public.drive_rsvps where drive_id = p_drive_id and member_id = p_member_id
                                and status = 'going' and standby), 'EVENT_NOT_ON_STANDBY');
  select count(*) into v_going from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and not standby;
  perform app.require(v_d.capacity is null or v_going < v_d.capacity, 'DRIVE_FULL');
  update public.drive_rsvps set standby = false where drive_id = p_drive_id and member_id = p_member_id;
  perform app.notify(p_member_id, 'drives', 'drive.standby_promoted', 'You''re on the list',
                     'You have a place at "' || left(v_d.title, 80) || '". Check the drive for the briefing.', 'drives', p_drive_id);
  perform app.audit('drives', 'event.standby_promoted', p_member_id, p_drive_id, v_d.department_id, null, '{}');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function api.promote_event_standby(text, text) from public, anon;
grant execute on function api.promote_event_standby(text, text) to authenticated;

-- Stages of an event that are not done, with their due time. Shared by the desk's counts and "Needs you".
-- Roles are done when every shift has its places filled and someone is on backup (a shift backup or standby).
create or replace function app.event_open_stages(p_drive_id text)
returns table (stage text, due_at timestamptz) language sql stable security definer set search_path = '' as $$
  with d as (select * from public.drives where drive_id = p_drive_id and kind = 'event' and status = 'open'),
  roles_done as (
    select exists (select 1 from public.drive_shifts s where s.drive_id = p_drive_id)
       and not exists (
         select 1 from public.drive_shifts s
          where s.drive_id = p_drive_id
            and (select count(*) from public.drive_shift_members x where x.shift_id = s.shift_id and not x.backup) < s.places)
       and (exists (select 1 from public.drive_shift_members x where x.drive_id = p_drive_id and x.backup)
            or exists (select 1 from public.drive_rsvps r where r.drive_id = p_drive_id and r.status = 'going' and r.standby)) as ok)
  select 'call', d.starts_at - interval '14 days' from d where d.volunteers_called_at is null
  union all
  select 'roles', d.starts_at - interval '7 days' from d, roles_done where not roles_done.ok
  union all
  select 'lock', d.starts_at - interval '7 days' from d where d.list_locked_at is null
$$;
revoke all on function app.event_open_stages(text) from public, anon, authenticated;

-- "Needs you": event stages due within 3 days, or late, on upcoming events the member manages.
-- (Briefing is already covered by the 'drives' item.) Everything else is as in migration 6200.
do $$
declare v_src text;
begin
  select pg_get_functiondef('api.my_needs()'::regprocedure) into v_src;
  v_src := replace(v_src,
    E'  -- New volunteers past their third day and not yet welcomed (the welcome list).',
    E'  -- Event timeline stages due within three days or late (migration 6500).\n'
    || E'  select count(*), min(s.due_at) into v_n, v_oldest\n'
    || E'    from public.drives d cross join lateral app.event_open_stages(d.drive_id) s\n'
    || E'   where d.kind = ''event'' and d.status = ''open'' and d.starts_at > now()\n'
    || E'     and s.due_at <= now() + interval ''3 days'' and app.can_manage_drive(d.drive_id);\n'
    || E'  if v_n > 0 then v_out := v_out || jsonb_build_object(''key'', ''events'', ''count'', v_n, ''oldestAt'', v_oldest); end if;\n\n'
    || E'  -- New volunteers past their third day and not yet welcomed (the welcome list).');
  if position('event_open_stages' in v_src) = 0 then raise exception 'my_needs anchor not found'; end if;
  execute v_src;
end $$;

-- Places shown on the drives list count only people on the list, not standby.
create or replace function api.drive_going_counts()
returns table (drive_id text, going int, confirmed int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  return query
    select r.drive_id, count(*)::int, (count(*) filter (where r.confirmed_at is not null))::int
    from public.drive_rsvps r join public.drives d on d.drive_id = r.drive_id
    where r.status = 'going' and not r.standby and d.starts_at > now() - interval '60 days'
    group by r.drive_id;
end $$;

-- Closing: someone still on standby who did not come is not a no-show (they never had a place).
do $$
declare v_src text; v_new text;
begin
  select pg_get_functiondef('api.close_drive(text)'::regprocedure) into v_src;
  v_new := regexp_replace(v_src, '(set outcome = ''no_show''\s+where r\.drive_id = p_drive_id and r\.status = ''going'')',
                          '\1 and not r.standby');
  if v_new = v_src then raise exception 'close_drive anchor not found'; end if;
  execute v_new;
end $$;
