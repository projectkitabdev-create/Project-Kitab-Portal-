-- =============================================================================
-- Meetings and typed minutes (owner, 22 Dec 2026): department heads, org leads and the Council
-- schedule; invitees and org leads read the minutes. Each action item can become a Work task.
-- Audio recording is not part of this. Spec: docs/MEETINGS.md.
-- =============================================================================

create table public.meetings (
  meeting_id    text primary key default app.new_id('MTG-', 12),
  department_id text references public.departments (department_id),   -- null: the whole organisation
  title         text not null check (char_length(title) between 3 and 120),
  agenda        text not null default '' check (char_length(agenda) <= 4000),
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  place         text not null default '' check (char_length(place) <= 200),
  meet_url      text check (meet_url ~ '^https://meet\.google\.com/[a-z0-9-]+$'),
  status        text not null default 'scheduled' check (status in ('scheduled', 'minuted', 'cancelled')),
  minutes       text not null default '' check (char_length(minutes) <= 12000),
  decisions     text[] not null default '{}',
  created_by_member_id text not null references public.members (member_id),
  created_at    timestamptz not null default now(),
  minutes_by_member_id text references public.members (member_id),
  minutes_at    timestamptz,
  check (ends_at > starts_at and ends_at <= starts_at + interval '12 hours')
);
create index meetings_when_idx on public.meetings (starts_at desc);

create table public.meeting_invitees (
  meeting_id text not null references public.meetings (meeting_id) on delete cascade,
  member_id  text not null references public.members (member_id),
  attended   boolean,
  primary key (meeting_id, member_id)
);
create index meeting_invitees_member_idx on public.meeting_invitees (member_id);

create table public.meeting_actions (
  action_id       text primary key default app.new_id('MTA-', 12),
  meeting_id      text not null references public.meetings (meeting_id) on delete cascade,
  title           text not null check (char_length(title) between 5 and 140),
  owner_member_id text not null references public.members (member_id),
  due_date        date,
  assignment_id   text references public.work_assignments (assignment_id),
  created_at      timestamptz not null default now()
);
create index meeting_actions_meeting_idx on public.meeting_actions (meeting_id);

alter table public.meetings         enable row level security;
alter table public.meeting_invitees enable row level security;
alter table public.meeting_actions  enable row level security;
revoke all on public.meetings, public.meeting_invitees, public.meeting_actions from anon, authenticated;

