-- =============================================================================
-- The organisation calendar (owner, 29 Dec 2026). Spec: docs/ORG-CALENDAR.md.
--  - org_dates holds dates for everyone: holidays, campaigns, deadlines, milestones.
--    Organisation leads (app.is_org_lead: Council, Integrated Operations, Campaigns, HR) keep it.
--  - api.org_calendar gathers those dates with drives, meetings, chat events, work, posts and leave.
--    It shows each member only what they could already open: nothing here widens who sees what.
--  - Someone else's leave shows as a name and dates, never the reason or the kind.
--  - Nobody reads org_dates directly. Removing a date keeps the row.
-- =============================================================================

create table public.org_dates (
  date_id     text primary key default app.new_id('DAT-', 10),
  title       text not null check (length(title) between 3 and 80),
  kind        text not null check (kind in ('holiday', 'campaign', 'deadline', 'milestone', 'other')),
  starts_on   date not null,
  ends_on     date not null,
  note        text not null default '' check (length(note) <= 300),
  removed_at  timestamptz,
  created_by_member_id text references public.members(member_id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint org_dates_span check (ends_on >= starts_on and ends_on <= starts_on + 60)
);
create index org_dates_when on public.org_dates (starts_on) where removed_at is null;
alter table public.org_dates enable row level security;
revoke all on public.org_dates from anon, authenticated;

create or replace function app.india_day(p_at timestamptz) returns date language sql stable set search_path = '' as $$
  select (p_at at time zone 'Asia/Kolkata')::date
$$;

create or replace function api.org_calendar(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_sees_leave boolean := app.can_see_leaves(); v_items jsonb;
begin
  perform app.require(coalesce(p_to between p_from and p_from + 62, false), 'CALENDAR_RANGE_INVALID');
  with items as (
    select 'date' as type, d.date_id as id, d.title, d.starts_on as day, d.ends_on as until,
           null::timestamptz as starts_at, null::timestamptz as ends_at, null::text as place, null::text as url, false as mine,
           jsonb_build_object('kind', d.kind, 'note', d.note) as extra
      from public.org_dates d where d.removed_at is null and d.starts_on <= p_to and d.ends_on >= p_from
    union all
    -- Drives and events: every member can already open these.
    select 'drive', d.drive_id, d.title, app.india_day(d.starts_at), app.india_day(d.ends_at), d.starts_at, d.ends_at, d.location, null,
           d.poc_member_id = v_me or exists (select 1 from public.drive_rsvps r where r.drive_id = d.drive_id and r.member_id = v_me and r.status = 'going'),
           jsonb_build_object('kind', d.kind, 'status', d.status, 'placesLeft', case when d.capacity is not null then
             greatest(0, d.capacity - (select count(*) from public.drive_rsvps r where r.drive_id = d.drive_id and r.status = 'going')) end)
      from public.drives d
     where d.status <> 'cancelled' and app.india_day(d.starts_at) <= p_to and app.india_day(d.ends_at) >= p_from
    union all
    select 'meeting', m.meeting_id, m.title, app.india_day(m.starts_at), app.india_day(m.ends_at), m.starts_at, m.ends_at, nullif(m.place, ''), m.meet_url,
           exists (select 1 from public.meeting_invitees i where i.meeting_id = m.meeting_id and i.member_id = v_me), '{}'::jsonb
      from public.meetings m
     where m.status <> 'cancelled' and app.india_day(m.starts_at) <= p_to and app.india_day(m.ends_at) >= p_from and app.can_read_meeting(m.meeting_id)
    union all
    select 'chat', e.message_id, e.title, app.india_day(e.starts_at), app.india_day(e.ends_at), e.starts_at, e.ends_at, nullif(e.place, ''), null,
           exists (select 1 from public.message_event_rsvps x where x.message_id = e.message_id and x.member_id = v_me and x.status = 'going'),
           jsonb_build_object('channelId', msg.channel_id)
      from public.message_events e
      join public.messages msg on msg.message_id = e.message_id and msg.hidden_at is null and msg.removed_at is null
     where app.india_day(e.starts_at) <= p_to and app.india_day(e.ends_at) >= p_from and app.is_channel_member(v_me, msg.channel_id)
    union all
    select 'work', w.assignment_id, w.title, w.due_date, w.due_date, null, null, null, null, true, jsonb_build_object('status', w.status)
      from public.work_assignments w
     where w.member_id = v_me and w.status in ('assigned', 'in_progress', 'changes_requested') and w.due_date between p_from and p_to
    union all
    select 'post', p.post_id, p.title, p.planned_on, p.planned_on, null, null, null, null, p.owner_member_id = v_me, jsonb_build_object('status', p.status)
      from public.content_posts p
     where p.status <> 'dropped' and p.planned_on between p_from and p_to and (p.owner_member_id = v_me or app.content_reader(v_me))
    union all
    -- The same people as the leaves_read policy: yourself, those who see all leave, and Department HR for their people.
    select 'leave', l.leave_id, case when l.member_id = v_me then 'You are on leave' else m.display_name || ' is away' end, l.starts_on, l.ends_on,
           null, null, null, null, l.member_id = v_me, '{}'::jsonb
      from public.leaves l join public.members m on m.member_id = l.member_id and m.status = 'active'
     where l.status = 'approved' and l.starts_on <= p_to and l.ends_on >= p_from
       and (l.member_id = v_me or v_sees_leave or app.department_hr_covers(l.member_id))
  )
  select jsonb_agg(jsonb_build_object('type', i.type, 'id', i.id, 'title', i.title, 'day', i.day, 'until', i.until, 'startsAt', i.starts_at,
                                      'endsAt', i.ends_at, 'place', i.place, 'url', i.url, 'mine', i.mine) || i.extra
                   order by i.day, i.starts_at nulls first, i.title, i.id) into v_items from items i;
  return jsonb_build_object('canManage', app.is_org_lead(v_me), 'items', coalesce(v_items, '[]'::jsonb));
end $$;

-- p_date_id null adds a date. No end date means one day.
create or replace function api.save_org_date(p_date_id text, p_title text, p_kind text, p_starts_on date, p_ends_on date default null, p_note text default '')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_title text; v_note text; v_end date := coalesce(p_ends_on, p_starts_on); v_id text;
begin
  perform app.require(app.is_org_lead(v_me), 'ORG_DATE_NOT_A_LEAD');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  v_title := app.clean_text(p_title, 3, 80, 'ORG_DATE_TITLE_INVALID');
  v_note := app.clean_text(p_note, 0, 300, 'ORG_DATE_NOTE_INVALID');
  perform app.require(coalesce(p_kind in ('holiday', 'campaign', 'deadline', 'milestone', 'other'), false), 'ORG_DATE_KIND_INVALID');
  perform app.require(coalesce(p_starts_on between app.ist_today() - 366 and app.ist_today() + 731
                               and v_end between p_starts_on and p_starts_on + 60, false), 'ORG_DATE_DAYS_INVALID');
  if p_date_id is null then
    insert into public.org_dates (title, kind, starts_on, ends_on, note, created_by_member_id)
    values (v_title, p_kind, p_starts_on, v_end, v_note, v_me) returning date_id into v_id;
  else
    update public.org_dates set title = v_title, kind = p_kind, starts_on = p_starts_on, ends_on = v_end, note = v_note, updated_at = now()
     where date_id = p_date_id and removed_at is null returning date_id into v_id;
    perform app.require(v_id is not null, 'ORG_DATE_NOT_FOUND');
  end if;
  perform app.audit('calendar', case when p_date_id is null then 'org_date.added' else 'org_date.changed' end, null, v_id, null, null,
                    jsonb_build_object('kind', p_kind, 'startsOn', p_starts_on, 'endsOn', v_end));
  return jsonb_build_object('ok', true, 'dateId', v_id);
end $$;

create or replace function api.remove_org_date(p_date_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.is_org_lead(v_me), 'ORG_DATE_NOT_A_LEAD');
  perform app.rate_limit('api_write', 300, interval '1 hour');
  update public.org_dates set removed_at = now(), updated_at = now() where date_id = p_date_id and removed_at is null;
  perform app.require(found, 'ORG_DATE_NOT_FOUND');
  perform app.audit('calendar', 'org_date.removed', null, p_date_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

do $$
declare f text;
begin
  revoke all on function app.india_day(timestamptz) from public, anon;
  foreach f in array array['api.org_calendar(date, date)', 'api.save_org_date(text, text, text, date, date, text)', 'api.remove_org_date(text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
