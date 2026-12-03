-- =============================================================================
-- Migration 2900: leaves and complaints (rework Phase 7, decision R6).
--
-- Owner decisions, 3 Dec 2026:
--  Leaves
--  - Any active member asks for leave: dates, kind and a reason.
--  - Department managers and everyone above (directors, acting managers, Integrated
--    Operations and its director, HR, the Executive Council, managing trustees) see every
--    member's leave across the organisation.
--  - Only HR approves or declines a leave, never their own. A decline needs a reason.
--  - The member can withdraw a leave that has not started yet.
--  Complaints
--  - Any active member files a complaint, optionally naming the member it is about.
--  - Only HR sees complaints. Integrated Operations and the Executive Council do not.
--  - When the person named holds the HR role, the Executive Council and the OTHER HR
--    members handle it; the person named never sees it.
--  - The person who filed it sees its status and HR's final outcome, never the internal
--    notes. The person named is not told.
--  - References: LVE-0001 and CPL-0001. Leaves appear in Records and their history;
--    complaints stay on their own page and never appear in Records or search.
-- =============================================================================

-- ------------------------------------------------------------------ tables --
create sequence app.ref_leave_seq;
create sequence app.ref_complaint_seq;

create table public.leaves (
  leave_id            text primary key default ('LV-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  ref_no              int not null default nextval('app.ref_leave_seq') unique,
  ref                 text generated always as ('LVE-' || lpad(ref_no::text, greatest(4, length(ref_no::text)), '0')) stored,
  member_id           text not null references public.members(member_id),
  department_id       text references public.departments(department_id),
  kind                text not null check (kind in ('personal', 'medical', 'exams', 'family', 'other')),
  starts_on           date not null,
  ends_on             date not null,
  reason              text not null check (length(reason) between 10 and 1000),
  status              text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  requested_at        timestamptz not null default now(),
  decided_at          timestamptz,
  decided_by_member_id text references public.members(member_id),
  decision_note       text check (decision_note is null or length(decision_note) <= 1000),
  withdrawn_at        timestamptz,
  updated_at          timestamptz not null default now(),
  constraint leave_dates check (ends_on >= starts_on and ends_on - starts_on < 90),
  constraint leave_decided check ((status not in ('approved', 'declined') or decided_at is not null) and (status <> 'pending' or decided_at is null)),
  constraint leave_not_self_decided check (decided_by_member_id is null or decided_by_member_id <> member_id)
);
create index leaves_member_idx on public.leaves (member_id, starts_on desc);
create index leaves_status_idx on public.leaves (status, starts_on);

create table public.leave_events (
  event_id        uuid primary key default gen_random_uuid(),
  leave_id        text not null references public.leaves(leave_id) on delete cascade,
  kind            text not null check (kind in ('requested', 'approved', 'declined', 'withdrawn')),
  actor_member_id text not null references public.members(member_id),
  note            text check (note is null or length(note) <= 1000),
  created_at      timestamptz not null default now()
);
create index leave_events_idx on public.leave_events (leave_id, created_at);

create table public.complaints (
  complaint_id        text primary key default ('CP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  ref_no              int not null default nextval('app.ref_complaint_seq') unique,
  ref                 text generated always as ('CPL-' || lpad(ref_no::text, greatest(4, length(ref_no::text)), '0')) stored,
  filed_by_member_id  text not null references public.members(member_id),
  against_member_id   text references public.members(member_id),
  category            text not null check (category in ('conduct', 'harassment', 'discrimination', 'safety', 'misuse', 'other')),
  title               text not null check (length(title) between 5 and 120),
  details             text not null check (length(details) between 20 and 3000),
  status              text not null default 'open' check (status in ('open', 'in_review', 'closed')),
  filed_at            timestamptz not null default now(),
  review_started_at   timestamptz,
  closed_at           timestamptz,
  closed_by_member_id text references public.members(member_id),
  outcome             text check (outcome is null or length(outcome) between 10 and 1500),
  updated_at          timestamptz not null default now(),
  constraint complaint_not_self check (against_member_id is null or against_member_id <> filed_by_member_id),
  constraint complaint_closed check ((status = 'closed') = (closed_at is not null and outcome is not null))
);
create index complaints_status_idx on public.complaints (status, filed_at);

-- Internal record of handling. Never shown to the person who filed it.
create table public.complaint_events (
  event_id        uuid primary key default gen_random_uuid(),
  complaint_id    text not null references public.complaints(complaint_id) on delete cascade,
  kind            text not null check (kind in ('filed', 'review_started', 'note', 'closed')),
  actor_member_id text not null references public.members(member_id),
  note            text check (note is null or length(note) <= 2000),
  created_at      timestamptz not null default now()
);
create index complaint_events_idx on public.complaint_events (complaint_id, created_at);

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints'));

-- ----------------------------------------------------------------- helpers --
-- Department managers and everyone above.
create or replace function app.can_see_leaves()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null
                    and ra.role_code in ('department_manager', 'department_director', 'acting_manager', 'integrated_operations',
                                         'integrated_operations_director', 'hr_admin', 'executive_council', 'managing_trustee'))
$$;

create or replace function app.member_has_role(p_member text, p_role text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra where ra.member_id = p_member and ra.role_code = p_role and ra.revoked_at is null)
$$;

-- Who handles a complaint: HR; when it names an HR member, the Executive Council and the
-- other HR members. The person named never handles it.
create or replace function app.can_handle_complaint(p_complaint text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.complaints c where c.complaint_id = p_complaint
    and c.against_member_id is distinct from app.current_member_id()
    and (app.has_role('hr_admin')
         or (app.has_role('executive_council') and app.member_has_role(c.against_member_id, 'hr_admin'))))
$$;

create or replace function app.complaint_handlers(p_complaint text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
    from public.complaints c
    join public.role_assignments ra on ra.revoked_at is null
    join public.members m on m.member_id = ra.member_id and m.status = 'active'
   where c.complaint_id = p_complaint
     and ra.member_id is distinct from c.against_member_id
     and (ra.role_code = 'hr_admin'
          or (ra.role_code = 'executive_council' and app.member_has_role(c.against_member_id, 'hr_admin')))
$$;

create or replace function app.hr_members()
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
   where ra.revoked_at is null and ra.role_code = 'hr_admin'
$$;

-- --------------------------------------------------------------------- RLS --
alter table public.leaves enable row level security;
alter table public.leave_events enable row level security;
alter table public.complaints enable row level security;
alter table public.complaint_events enable row level security;

create policy leaves_read on public.leaves for select to authenticated
  using (member_id = app.current_member_id() or app.can_see_leaves());
create policy leave_events_read on public.leave_events for select to authenticated
  using (exists (select 1 from public.leaves l where l.leave_id = leave_events.leave_id
                  and (l.member_id = app.current_member_id() or app.can_see_leaves())));
-- The person who filed a complaint reads their own row (status and outcome); handlers read all of it.
create policy complaints_read on public.complaints for select to authenticated
  using (filed_by_member_id = app.current_member_id() or app.can_handle_complaint(complaint_id));
create policy complaint_events_read on public.complaint_events for select to authenticated
  using (app.can_handle_complaint(complaint_id));

grant select on public.leaves, public.leave_events, public.complaints, public.complaint_events to authenticated;

-- ------------------------------------------------------------------ leaves --
create or replace function api.request_leave(p_kind text, p_starts_on date, p_ends_on date, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_reason text := btrim(coalesce(p_reason, '')); v_id text; v_ref text; v_name text; v_hr text;
begin
  perform app.require(p_kind in ('personal', 'medical', 'exams', 'family', 'other'), 'LEAVE_KIND_INVALID');
  perform app.require(p_starts_on is not null and p_ends_on is not null and p_ends_on >= p_starts_on, 'LEAVE_DATES_INVALID');
  perform app.require(p_ends_on - p_starts_on < 90, 'LEAVE_TOO_LONG');
  perform app.require(p_starts_on >= current_date - 14, 'LEAVE_TOO_FAR_BACK');
  perform app.require(length(v_reason) between 10 and 1000, 'LEAVE_REASON_REQUIRED');
  perform app.require(not exists (select 1 from public.leaves l where l.member_id = v_me and l.status in ('pending', 'approved')
                                   and l.starts_on <= p_ends_on and l.ends_on >= p_starts_on), 'LEAVE_OVERLAPS');
  insert into public.leaves (member_id, department_id, kind, starts_on, ends_on, reason)
  select v_me, m.primary_department_id, p_kind, p_starts_on, p_ends_on, v_reason from public.members m where m.member_id = v_me
  returning leave_id, ref into v_id, v_ref;
  insert into public.leave_events (leave_id, kind, actor_member_id, note) values (v_id, 'requested', v_me, null);
  select display_name into v_name from public.members where member_id = v_me;
  for v_hr in select * from app.hr_members() loop
    if v_hr <> v_me then
      perform app.notify(v_hr, 'leaves', 'leave.requested', v_ref || ': leave to approve',
                         v_name || ' asked for leave from ' || to_char(p_starts_on, 'DD Mon') || ' to ' || to_char(p_ends_on, 'DD Mon YYYY') || '.',
                         'leaves', v_id);
    end if;
  end loop;
  perform app.audit('leaves', 'leave.requested', v_me, v_id, null, null, jsonb_build_object('kind', p_kind));
  return jsonb_build_object('ok', true, 'leaveId', v_id, 'ref', v_ref);
end $$;

create or replace function api.decide_leave(p_leave_id text, p_decision text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.leaves; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform app.require(app.has_role('hr_admin'), 'LEAVE_DECIDE_NOT_AUTHORISED');
  select * into v from public.leaves where leave_id = p_leave_id for update;
  perform app.require(found, 'LEAVE_NOT_FOUND');
  perform app.require(v.member_id <> v_me, 'LEAVE_OWN_DECISION');
  perform app.require(v.status = 'pending', 'LEAVE_NOT_PENDING');
  perform app.require(p_decision in ('approved', 'declined'), 'LEAVE_DECISION_INVALID');
  perform app.require(p_decision = 'approved' or length(coalesce(v_note, '')) >= 5, 'LEAVE_DECLINE_REASON_REQUIRED');
  perform app.require(v_note is null or length(v_note) <= 1000, 'LEAVE_NOTE_TOO_LONG');
  update public.leaves set status = p_decision, decided_at = now(), decided_by_member_id = v_me, decision_note = v_note, updated_at = now()
   where leave_id = p_leave_id;
  insert into public.leave_events (leave_id, kind, actor_member_id, note) values (p_leave_id, p_decision, v_me, v_note);
  perform app.notify(v.member_id, 'leaves', 'leave.' || p_decision,
                     v.ref || case when p_decision = 'approved' then ': your leave is approved' else ': your leave was declined' end,
                     coalesce(v_note, 'From ' || to_char(v.starts_on, 'DD Mon') || ' to ' || to_char(v.ends_on, 'DD Mon YYYY') || '.'),
                     'leaves', p_leave_id);
  perform app.audit('leaves', 'leave.' || p_decision, v.member_id, p_leave_id, v.department_id, v_note);
  return jsonb_build_object('ok', true, 'status', p_decision);
end $$;

create or replace function api.withdraw_leave(p_leave_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.leaves;
begin
  select * into v from public.leaves where leave_id = p_leave_id for update;
  perform app.require(found and v.member_id = v_me, 'LEAVE_NOT_FOUND');
  perform app.require(v.status in ('pending', 'approved') and v.starts_on > current_date, 'LEAVE_NOT_WITHDRAWABLE');
  update public.leaves set status = 'withdrawn', withdrawn_at = now(), updated_at = now() where leave_id = p_leave_id;
  insert into public.leave_events (leave_id, kind, actor_member_id, note) values (p_leave_id, 'withdrawn', v_me, null);
  if v.status = 'approved' then
    perform app.notify(v.decided_by_member_id, 'leaves', 'leave.withdrawn', v.ref || ': leave withdrawn',
                       'An approved leave from ' || to_char(v.starts_on, 'DD Mon') || ' was withdrawn by the member.', 'leaves', p_leave_id);
  end if;
  perform app.audit('leaves', 'leave.withdrawn', v_me, p_leave_id, v.department_id, null);
  return jsonb_build_object('ok', true);
end $$;

-- Visible leaves with names: managers and above see everyone's; others see their own.
create or replace function api.leaves()
returns table (leave_id text, ref text, member_id text, member_name text, department_id text, kind text, starts_on date, ends_on date,
               reason text, status text, requested_at timestamptz, decided_at timestamptz, decided_by_name text, decision_note text,
               mine boolean, can_decide boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_all boolean := app.can_see_leaves(); v_hr boolean := app.has_role('hr_admin');
begin
  return query
    select l.leave_id, l.ref, l.member_id, m.display_name, l.department_id, l.kind, l.starts_on, l.ends_on,
           l.reason, l.status, l.requested_at, l.decided_at, d.display_name, l.decision_note,
           l.member_id = v_me, v_hr and l.member_id <> v_me and l.status = 'pending'
      from public.leaves l
      join public.members m on m.member_id = l.member_id
      left join public.members d on d.member_id = l.decided_by_member_id
     where l.member_id = v_me or v_all
     order by (l.status = 'pending') desc, l.starts_on desc
     limit 500;
end $$;

-- -------------------------------------------------------------- complaints --
-- Names only, for choosing who a complaint is about.
create or replace function api.complaint_people()
returns table (member_id text, display_name text)
language sql stable security definer set search_path = '' as $$
  select m.member_id, m.display_name from public.members m
   where app.is_active_member() and m.status = 'active' and m.member_id <> app.current_member_id()
   order by m.display_name
$$;

create or replace function api.file_complaint(p_category text, p_title text, p_details text, p_against_member_id text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_title text := btrim(coalesce(p_title, '')); v_details text := btrim(coalesce(p_details, ''));
        v_against text := nullif(btrim(coalesce(p_against_member_id, '')), ''); v_id text; v_ref text; v_h text;
begin
  perform app.require(p_category in ('conduct', 'harassment', 'discrimination', 'safety', 'misuse', 'other'), 'COMPLAINT_CATEGORY_INVALID');
  perform app.require(length(v_title) between 5 and 120, 'COMPLAINT_TITLE_REQUIRED');
  perform app.require(length(v_details) between 20 and 3000, 'COMPLAINT_DETAILS_REQUIRED');
  perform app.require(v_against is null or v_against <> v_me, 'COMPLAINT_AGAINST_SELF');
  perform app.require(v_against is null or exists (select 1 from public.members where member_id = v_against), 'COMPLAINT_MEMBER_INVALID');
  insert into public.complaints (filed_by_member_id, against_member_id, category, title, details)
  values (v_me, v_against, p_category, v_title, v_details) returning complaint_id, ref into v_id, v_ref;
  insert into public.complaint_events (complaint_id, kind, actor_member_id, note) values (v_id, 'filed', v_me, null);
  -- The notice carries only the reference, so nothing sensitive sits in anyone's inbox.
  for v_h in select * from app.complaint_handlers(v_id) loop
    if v_h <> v_me then
      perform app.notify(v_h, 'complaints', 'complaint.filed', v_ref || ': new complaint', 'A member filed a complaint. Open Complaints to read it.',
                         'complaints', v_id, 'high');
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'complaintId', v_id, 'ref', v_ref);
end $$;

create or replace function app.locked_complaint(p_complaint text)
returns public.complaints language plpgsql volatile security definer set search_path = '' as $$
declare v public.complaints;
begin
  select * into v from public.complaints where complaint_id = p_complaint for update;
  perform app.require(found and app.can_handle_complaint(p_complaint), 'COMPLAINT_NOT_FOUND');
  return v;
end $$;

create or replace function api.start_complaint_review(p_complaint_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.complaints := app.locked_complaint(p_complaint_id);
begin
  perform app.require(v.status = 'open', 'COMPLAINT_NOT_OPEN');
  update public.complaints set status = 'in_review', review_started_at = now(), updated_at = now() where complaint_id = p_complaint_id;
  insert into public.complaint_events (complaint_id, kind, actor_member_id, note) values (p_complaint_id, 'review_started', v_me, null);
  perform app.notify(v.filed_by_member_id, 'complaints', 'complaint.review_started', v.ref || ': your complaint is being reviewed',
                     'HR has started looking into it. You will hear the outcome here.', 'complaints', p_complaint_id);
  return jsonb_build_object('ok', true, 'status', 'in_review');
end $$;

create or replace function api.add_complaint_note(p_complaint_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.complaints := app.locked_complaint(p_complaint_id); v_note text := btrim(coalesce(p_note, ''));
begin
  perform app.require(v.status <> 'closed', 'COMPLAINT_CLOSED');
  perform app.require(length(v_note) between 2 and 2000, 'COMPLAINT_NOTE_REQUIRED');
  insert into public.complaint_events (complaint_id, kind, actor_member_id, note) values (p_complaint_id, 'note', v_me, v_note);
  update public.complaints set updated_at = now() where complaint_id = p_complaint_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.close_complaint(p_complaint_id text, p_outcome text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.complaints := app.locked_complaint(p_complaint_id); v_outcome text := btrim(coalesce(p_outcome, ''));
begin
  perform app.require(v.status <> 'closed', 'COMPLAINT_CLOSED');
  perform app.require(length(v_outcome) between 10 and 1500, 'COMPLAINT_OUTCOME_REQUIRED');
  update public.complaints set status = 'closed', closed_at = now(), closed_by_member_id = v_me, outcome = v_outcome, updated_at = now()
   where complaint_id = p_complaint_id;
  insert into public.complaint_events (complaint_id, kind, actor_member_id, note) values (p_complaint_id, 'closed', v_me, v_outcome);
  perform app.notify(v.filed_by_member_id, 'complaints', 'complaint.closed', v.ref || ': outcome of your complaint', v_outcome, 'complaints', p_complaint_id);
  return jsonb_build_object('ok', true, 'status', 'closed');
end $$;

-- Complaints for this person: the ones they handle (with names and the internal record),
-- then the ones they filed (status and outcome only).
create or replace function api.complaints()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_handled jsonb; v_filed jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'complaintId', c.complaint_id, 'ref', c.ref, 'category', c.category, 'title', c.title, 'details', c.details,
           'status', c.status, 'filedAt', c.filed_at, 'closedAt', c.closed_at, 'outcome', c.outcome,
           'filedBy', fb.display_name, 'against', ag.display_name,
           'againstHr', coalesce(app.member_has_role(c.against_member_id, 'hr_admin'), false),
           'events', (select coalesce(jsonb_agg(jsonb_build_object('at', e.created_at, 'kind', e.kind, 'actor', am.display_name, 'note', e.note)
                                                order by e.created_at desc), '[]')
                        from public.complaint_events e left join public.members am on am.member_id = e.actor_member_id
                       where e.complaint_id = c.complaint_id))
         order by (c.status <> 'closed') desc, c.filed_at desc), '[]')
    into v_handled
    from public.complaints c
    join public.members fb on fb.member_id = c.filed_by_member_id
    left join public.members ag on ag.member_id = c.against_member_id
   where app.can_handle_complaint(c.complaint_id);

  select coalesce(jsonb_agg(jsonb_build_object(
           'complaintId', c.complaint_id, 'ref', c.ref, 'category', c.category, 'title', c.title,
           'status', c.status, 'filedAt', c.filed_at, 'closedAt', c.closed_at, 'outcome', c.outcome)
         order by c.filed_at desc), '[]')
    into v_filed
    from public.complaints c where c.filed_by_member_id = v_me;

  return jsonb_build_object('handles', app.has_role('hr_admin') or app.has_role('executive_council'), 'handled', v_handled, 'filed', v_filed);
end $$;

-- --------------------------------------------------------- record history --
-- Same as migration 2800, plus leaves (LVE-0001): the member and managers and above.
create or replace function api.record_history(p_ref text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member();
  v_key text := upper(btrim(coalesce(p_ref, '')));
  v_prefix text := split_part(v_key, '-', 1);
  v_no int;
  v_kind text; v_id text; v_ref text; v_title text; v_status text; v_events jsonb; v_mine boolean := false;
  w public.work_assignments; r public.department_requests; i public.issues; c public.campaigns; l public.leaves;
begin
  if v_key ~ '^(TSK|REQ|ISS|CMP|LVE)-[0-9]{1,9}$' then v_no := split_part(v_key, '-', 2)::int; end if;

  if v_prefix in ('TSK', 'WA') then
    select * into w from public.work_assignments x
     where (v_no is not null and x.ref_no = v_no) or (v_no is null and x.assignment_id = btrim(p_ref));
    if found and (w.member_id = v_me
                  or app.has_department_capability('work.read.department', w.department_id)
                  or app.has_capability('work.read.all')) then
      v_kind := 'task'; v_id := w.assignment_id; v_ref := w.ref; v_title := w.title; v_status := w.status; v_mine := w.member_id = v_me;
      select coalesce(jsonb_agg(e order by e ->> 'at' desc), '[]') into v_events from (
        select jsonb_build_object(
                 'at', a.created_at, 'event', a.event_type, 'actor', m.display_name,
                 'note', a.reason,
                 'details', case when a.event_type = 'work.stage_moved' then jsonb_build_object(
                     'from', (select s.label from public.workflow_stages s where s.template_id = w.workflow_template_id and s.stage_id = a.details ->> 'from'),
                     'to',   (select s.label from public.workflow_stages s where s.template_id = w.workflow_template_id and s.stage_id = a.details ->> 'to'))
                   else '{}'::jsonb end) e
          from public.audit_log a left join public.members m on m.member_id = a.actor_member_id
         where a.module = 'work' and a.event_type like 'work.%' and a.target_id = w.assignment_id
         order by a.created_at desc limit 200) x;
    end if;

  elsif v_prefix = 'REQ' then
    select * into r from public.department_requests x
     where (v_no is not null and x.ref_no = v_no) or (v_no is null and x.request_id = btrim(p_ref));
    if found and app.can_see_request(r.request_id) then
      v_kind := 'request'; v_id := r.request_id; v_ref := r.ref; v_title := r.title; v_status := r.status;
      select coalesce(jsonb_agg(e order by e ->> 'at' desc), '[]') into v_events from (
        select jsonb_build_object('at', ev.created_at, 'event', 'request.' || ev.kind, 'actor', m.display_name,
                                  'note', ev.note, 'details', '{}'::jsonb) e
          from public.department_request_events ev left join public.members m on m.member_id = ev.actor_member_id
         where ev.request_id = r.request_id
         order by ev.created_at desc limit 200) x;
    end if;

  elsif v_prefix = 'ISS' then
    select * into i from public.issues x
     where (v_no is not null and x.ref_no = v_no) or (v_no is null and x.issue_id = btrim(p_ref));
    if found and app.can_see_issue(i.issue_id) then
      v_kind := 'issue'; v_id := i.issue_id; v_ref := i.ref; v_title := i.title; v_status := i.status;
      select coalesce(jsonb_agg(e order by e ->> 'at' desc), '[]') into v_events from (
        select jsonb_build_object('at', ev.created_at, 'event', 'issue.' || ev.kind, 'actor', m.display_name,
                                  'note', ev.note,
                                  'details', jsonb_strip_nulls(jsonb_build_object('from', ev.from_level, 'to', ev.to_level))) e
          from public.issue_events ev left join public.members m on m.member_id = ev.actor_member_id
         where ev.issue_id = i.issue_id
         order by ev.created_at desc limit 200) x;
    end if;

  elsif v_prefix = 'CMP' or v_key like 'CMP\_%' then
    select * into c from public.campaigns x
     where (v_no is not null and x.ref_no = v_no) or (v_no is null and x.campaign_id = btrim(p_ref));
    if found and app.has_capability('campaigns.read.all') then
      v_kind := 'campaign'; v_id := c.campaign_id; v_ref := c.ref; v_title := c.title; v_status := c.status;
      select coalesce(jsonb_agg(e order by e ->> 'at' desc), '[]') into v_events from (
        select jsonb_build_object('at', a.created_at, 'event', a.event_type, 'actor', m.display_name,
                                  'note', a.reason, 'details', '{}'::jsonb) e
          from public.audit_log a left join public.members m on m.member_id = a.actor_member_id
         where a.module = 'campaigns' and a.target_id = c.campaign_id
         order by a.created_at desc limit 200) x;
    end if;

  elsif v_prefix in ('LVE', 'LV') then
    select * into l from public.leaves x
     where (v_no is not null and x.ref_no = v_no) or (v_no is null and x.leave_id = btrim(p_ref));
    if found and (l.member_id = v_me or app.can_see_leaves()) then
      v_kind := 'leave'; v_id := l.leave_id; v_ref := l.ref; v_status := l.status; v_mine := l.member_id = v_me;
      select initcap(l.kind) || ' leave: ' || m.display_name || ', ' || to_char(l.starts_on, 'DD Mon') || ' to ' || to_char(l.ends_on, 'DD Mon YYYY')
        into v_title from public.members m where m.member_id = l.member_id;
      select coalesce(jsonb_agg(e order by e ->> 'at' desc), '[]') into v_events from (
        select jsonb_build_object('at', ev.created_at, 'event', 'leave.' || ev.kind, 'actor', m.display_name,
                                  'note', ev.note, 'details', '{}'::jsonb) e
          from public.leave_events ev left join public.members m on m.member_id = ev.actor_member_id
         where ev.leave_id = l.leave_id
         order by ev.created_at desc limit 200) x;
    end if;
  end if;

  if v_kind is null then
    raise exception using errcode = 'P0001', message = 'RECORD_NOT_FOUND';
  end if;
  return jsonb_build_object('ref', v_ref, 'kind', v_kind, 'id', v_id, 'title', v_title, 'status', v_status, 'mine', v_mine, 'events', v_events);
end $$;


-- ------------------------------------------------------------------ grants --
-- The two visibility helpers stay callable by members because the read policies use them.
do $$
declare f text;
begin
  foreach f in array array[
    'api.request_leave(text, date, date, text)', 'api.decide_leave(text, text, text)', 'api.withdraw_leave(text)', 'api.leaves()',
    'api.complaint_people()', 'api.file_complaint(text, text, text, text)', 'api.start_complaint_review(text)',
    'api.add_complaint_note(text, text)', 'api.close_complaint(text, text)', 'api.complaints()', 'api.record_history(text)',
    'app.can_see_leaves()', 'app.can_handle_complaint(text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'app.member_has_role(text, text)', 'app.complaint_handlers(text)',
    'app.hr_members()', 'app.locked_complaint(text)']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