-- ---------------------------------------------------------------- who may
create or replace function app.can_schedule_meeting(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_org_lead() or app.member_holds_role(app.current_member_id(), array['managing_trustee'])
      or (p_department is not null and app.has_department_capability('work.assign.department', p_department))
$$;

-- Running it (minutes, actions, cancel): whoever scheduled it, or whoever could have.
create or replace function app.can_run_meeting(p_meeting text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.meetings m where m.meeting_id = p_meeting
                  and (m.created_by_member_id = app.current_member_id() or app.can_schedule_meeting(m.department_id)))
$$;

create or replace function app.can_read_meeting(p_meeting text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_run_meeting(p_meeting)
      or exists (select 1 from public.meeting_invitees i where i.meeting_id = p_meeting and i.member_id = app.current_member_id())
$$;

-- ---------------------------------------------------------------- writes
alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis', 'meetings'));

create or replace function api.schedule_meeting(p_department text, p_title text, p_agenda text, p_starts_at timestamptz,
  p_minutes int, p_place text, p_meet_url text, p_invitees text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_id text; v_who text[];
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.can_schedule_meeting(p_department), 'MEETING_NOT_ALLOWED');
  perform app.require(p_department is null or exists (select 1 from public.departments d
                       where d.department_id = p_department and d.status = 'active'), 'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(char_length(btrim(coalesce(p_title, ''))) between 3 and 120
                      and char_length(coalesce(p_agenda, '')) <= 4000 and char_length(coalesce(p_place, '')) <= 200
                      and p_starts_at > now() - interval '31 days' and p_starts_at < now() + interval '1 year'
                      and p_minutes between 10 and 720
                      and (nullif(btrim(coalesce(p_meet_url, '')), '') is null
                           or btrim(p_meet_url) ~ '^https://meet\.google\.com/[a-z0-9-]+$'), 'MEETING_INVALID');
  select array_agg(distinct m.member_id) into v_who from public.members m
   where m.status = 'active' and (m.member_id = any (coalesce(p_invitees, '{}')) or m.member_id = v_me);
  perform app.require(cardinality(v_who) between 2 and 100, 'MEETING_INVITEES_INVALID');
  insert into public.meetings (department_id, title, agenda, starts_at, ends_at, place, meet_url, created_by_member_id)
  values (p_department, btrim(p_title), btrim(coalesce(p_agenda, '')), p_starts_at, p_starts_at + make_interval(mins => p_minutes),
          btrim(coalesce(p_place, '')), nullif(btrim(coalesce(p_meet_url, '')), ''), v_me)
  returning meeting_id into v_id;
  insert into public.meeting_invitees (meeting_id, member_id) select v_id, unnest(v_who);
  perform app.notify(x, 'meetings', 'meeting.scheduled', 'Meeting: ' || btrim(p_title),
                     to_char(p_starts_at at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM'), 'meetings', v_id)
     from unnest(v_who) x where x <> v_me;
  perform app.audit('meetings', 'meeting.scheduled', null, v_id, p_department, null, jsonb_build_object('invited', cardinality(v_who)));
  return jsonb_build_object('ok', true, 'meetingId', v_id);
end $$;

create or replace function api.cancel_meeting(p_meeting text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.meetings;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.meetings where meeting_id = p_meeting;
  perform app.require(found and app.can_run_meeting(p_meeting), 'MEETING_NOT_FOUND');
  perform app.require(v.status = 'scheduled', 'MEETING_NOT_OPEN');
  update public.meetings set status = 'cancelled' where meeting_id = p_meeting;
  perform app.notify(i.member_id, 'meetings', 'meeting.cancelled', 'Cancelled: ' || v.title,
                     to_char(v.starts_at at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM'), 'meetings', p_meeting)
     from public.meeting_invitees i where i.meeting_id = p_meeting and i.member_id <> v_me;
  perform app.audit('meetings', 'meeting.cancelled', null, p_meeting, v.department_id, null, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.save_minutes(p_meeting text, p_text text, p_decisions text[] default '{}', p_attended text[] default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.meetings; v_decisions text[];
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.meetings where meeting_id = p_meeting;
  perform app.require(found and app.can_run_meeting(p_meeting), 'MEETING_NOT_FOUND');
  perform app.require(v.status <> 'cancelled', 'MEETING_NOT_OPEN');
  select coalesce(array_agg(btrim(x) order by n), '{}') into v_decisions
    from unnest(coalesce(p_decisions, '{}')) with ordinality d(x, n) where btrim(x) <> '';
  perform app.require(char_length(btrim(coalesce(p_text, ''))) between 1 and 12000 and cardinality(v_decisions) <= 30
                      and not exists (select 1 from unnest(v_decisions) x where char_length(x) > 500), 'MINUTES_INVALID');
  update public.meetings set minutes = btrim(p_text), decisions = v_decisions, status = 'minuted',
         minutes_by_member_id = v_me, minutes_at = now() where meeting_id = p_meeting;
  update public.meeting_invitees set attended = member_id = any (coalesce(p_attended, '{}')) where meeting_id = p_meeting;
  if v.status = 'scheduled' then
    perform app.notify(i.member_id, 'meetings', 'meeting.minutes', 'Minutes: ' || v.title, 'The minutes are ready to read.', 'meetings', p_meeting)
       from public.meeting_invitees i where i.meeting_id = p_meeting and i.member_id <> v_me;
  end if;
  perform app.audit('meetings', 'meeting.minutes_saved', null, p_meeting, v.department_id, null,
                    jsonb_build_object('decisions', cardinality(v_decisions)));
  return jsonb_build_object('ok', true);
end $$;

-- With a department, the action is also assigned as a Work task, under the usual assignment rules.
create or replace function api.add_meeting_action(p_meeting text, p_title text, p_owner text, p_due date default null, p_task_department text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.meetings; v_assignment text; v_id text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.meetings where meeting_id = p_meeting;
  perform app.require(found and app.can_run_meeting(p_meeting), 'MEETING_NOT_FOUND');
  perform app.require(v.status <> 'cancelled', 'MEETING_NOT_OPEN');
  perform app.require(char_length(btrim(coalesce(p_title, ''))) between 5 and 140
                      and exists (select 1 from public.meeting_invitees i where i.meeting_id = p_meeting and i.member_id = p_owner), 'MEETING_ACTION_INVALID');
  if p_task_department is not null then
    v_assignment := api.assign_department_task(p_task_department, p_owner, btrim(p_title),
      'Action from the meeting "' || v.title || '".', p_due, 'normal', '{}'::jsonb) ->> 'assignmentId';
  end if;
  insert into public.meeting_actions (meeting_id, title, owner_member_id, due_date, assignment_id)
  values (p_meeting, btrim(p_title), p_owner, p_due, v_assignment)
  returning action_id into v_id;
  return jsonb_build_object('ok', true, 'actionId', v_id, 'assignmentId', v_assignment);
end $$;

-- ---------------------------------------------------------------- reads
create or replace function api.my_meetings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_orgwide boolean; v_depts jsonb;
begin
  v_orgwide := app.can_schedule_meeting(null);
  select coalesce(jsonb_agg(jsonb_build_object('id', d.department_id, 'name', d.name) order by d.name), '[]') into v_depts
    from public.departments d where d.status = 'active' and app.can_schedule_meeting(d.department_id);
  return jsonb_build_object(
    'orgWide', v_orgwide, 'departments', v_depts,
    'meetings', coalesce((
      select jsonb_agg(j order by at desc) from (
        select m.starts_at as at, jsonb_build_object(
                 'meetingId', m.meeting_id, 'title', m.title, 'status', m.status, 'startsAt', m.starts_at, 'endsAt', m.ends_at,
                 'department', (select d.name from public.departments d where d.department_id = m.department_id)) as j
          from public.meetings m
         where m.starts_at >= now() - interval '180 days' and app.can_read_meeting(m.meeting_id)
         order by m.starts_at desc limit 100) t), '[]'));
end $$;

create or replace function api.meeting(p_meeting text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.meetings;
begin
  select * into v from public.meetings where meeting_id = p_meeting;
  perform app.require(found and app.can_read_meeting(p_meeting), 'MEETING_NOT_FOUND');
  return jsonb_build_object(
    'meetingId', v.meeting_id, 'title', v.title, 'agenda', v.agenda, 'status', v.status, 'startsAt', v.starts_at, 'endsAt', v.ends_at,
    'place', v.place, 'meetUrl', v.meet_url, 'departmentId', v.department_id,
    'department', (select d.name from public.departments d where d.department_id = v.department_id),
    'minutes', v.minutes, 'decisions', to_jsonb(v.decisions), 'canRun', app.can_run_meeting(p_meeting),
    'minutesBy', (select x.display_name from public.members x where x.member_id = v.minutes_by_member_id),
    'invitees', (select coalesce(jsonb_agg(jsonb_build_object('memberId', x.member_id, 'name', x.display_name, 'attended', i.attended) order by x.display_name), '[]')
                   from public.meeting_invitees i join public.members x on x.member_id = i.member_id where i.meeting_id = p_meeting),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('actionId', a.action_id, 'title', a.title, 'owner', x.display_name,
                          'due', a.due_date, 'taskStatus', w.status) order by a.created_at), '[]')
                  from public.meeting_actions a join public.members x on x.member_id = a.owner_member_id
                  left join public.work_assignments w on w.assignment_id = a.assignment_id
                 where a.meeting_id = p_meeting));
end $$;

-- Who can be invited: active members, for people who can schedule something.
create or replace function api.meeting_people()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.require(app.can_schedule_meeting(null)
    or exists (select 1 from public.departments d where d.status = 'active' and app.can_schedule_meeting(d.department_id)), 'MEETING_NOT_ALLOWED');
  return (select coalesce(jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name,
                   'departments', (select coalesce(jsonb_agg(md.department_id), '[]') from public.member_departments md where md.member_id = m.member_id))
                 order by m.display_name), '[]')
            from public.members m where m.status = 'active');
end $$;

revoke all on function app.can_schedule_meeting(text), app.can_run_meeting(text), app.can_read_meeting(text) from public, anon, authenticated;
revoke all on function api.schedule_meeting(text, text, text, timestamptz, int, text, text, text[]), api.cancel_meeting(text),
  api.save_minutes(text, text, text[], text[]), api.add_meeting_action(text, text, text, date, text), api.my_meetings(),
  api.meeting(text), api.meeting_people() from public, anon;
grant execute on function api.schedule_meeting(text, text, text, timestamptz, int, text, text, text[]), api.cancel_meeting(text),
  api.save_minutes(text, text, text[], text[]), api.add_meeting_action(text, text, text, date, text), api.my_meetings(),
  api.meeting(text), api.meeting_people() to authenticated;

-- ---------------------------------------------------------------- calendar feed: meetings you are invited to
create or replace function api.calendar_feed(p_token text, p_portal text default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_member text; v_out text; v_stamp text := app.ics_utc(now()); v_today date := (now() at time zone 'Asia/Kolkata')::date;
        -- The portal's address, for the "Open in the portal" line (the Edge Function passes it).
        v_portal text := case when p_portal ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' then p_portal end;
begin
  if coalesce(p_token, '') !~ '^pkcal_[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'CALENDAR_FEED_NOT_FOUND';
  end if;
  update app.calendar_feeds f set last_used_at = now()
    from public.members m
   where f.token = p_token and m.member_id = f.member_id and m.status = 'active'
  returning f.member_id into v_member;
  if v_member is null then raise exception using errcode = 'P0001', message = 'CALENDAR_FEED_NOT_FOUND'; end if;

  with items as (
    -- Work due dates (all day), while the work is still the member's to do.
    select 'work-' || w.assignment_id as uid, 'Due: ' || w.title as summary, w.due_date as day, null::timestamptz as starts_at,
           null::timestamptz as ends_at, null::text as location, w.description as details, '/work' as path
      from public.work_assignments w
     where w.member_id = v_member and w.status in ('assigned', 'in_progress', 'changes_requested')
       and w.due_date is not null and w.due_date >= v_today - 30
    union all
    -- Requests the member owns (or sent and nobody has accepted yet): the day they are needed by.
    select 'request-' || r.request_id, 'Needed by: ' || r.title, r.needed_by, null, null, null, r.brief, '/requests'
      from public.department_requests r
     where (r.owner_member_id = v_member or (r.requested_by_member_id = v_member and r.owner_member_id is null))
       and r.status in ('sent', 'accepted', 'returned') and r.needed_by >= v_today - 30
    union all
    -- Content posts the member owns, on their planned day, until published or dropped.
    select 'post-' || p.post_id, 'Post: ' || p.title, p.planned_on, null, null, null, p.notes, '/calendar'
      from public.content_posts p
     where p.owner_member_id = v_member and p.status in ('planned', 'approved', 'scheduled') and p.planned_on >= v_today - 30
    union all
    -- Events the member is going to or runs, with their times and place.
    select 'event-' || d.drive_id, d.title, null, d.starts_at, d.ends_at, d.location, d.details, '/drives'
      from public.drives d
     where d.kind = 'event' and d.status = 'open' and d.ends_at >= now() - interval '30 days'
       and (d.poc_member_id = v_member
            or exists (select 1 from public.drive_rsvps x where x.drive_id = d.drive_id and x.member_id = v_member and x.status = 'going'))
    union all
    -- Events from conversations the member answered "Going" to.
    select 'chat-' || e.message_id, e.title, null, e.starts_at, e.ends_at, nullif(e.place, ''), null, '/messages?c=' || msg.channel_id || '&m=' || e.message_id
      from public.message_events e
      join public.messages msg on msg.message_id = e.message_id and msg.hidden_at is null and msg.removed_at is null
      join public.message_event_rsvps x on x.message_id = e.message_id and x.member_id = v_member and x.status = 'going'
     where app.is_channel_member(v_member, msg.channel_id) and e.ends_at >= now() - interval '30 days'
    union all
    -- Meetings the member is invited to.
    select 'meeting-' || mt.meeting_id, mt.title, null, mt.starts_at, mt.ends_at, nullif(mt.place, ''), mt.agenda, '/meetings?m=' || mt.meeting_id
      from public.meetings mt
      join public.meeting_invitees mi on mi.meeting_id = mt.meeting_id and mi.member_id = v_member
     where mt.status <> 'cancelled' and mt.ends_at >= now() - interval '30 days'
  )
  select string_agg(
           app.ics_line('BEGIN:VEVENT')
        || app.ics_line('UID:' || i.uid || '@portal.projectkitab')
        || app.ics_line('DTSTAMP:' || v_stamp)
        || case when i.day is not null
                then app.ics_line('DTSTART;VALUE=DATE:' || to_char(i.day, 'YYYYMMDD'))
                  || app.ics_line('DTEND;VALUE=DATE:' || to_char(i.day + 1, 'YYYYMMDD'))
                  || app.ics_line('TRANSP:TRANSPARENT')
                else app.ics_line('DTSTART:' || app.ics_utc(i.starts_at)) || app.ics_line('DTEND:' || app.ics_utc(i.ends_at)) end
        || app.ics_line('SUMMARY:' || app.ics_text(i.summary))
        || case when i.location is not null then app.ics_line('LOCATION:' || app.ics_text(i.location)) else '' end
        || app.ics_line('DESCRIPTION:' || app.ics_text(
             concat_ws(E'\n\n', nullif(left(btrim(coalesce(i.details, '')), 500), ''),
                       'Open in the portal: ' || v_portal || i.path)))
        || app.ics_line('END:VEVENT'), '' order by coalesce(i.starts_at, i.day::timestamptz), i.uid)
    into v_out
    from items i;

  return app.ics_line('BEGIN:VCALENDAR')
      || app.ics_line('VERSION:2.0')
      || app.ics_line('PRODID:-//Project Kitab//Portal calendar//EN')
      || app.ics_line('CALSCALE:GREGORIAN')
      || app.ics_line('METHOD:PUBLISH')
      || app.ics_line('X-WR-CALNAME:Project Kitab portal')
      || app.ics_line('X-WR-TIMEZONE:Asia/Kolkata')
      || app.ics_line('REFRESH-INTERVAL;VALUE=DURATION:PT6H')
      || app.ics_line('X-PUBLISHED-TTL:PT6H')
      || coalesce(v_out, '')
      || app.ics_line('END:VCALENDAR');
end $$;
