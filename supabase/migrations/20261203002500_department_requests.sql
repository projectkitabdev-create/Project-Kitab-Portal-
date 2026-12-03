-- =============================================================================
-- Migration 2500: feature B, cross-department requests.
-- Source: docs/departments/management.md ("Working across departments"), graphic-design.md,
-- content-writing.md, social-media-marketing.md, pr-outreach.md.
--
--  - Any member sends a request FROM one of their departments TO another: copy, design,
--    volunteers, a partner introduction, or something else. It carries a brief, a needed-by
--    date and an optional https link (shared folder, references).
--  - The receiving department's heads accept it (naming an owner from that department) or send
--    it back saying what's missing, within 1 WORKING day (Mon-Fri, India time; holidays are
--    not modelled). The requester can fix the brief and send it again.
--  - The owner or a receiving head marks it delivered, with a note and an optional link.
--  - The requester (or a head of the sending department) can withdraw it before delivery.
--  - Graphic Design's "5 working days before the publish date" is a PROPOSED rule: shown as
--    guidance on the page, not enforced.
--  - Disagreements go up the escalation ladder (Issues), not to the board.
-- =============================================================================

create table public.department_requests (
  request_id           text primary key default ('REQ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  from_department_id   text not null references public.departments(department_id),
  to_department_id     text not null references public.departments(department_id),
  kind                 text not null check (kind in ('copy', 'design', 'volunteers', 'partner_intro', 'other')),
  title                text not null check (length(title) between 5 and 120),
  brief                text not null check (length(brief) between 20 and 2000),
  needed_by            date not null,
  link_url             text check (link_url is null or link_url ~* '^https://[^\s]+$'),
  status               text not null default 'sent' check (status in ('sent', 'accepted', 'returned', 'delivered', 'withdrawn')),
  requested_by_member_id text not null references public.members(member_id),
  sent_at              timestamptz not null default now(),
  reply_due_at         timestamptz not null,
  replied_at           timestamptz,
  owner_member_id      text references public.members(member_id),
  return_reason        text,
  delivered_at         timestamptz,
  delivery_note        text,
  delivery_url         text check (delivery_url is null or delivery_url ~* '^https://[^\s]+$'),
  withdrawn_at         timestamptz,
  updated_at           timestamptz not null default now(),
  constraint request_other_department check (from_department_id <> to_department_id),
  constraint request_owner_when_accepted check (status not in ('accepted', 'delivered') or owner_member_id is not null)
);
create index department_requests_to_idx on public.department_requests (to_department_id, status, reply_due_at);
create index department_requests_from_idx on public.department_requests (from_department_id, status);

create table public.department_request_events (
  event_id        uuid primary key default gen_random_uuid(),
  request_id      text not null references public.department_requests(request_id) on delete cascade,
  kind            text not null check (kind in ('sent', 'accepted', 'returned', 'resent', 'delivered', 'withdrawn')),
  actor_member_id text not null references public.members(member_id),
  note            text check (note is null or length(note) <= 2000),
  created_at      timestamptz not null default now()
);
create index department_request_events_idx on public.department_request_events (request_id, created_at);

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests'));

-- ------------------------------------------------------------------- helpers --
-- The end of the next working day (Mon-Fri, India time) after p_from: a request sent at any time
-- on Friday is due by the end of Monday.
create or replace function app.next_working_day_end(p_from timestamptz)
returns timestamptz language plpgsql immutable set search_path = '' as $$
declare v_day date := (p_from at time zone 'Asia/Kolkata')::date + 1;
begin
  while extract(isodow from v_day) in (6, 7) loop v_day := v_day + 1; end loop;
  return ((v_day + 1)::timestamp at time zone 'Asia/Kolkata');
end $$;

create or replace function app.is_department_member(p_member text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_departments where member_id = p_member and department_id = p_department)
$$;

create or replace function app.can_see_request(p_request text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.department_requests r where r.request_id = p_request and (
           r.requested_by_member_id = app.current_member_id() or r.owner_member_id = app.current_member_id()
        or app.is_department_member(app.current_member_id(), r.from_department_id)
        or app.is_department_member(app.current_member_id(), r.to_department_id)
        or app.is_department_head(r.from_department_id) or app.is_department_head(r.to_department_id)
        or app.has_capability('work.read.all')))
$$;

create or replace function app.locked_request(p_request text)
returns public.department_requests language plpgsql volatile security definer set search_path = '' as $$
declare v public.department_requests;
begin
  select * into v from public.department_requests where request_id = p_request for update;
  perform app.require(found and app.can_see_request(p_request), 'REQUEST_NOT_FOUND');
  return v;
end $$;

create or replace function app.department_heads(p_department text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and ra.department_id = p_department and ra.role_code in ('department_director', 'department_manager', 'acting_manager')
$$;

-- ----------------------------------------------------------------------- RLS --
alter table public.department_requests enable row level security;
alter table public.department_request_events enable row level security;
create policy department_requests_read on public.department_requests for select to authenticated using (app.can_see_request(request_id));
create policy department_request_events_read on public.department_request_events for select to authenticated using (app.can_see_request(request_id));
grant select on public.department_requests, public.department_request_events to authenticated;

-- ----------------------------------------------------------------------- API --
create or replace function api.send_department_request(p_from_department_id text, p_to_department_id text, p_kind text,
  p_title text, p_brief text, p_needed_by date, p_link_url text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_title text; v_brief text; v_link text; v_id text; v_due timestamptz; v_from text; v_to text;
begin
  perform app.require(app.is_department_member(v_actor, p_from_department_id) or app.is_department_head(p_from_department_id), 'REQUEST_FROM_NOT_YOUR_DEPARTMENT');
  select name into v_from from public.departments where department_id = p_from_department_id and status = 'active';
  select name into v_to from public.departments where department_id = p_to_department_id and status = 'active';
  perform app.require(v_from is not null and v_to is not null and p_from_department_id <> p_to_department_id, 'REQUEST_DEPARTMENT_INVALID');
  perform app.require(p_kind in ('copy', 'design', 'volunteers', 'partner_intro', 'other'), 'REQUEST_KIND_INVALID');
  v_title := app.clean_text(p_title, 5, 120, 'REQUEST_TITLE_REQUIRED');
  v_brief := app.clean_text(p_brief, 20, 2000, 'REQUEST_BRIEF_REQUIRED');
  perform app.require(p_needed_by is not null and p_needed_by >= (now() at time zone 'Asia/Kolkata')::date, 'REQUEST_NEEDED_BY_INVALID');
  v_link := nullif(btrim(coalesce(p_link_url, '')), '');
  perform app.require(v_link is null or v_link ~* '^https://[^\s]+$', 'REQUEST_LINK_INVALID');
  v_due := app.next_working_day_end(now());
  insert into public.department_requests (from_department_id, to_department_id, kind, title, brief, needed_by, link_url, requested_by_member_id, reply_due_at)
  values (p_from_department_id, p_to_department_id, p_kind, v_title, v_brief, p_needed_by, v_link, v_actor, v_due)
  returning request_id into v_id;
  insert into public.department_request_events (request_id, kind, actor_member_id, note) values (v_id, 'sent', v_actor, null);
  perform app.audit('requests', 'request.sent', null, v_id, p_to_department_id, v_title, jsonb_build_object('from', p_from_department_id, 'kind', p_kind));
  perform app.notify(h, 'requests', 'request.sent', 'New request from ' || v_from, left(v_title, 100) || '. Accept or send it back within 1 working day.',
                     'requests', v_id, 'high')
  from app.department_heads(p_to_department_id) h where h <> v_actor;
  return jsonb_build_object('ok', true, 'requestId', v_id, 'replyDueAt', v_due);
end $$;

-- A receiving head accepts and names the owner (any member of the receiving department, themselves included).
create or replace function api.accept_department_request(p_request_id text, p_owner_member_id text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.department_requests; v_note text;
begin
  v := app.locked_request(p_request_id);
  perform app.require(app.is_department_head(v.to_department_id), 'REQUEST_RECEIVING_HEADS_ONLY');
  perform app.require(v.status = 'sent', 'REQUEST_NOT_WAITING');
  perform app.require(exists (select 1 from public.members m where m.member_id = p_owner_member_id and m.status = 'active')
                      and app.is_department_member(p_owner_member_id, v.to_department_id), 'REQUEST_OWNER_INVALID');
  v_note := nullif(app.clean_text(coalesce(p_note, ''), 0, 1000, 'REQUEST_NOTE_TOO_LONG'), '');
  update public.department_requests set status = 'accepted', owner_member_id = p_owner_member_id, replied_at = now(), updated_at = now()
   where request_id = p_request_id;
  insert into public.department_request_events (request_id, kind, actor_member_id, note) values (p_request_id, 'accepted', v_actor, v_note);
  perform app.audit('requests', 'request.accepted', p_owner_member_id, p_request_id, v.to_department_id, v_note, '{}');
  if v.requested_by_member_id <> v_actor then
    perform app.notify(v.requested_by_member_id, 'requests', 'request.accepted', 'Request accepted', left(v.title, 100) || coalesce(': ' || left(v_note, 150), ''),
                       'requests', p_request_id, 'normal');
  end if;
  if p_owner_member_id <> v_actor then
    perform app.notify(p_owner_member_id, 'requests', 'request.owner', 'A request is yours',
                       left(v.title, 100) || '. Needed by ' || to_char(v.needed_by, 'DD Mon YYYY') || '.', 'requests', p_request_id, 'high');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.return_department_request(p_request_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.department_requests; v_reason text;
begin
  v := app.locked_request(p_request_id);
  perform app.require(app.is_department_head(v.to_department_id), 'REQUEST_RECEIVING_HEADS_ONLY');
  perform app.require(v.status = 'sent', 'REQUEST_NOT_WAITING');
  v_reason := app.clean_text(p_reason, 10, 1000, 'REQUEST_RETURN_REASON_REQUIRED');
  update public.department_requests set status = 'returned', return_reason = v_reason, replied_at = now(), updated_at = now()
   where request_id = p_request_id;
  insert into public.department_request_events (request_id, kind, actor_member_id, note) values (p_request_id, 'returned', v_actor, v_reason);
  perform app.audit('requests', 'request.returned', null, p_request_id, v.to_department_id, v_reason, '{}');
  perform app.notify(v.requested_by_member_id, 'requests', 'request.returned', 'Request sent back', left(v.title, 80) || ': ' || left(v_reason, 200),
                     'requests', p_request_id, 'high');
  return jsonb_build_object('ok', true);
end $$;

-- The requester fixes the brief (and may move the date or link) and sends it again; a new reply clock starts.
create or replace function api.resend_department_request(p_request_id text, p_brief text, p_needed_by date, p_link_url text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.department_requests; v_brief text; v_link text; v_due timestamptz;
begin
  v := app.locked_request(p_request_id);
  perform app.require(v.requested_by_member_id = v_actor, 'REQUEST_REQUESTER_ONLY');
  perform app.require(v.status = 'returned', 'REQUEST_NOT_RETURNED');
  v_brief := app.clean_text(p_brief, 20, 2000, 'REQUEST_BRIEF_REQUIRED');
  perform app.require(p_needed_by is not null and p_needed_by >= (now() at time zone 'Asia/Kolkata')::date, 'REQUEST_NEEDED_BY_INVALID');
  v_link := nullif(btrim(coalesce(p_link_url, '')), '');
  perform app.require(v_link is null or v_link ~* '^https://[^\s]+$', 'REQUEST_LINK_INVALID');
  v_due := app.next_working_day_end(now());
  update public.department_requests set status = 'sent', brief = v_brief, needed_by = p_needed_by, link_url = v_link, sent_at = now(),
         reply_due_at = v_due, replied_at = null, return_reason = null, updated_at = now()
   where request_id = p_request_id;
  insert into public.department_request_events (request_id, kind, actor_member_id, note) values (p_request_id, 'resent', v_actor, null);
  perform app.audit('requests', 'request.resent', null, p_request_id, v.to_department_id, null, '{}');
  perform app.notify(h, 'requests', 'request.sent', 'Request sent again', left(v.title, 100) || '. The brief was updated.', 'requests', p_request_id, 'high')
  from app.department_heads(v.to_department_id) h where h <> v_actor;
  return jsonb_build_object('ok', true, 'replyDueAt', v_due);
end $$;

create or replace function api.deliver_department_request(p_request_id text, p_note text, p_delivery_url text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.department_requests; v_note text; v_link text;
begin
  v := app.locked_request(p_request_id);
  perform app.require(v.owner_member_id = v_actor or app.is_department_head(v.to_department_id), 'REQUEST_OWNER_ONLY');
  perform app.require(v.status = 'accepted', 'REQUEST_NOT_ACCEPTED');
  v_note := app.clean_text(p_note, 5, 1000, 'REQUEST_DELIVERY_NOTE_REQUIRED');
  v_link := nullif(btrim(coalesce(p_delivery_url, '')), '');
  perform app.require(v_link is null or v_link ~* '^https://[^\s]+$', 'REQUEST_LINK_INVALID');
  update public.department_requests set status = 'delivered', delivered_at = now(), delivery_note = v_note, delivery_url = v_link, updated_at = now()
   where request_id = p_request_id;
  insert into public.department_request_events (request_id, kind, actor_member_id, note) values (p_request_id, 'delivered', v_actor, v_note);
  perform app.audit('requests', 'request.delivered', null, p_request_id, v.to_department_id, v_note, '{}');
  if v.requested_by_member_id <> v_actor then
    perform app.notify(v.requested_by_member_id, 'requests', 'request.delivered', 'Request delivered', left(v.title, 80) || ': ' || left(v_note, 200),
                       'requests', p_request_id, 'normal');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.withdraw_department_request(p_request_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.department_requests; v_reason text;
begin
  v := app.locked_request(p_request_id);
  perform app.require(v.requested_by_member_id = v_actor or app.is_department_head(v.from_department_id), 'REQUEST_REQUESTER_ONLY');
  perform app.require(v.status in ('sent', 'accepted', 'returned'), 'REQUEST_ALREADY_CLOSED');
  v_reason := app.clean_text(p_reason, 5, 1000, 'REQUEST_WITHDRAW_REASON_REQUIRED');
  update public.department_requests set status = 'withdrawn', withdrawn_at = now(), updated_at = now() where request_id = p_request_id;
  insert into public.department_request_events (request_id, kind, actor_member_id, note) values (p_request_id, 'withdrawn', v_actor, v_reason);
  perform app.audit('requests', 'request.withdrawn', null, p_request_id, v.to_department_id, v_reason, '{}');
  perform app.notify(n, 'requests', 'request.withdrawn', 'Request withdrawn', left(v.title, 80) || ': ' || left(v_reason, 200), 'requests', p_request_id, 'normal')
  from (select h as n from app.department_heads(v.to_department_id) h union select v.owner_member_id) x where n is not null and n <> v_actor;
  return jsonb_build_object('ok', true);
end $$;

-- The receiving department's active members, for choosing an owner (heads of that department only).
create or replace function api.request_owner_options(p_request_id text)
returns table (member_id text, display_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v public.department_requests;
begin
  perform app.require_member();
  select * into v from public.department_requests where request_id = p_request_id;
  perform app.require(found and app.is_department_head(v.to_department_id), 'REQUEST_RECEIVING_HEADS_ONLY');
  return query select m.member_id, m.display_name from public.members m
    join public.member_departments md on md.member_id = m.member_id and md.department_id = v.to_department_id
    where m.status = 'active' order by m.display_name;
end $$;

-- The requests this member can see (open ones, plus anything closed in the last 30 days), with the
-- requester's and owner's names (members can't read each other's member rows directly).
create or replace function api.my_department_requests()
returns table (request_id text, from_department_id text, to_department_id text, kind text, title text, brief text, needed_by date,
               link_url text, status text, requested_by_member_id text, requester_name text, sent_at timestamptz, reply_due_at timestamptz,
               replied_at timestamptz, owner_member_id text, owner_name text, return_reason text, delivered_at timestamptz,
               delivery_note text, delivery_url text, withdrawn_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  return query
    select r.request_id, r.from_department_id, r.to_department_id, r.kind, r.title, r.brief, r.needed_by, r.link_url, r.status,
           r.requested_by_member_id, rq.display_name, r.sent_at, r.reply_due_at, r.replied_at, r.owner_member_id, ow.display_name,
           r.return_reason, r.delivered_at, r.delivery_note, r.delivery_url, r.withdrawn_at, r.updated_at
    from public.department_requests r
    join public.members rq on rq.member_id = r.requested_by_member_id
    left join public.members ow on ow.member_id = r.owner_member_id
    where app.can_see_request(r.request_id)
      and (r.status in ('sent', 'accepted', 'returned') or r.updated_at > now() - interval '30 days')
    order by r.needed_by, r.sent_at
    limit 300;
end $$;

do $$
declare f text;
begin
  foreach f in array array['api.my_department_requests()', 'api.send_department_request(text, text, text, text, text, date, text)',
                           'api.accept_department_request(text, text, text)', 'api.return_department_request(text, text)',
                           'api.resend_department_request(text, text, date, text)', 'api.deliver_department_request(text, text, text)',
                           'api.withdraw_department_request(text, text)', 'api.request_owner_options(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app.next_working_day_end(timestamptz)', 'app.is_department_member(text, text)', 'app.locked_request(text)',
                           'app.department_heads(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke all on function app.can_see_request(text) from public, anon';
  execute 'grant execute on function app.can_see_request(text) to authenticated';
end $$;
