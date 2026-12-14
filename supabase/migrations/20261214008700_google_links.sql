-- =============================================================================
-- Migration 8700: link-based Google integration (owner decision D11(c), 14 Dec 2026).
-- No Google sign-in, OAuth or Google Cloud project: the portal only stores and shows links.
--  - Meet links: each department board may carry the Google Meet link of the department's
--    regular (weekly) meeting, with a short "when" note. Only https://meet.google.com/... is
--    accepted. The department's Director or Division Director, Integrated Operations (Manager
--    and Director), the Executive Council and the Managing Trustee set it (owner, 14 Dec 2026);
--    the department's members see a Join button on the board. Drives and events carry none.
--  - Personal calendar feed: each member may turn on a secret calendar link (an ICS feed) that
--    Google Calendar, Apple Calendar or Outlook can subscribe to. It lists the member's own open
--    work due dates, the requests they own, the content posts they own and the events they are
--    going to or run. Drives are left out (on hold, D11(d)).
--    The link is guarded by a random token the member can replace (the old link stops working)
--    or turn off. The token is kept in the app schema, which no signed-in user can read; it is
--    stored as is (not hashed) so Profile can always show the link to copy, like Google's own
--    "secret address". It only ever opens that member's own read-only calendar.
--  - The feed is served by the Edge Function supabase/functions/calendar-feed, which calls
--    api.calendar_feed(token) with the public anon key. That function is the only one open to
--    anon besides the registry export (migration 1500).
-- Docs, Sheets and Slides links need no database change: the website previews any https link
-- field in Google's own viewer (web/src/components/DriveLink.tsx).
-- =============================================================================

