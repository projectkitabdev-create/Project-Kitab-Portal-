-- =============================================================================
-- Migration 1900: owner decisions of 2026-12-03 on the two follow-up flags.
--
-- 1. The no-show list is MANUAL. Nobody joins it automatically: reaching 3 drive
--    no-shows only marks a volunteer as "suggested". HR, Integrated Operations or one of
--    the member's own department leaders adds them, with a reason, and the same people
--    take them off again, with a reason. Every add and removal is kept (history) and
--    audited. The member is not notified automatically.
-- 2. Appointed leaders get the 6-week inactive flag too (it was volunteers only).
-- =============================================================================

create table public.no_show_list (
  entry_id           uuid primary key default gen_random_uuid(),
  member_id          text not null references public.members(member_id),
  reason             text not null check (length(reason) between 10 and 500),
  no_shows_at_add    int not null default 0,
  added_by_member_id text not null references public.members(member_id),
  added_at           timestamptz not null default now(),
  removed_at         timestamptz,
  removed_by_member_id text references public.members(member_id),
  removal_reason     text check (removal_reason is null or length(removal_reason) between 10 and 500),
  constraint no_show_removal_complete check ((removed_at is null) = (removed_by_member_id is null) and (removed_at is null) = (removal_reason is null))
);
-- One open listing per member.
create unique index no_show_list_open_uq on public.no_show_list (member_id) where removed_at is null;
-- Read only through api.member_activity_flags (names and reasons stay with the people who follow up).
alter table public.no_show_list enable row level security;

-- Who may follow a member up: HR, Integrated Operations, organisation-wide work readers,
-- or a leader of one of the member's departments.
create or replace function app.can_follow_up(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_capability('hr.members.read') or app.has_capability('operations.read.all') or app.has_capability('work.read.all')
      or exists (select 1 from public.member_departments md
                  where md.member_id = p_member and app.has_department_capability('work.read.department', md.department_id))
$$;

create or replace function app.drive_no_shows(p_member text)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.drive_rsvps where member_id = p_member and outcome = 'no_show'
$$;

create or replace function api.add_to_no_show_list(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_count int;
begin
  perform app.require(exists (select 1 from public.members where member_id = p_member_id and status = 'active'), 'MEMBER_NOT_FOUND');
  perform app.require(app.can_follow_up(p_member_id), 'ACTIVITY_FLAGS_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 500, 'NO_SHOW_REASON_REQUIRED');
  perform pg_advisory_xact_lock(hashtext('no_show:' || p_member_id));
  perform app.require(not exists (select 1 from public.no_show_list where member_id = p_member_id and removed_at is null), 'NO_SHOW_ALREADY_LISTED');
  v_count := app.drive_no_shows(p_member_id);
  insert into public.no_show_list (member_id, reason, no_shows_at_add, added_by_member_id) values (p_member_id, v_reason, v_count, v_actor);
  perform app.audit('drives', 'drive.no_show_list_added', p_member_id, p_member_id, null, v_reason, jsonb_build_object('noShows', v_count));
  return jsonb_build_object('ok', true, 'noShows', v_count);
end $$;

create or replace function api.remove_from_no_show_list(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text;
begin
  perform app.require(app.can_follow_up(p_member_id), 'ACTIVITY_FLAGS_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 500, 'NO_SHOW_REASON_REQUIRED');
  update public.no_show_list set removed_at = now(), removed_by_member_id = v_actor, removal_reason = v_reason
   where member_id = p_member_id and removed_at is null;
  perform app.require(found, 'NO_SHOW_NOT_LISTED');
  perform app.audit('drives', 'drive.no_show_list_removed', p_member_id, p_member_id, null, v_reason, '{}');
  return jsonb_build_object('ok', true);
end $$;

-- The follow-up lists, now with the manual listing and appointed leaders included.
drop function api.member_activity_flags(text);
create function api.member_activity_flags(p_department_id text default null)
returns table (member_id text, display_name text, primary_department_id text, member_type text, last_activity_at timestamptz,
               inactive boolean, inactive_since timestamptz, check_in_due timestamptz, no_shows int,
               on_no_show_list boolean, suggested_for_list boolean, listed_at timestamptz, list_reason text)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean;
begin
  perform app.require_member();
  v_all := app.has_capability('hr.members.read') or app.has_capability('operations.read.all');
  perform app.require(v_all or (p_department_id is not null and (app.has_department_capability('work.read.department', p_department_id)
                                                                 or app.has_capability('work.read.all'))), 'ACTIVITY_FLAGS_NOT_AUTHORISED');
  return query
    with base as (
      select m.member_id, m.display_name, m.primary_department_id, m.member_type, app.member_last_activity(m.member_id) as last_at,
             app.drive_no_shows(m.member_id) as ns, l.added_at, l.reason
      from public.members m
      left join public.no_show_list l on l.member_id = m.member_id and l.removed_at is null
      where m.status = 'active'
        and (p_department_id is null or exists (select 1 from public.member_departments md
                                                 where md.member_id = m.member_id and md.department_id = p_department_id)))
    select b.member_id, b.display_name, b.primary_department_id, b.member_type, b.last_at,
           b.last_at < now() - interval '6 weeks',
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '6 weeks' end,
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '8 weeks' end,
           b.ns, b.added_at is not null, b.added_at is null and b.ns >= 3, b.added_at, b.reason
    from base b
    where b.last_at < now() - interval '6 weeks' or b.ns >= 3 or b.added_at is not null
    order by b.last_at;
end $$;

-- The drive register says when someone is on the (manual) no-show list.
drop function api.drive_register(text);
create function api.drive_register(p_drive_id text)
returns table (member_id text, display_name text, rsvp_status text, rsvp_at timestamptz, confirmed_at timestamptz,
               late_notice_at timestamptz, cancelled_late boolean, arrived_at timestamptz, left_at timestamptz,
               hours numeric, attendance_outcome text, rsvp_outcome text, past_no_shows int, on_no_show_list boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(exists (select 1 from public.drives where drive_id = p_drive_id), 'DRIVE_NOT_FOUND');
  perform app.require(app.can_manage_drive(p_drive_id), 'DRIVE_ACTION_NOT_AUTHORISED');
  return query
    select r.member_id, m.display_name, r.status, r.rsvp_at, r.confirmed_at, r.late_notice_at, r.cancelled_late,
           a.arrived_at, a.left_at, a.hours, a.outcome, r.outcome,
           (select count(*)::int from public.drive_rsvps p where p.member_id = r.member_id and p.outcome = 'no_show' and p.drive_id <> r.drive_id),
           exists (select 1 from public.no_show_list l where l.member_id = r.member_id and l.removed_at is null)
    from public.drive_rsvps r
    join public.members m on m.member_id = r.member_id
    left join public.drive_attendance a on a.drive_id = r.drive_id and a.member_id = r.member_id
    where r.drive_id = p_drive_id
    order by r.status, m.display_name;
end $$;

do $$
declare f text;
begin
  foreach f in array array['api.add_to_no_show_list(text, text)', 'api.remove_from_no_show_list(text, text)',
                           'api.member_activity_flags(text)', 'api.drive_register(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app.can_follow_up(text)', 'app.drive_no_shows(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
