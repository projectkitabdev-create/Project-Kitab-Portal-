-- =============================================================================
-- Drive waitlist, and skills and availability (owner, 23 Dec 2026). docs/VOLUNTEER-TOOLS.md.
-- =============================================================================

-- A full drive takes sign-ups as a waitlist; a place that opens goes to whoever waited longest.
create or replace function api.rsvp_drive(p_drive_id text, p_going boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.drives; v_r public.drive_rsvps; v_going int; v_late boolean; v_standby boolean; v_next text;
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
      v_standby := v_d.capacity is not null and v_going >= v_d.capacity;   -- full: join the waitlist
    end if;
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
  -- A listed place opened before the lock: the person who has waited longest takes it.
  if not v_r.standby and v_d.list_locked_at is null and v_d.capacity is not null
     and (select count(*) from public.drive_rsvps where drive_id = p_drive_id and status = 'going' and not standby) < v_d.capacity then
    update public.drive_rsvps set standby = false
     where drive_id = p_drive_id and member_id = (select w.member_id from public.drive_rsvps w
                                                    where w.drive_id = p_drive_id and w.status = 'going' and w.standby
                                                    order by w.rsvp_at, w.member_id limit 1)
    returning member_id into v_next;
    if v_next is not null then
      perform app.notify(v_next, 'drives', 'drive.standby_promoted', 'You''re on the list',
                         'A place opened at "' || left(v_d.title, 80) || '" and it is yours. If you can''t come, pull out on the Drives page.',
                         'drives', p_drive_id);
    end if;
  end if;
  if v_late and v_d.poc_member_id <> v_actor then
    perform app.notify(v_d.poc_member_id, 'drives', 'drive.late_cancellation', 'A volunteer pulled out late',
                       'Someone cancelled with under 24 hours'' notice for "' || left(v_d.title, 80) || '".', 'drives', p_drive_id);
  end if;
  return jsonb_build_object('ok', true, 'status', 'cancelled', 'lateNotice', v_late);
end $$;

create table public.member_skills (
  member_id  text primary key references public.members(member_id) on delete cascade,
  skills     text not null default '' check (length(skills) <= 300),
  days       text[] not null default '{}' check (days <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  updated_at timestamptz not null default now()
);
alter table public.member_skills enable row level security;
revoke all on public.member_skills from anon, authenticated;

create or replace function api.my_skills()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('skills', s.skills, 'days', s.days) from public.member_skills s
                    where s.member_id = app.current_member_id()), jsonb_build_object('skills', '', 'days', '[]'::jsonb))
$$;

create or replace function api.set_my_skills(p_skills text, p_days text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_text text := app.clean_text(coalesce(p_skills, ''), 0, 300, 'SKILLS_TOO_LONG');
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(coalesce(p_days, '{}') <@ array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], 'SKILLS_DAYS_INVALID');
  insert into public.member_skills (member_id, skills, days) values (v_me, v_text, coalesce(p_days, '{}'))
  on conflict (member_id) do update set skills = excluded.skills, days = excluded.days, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- For people who assign or plan drives in a department: that department's members only.
create or replace function api.department_skills(p_department_id text)
returns table (member_id text, display_name text, skills text, days text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.can_assign_in(p_department_id) or app.can_plan_drives(p_department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  return query
    select m.member_id, m.display_name, s.skills, s.days
      from public.member_skills s
      join public.members m on m.member_id = s.member_id and m.status = 'active'
      join public.member_departments md on md.member_id = m.member_id and md.department_id = p_department_id
     where s.skills <> '' or cardinality(s.days) > 0
     order by m.display_name;
end $$;

revoke all on function api.my_skills(), api.set_my_skills(text, text[]), api.department_skills(text) from public, anon;
grant execute on function api.my_skills(), api.set_my_skills(text, text[]), api.department_skills(text) to authenticated;