-- ---------------------------------------------------------------------------- Meet links
-- A Google Meet link: https://meet.google.com/abc-defg-hij (or a lookup/nickname path), with an
-- optional query string. Empty means "no link".
create or replace function app.meet_url_or_null(p_value text, p_code text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if v = '' then return null; end if;
  if length(v) > 300 or v !~ '^https://meet\.google\.com/(lookup/)?[A-Za-z0-9_-]{3,60}(\?[^\s#]{0,200})?$' then
    raise exception using errcode = 'P0001', message = p_code;
  end if;
  return v;
end $$;

-- Who may set a department's meeting link: its Director or Division Director (department-scoped)
-- and everyone above them on the ladder (organisation-wide). Department managers may not.
insert into public.role_groups (group_code, role_code)
select 'meet_link_setter', r from unnest(array['department_director', 'division_director']) r
union all
select 'meet_link_setter_all', r from unnest(array['integrated_operations', 'integrated_operations_director',
                                                   'executive_council', 'managing_trustee']) r;

create table public.department_meetings (
  department_id text primary key references public.departments(department_id) on delete cascade,
  meet_url      text not null check (length(meet_url) <= 300
                                     and meet_url ~ '^https://meet\.google\.com/(lookup/)?[A-Za-z0-9_-]{3,60}(\?[^\s#]{0,200})?$'),
  schedule      text check (schedule is null or length(schedule) between 1 and 80),
  updated_by_member_id text not null references public.members(member_id),
  updated_at    timestamptz not null default now()
);
comment on table public.department_meetings is
  'The Google Meet link of each department''s regular meeting, shown on its board (migration 8700).';

-- May the member set this department's meeting link?
create or replace function app.can_set_meet_link(p_member text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.member_in_group(p_member, 'meet_link_setter', p_department)
                                   or app.member_in_group(p_member, 'meet_link_setter_all'))
$$;

-- Who sees it: the department's members, anyone appointed to a role in it, and those who may set it.
create or replace function app.can_read_meet_link(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_departments md
                  where md.member_id = app.current_member_id() and md.department_id = p_department)
      or exists (select 1 from public.role_assignments ra
                  where ra.member_id = app.current_member_id() and ra.department_id = p_department and ra.revoked_at is null)
      or app.can_set_meet_link(app.current_member_id(), p_department)
$$;

alter table public.department_meetings enable row level security;
create policy department_meetings_read on public.department_meetings for select to authenticated
  using (app.can_read_meet_link(department_id));
revoke all on public.department_meetings from anon, authenticated;
grant select on public.department_meetings to authenticated;

-- Set, change or clear (empty link) a department's meeting link and its "when" note.
create or replace function api.set_department_meet_link(p_department_id text, p_meet_url text, p_schedule text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_url text; v_when text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(exists (select 1 from public.departments d where d.department_id = p_department_id and d.status = 'active'),
                      'DEPARTMENT_NOT_FOUND');
  perform app.require(app.can_set_meet_link(v_me, p_department_id), 'MEET_LINK_NOT_ALLOWED');
  v_url := app.meet_url_or_null(p_meet_url, 'MEET_URL_INVALID');
  if v_url is null then
    delete from public.department_meetings where department_id = p_department_id;
  else
    v_when := nullif(app.clean_text(p_schedule, 0, 80, 'MEET_SCHEDULE_INVALID'), '');
    insert into public.department_meetings (department_id, meet_url, schedule, updated_by_member_id)
    values (p_department_id, v_url, v_when, v_me)
    on conflict (department_id) do update set meet_url = excluded.meet_url, schedule = excluded.schedule,
      updated_by_member_id = excluded.updated_by_member_id, updated_at = now();
  end if;
  perform app.audit('departments', 'department.meet_link_set', null, p_department_id, p_department_id, null,
                    jsonb_build_object('set', v_url is not null));
  return jsonb_build_object('ok', true, 'meetUrl', v_url, 'schedule', v_when);
end $$;

-- ---------------------------------------------------------------------------- calendar feed
create table app.calendar_feeds (
  member_id    text primary key references public.members(member_id) on delete cascade,
  token        text not null unique check (token ~ '^pkcal_[0-9a-f]{64}$'),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
revoke all on app.calendar_feeds from public, anon, authenticated;

-- The member's own feed: whether it is on, its token and when a calendar last fetched it.
create or replace function api.my_calendar_feed()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); f app.calendar_feeds;
begin
  select * into f from app.calendar_feeds where member_id = v_me;
  if not found then return jsonb_build_object('ok', true, 'on', false); end if;
  return jsonb_build_object('ok', true, 'on', true, 'token', f.token, 'createdAt', f.created_at, 'lastUsedAt', f.last_used_at);
end $$;

-- Turn the feed on, or replace its token: any calendar using the old link stops updating.
create or replace function api.reset_calendar_feed()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_token text := 'pkcal_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
        v_had boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.rate_limit('calendar_feed_reset', 10, interval '1 day');
  v_had := exists (select 1 from app.calendar_feeds where member_id = v_me);
  insert into app.calendar_feeds (member_id, token) values (v_me, v_token)
  on conflict (member_id) do update set token = excluded.token, created_at = now(), last_used_at = null;
  perform app.audit('calendar', case when v_had then 'calendar_feed.reset' else 'calendar_feed.on' end, null, v_me, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'on', true, 'token', v_token, 'createdAt', now());
end $$;

-- Turn the feed off: the link stops working.
create or replace function api.turn_off_calendar_feed()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  delete from app.calendar_feeds where member_id = v_me;
  perform app.require(found, 'CALENDAR_FEED_NOT_ON');
  perform app.audit('calendar', 'calendar_feed.off', null, v_me, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'on', false);
end $$;

-- iCalendar text escaping (RFC 5545 §3.3.11) and line folding at 73 characters (§3.1).
create or replace function app.ics_text(p text)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(coalesce(p, ''), '\', '\\'), ';', '\;'), ',', '\,'), E'\r', ''), E'\n', '\n')
$$;
create or replace function app.ics_line(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(p, '(.{73})(?=.)', E'\\1\r\n ', 'g') || E'\r\n'
$$;
create or replace function app.ics_utc(p timestamptz)
returns text language sql immutable set search_path = '' as $$
  select to_char(p at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"')
$$;

-- The calendar itself, for the Edge Function, which also passes the portal's address. Raises CALENDAR_FEED_NOT_FOUND for an unknown,
-- replaced or turned-off token, or a member who is no longer active.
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

revoke all on function app.meet_url_or_null(text, text), app.can_set_meet_link(text, text), app.ics_text(text), app.ics_line(text), app.ics_utc(timestamptz)
  from public, anon, authenticated;
revoke all on function api.set_department_meet_link(text, text, text), api.my_calendar_feed(), api.reset_calendar_feed(),
  api.turn_off_calendar_feed(), api.calendar_feed(text, text) from public, anon;
grant execute on function api.set_department_meet_link(text, text, text), api.my_calendar_feed(), api.reset_calendar_feed(),
  api.turn_off_calendar_feed() to authenticated;
-- RLS calls it for the signed-in member.
revoke all on function app.can_read_meet_link(text) from public, anon;
grant execute on function app.can_read_meet_link(text) to authenticated;
-- The feed is fetched by calendar apps with no sign-in: the anon key plus the secret token.
grant execute on function api.calendar_feed(text, text) to anon;
