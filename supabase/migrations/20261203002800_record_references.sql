-- =============================================================================
-- Migration 2800: record references and history (rework Phase 3, records and audit).
--
--  - Every task, request, issue and campaign gets a short reference people can say
--    and search for: TSK-0142, REQ-0031, ISS-0007, CMP-0004 (decision R4).
--    A sequence per type gives the number; the reference text is a stored
--    generated column, so it can never drift from the number.
--  - Existing rows are numbered in the order they were created.
--  - api.record_history(ref) returns one item's history, newest first, read from
--    audit_log and the per-module event tables. It shows an item only to people
--    who can already read that item through RLS; anyone else gets RECORD_NOT_FOUND,
--    so the call cannot be used to learn that an item exists.
--  - Leaves (LVE-) wait for decision R6.
-- =============================================================================

create sequence app.ref_task_seq;
create sequence app.ref_request_seq;
create sequence app.ref_issue_seq;
create sequence app.ref_campaign_seq;

-- ------------------------------------------------------------------ tasks --
alter table public.work_assignments add column ref_no int;
update public.work_assignments w set ref_no = x.n
  from (select assignment_id, row_number() over (order by assigned_at, assignment_id) n from public.work_assignments) x
 where x.assignment_id = w.assignment_id;
do $$ begin perform setval('app.ref_task_seq', coalesce((select max(ref_no) from public.work_assignments), 0) + 1, false); end $$;
alter table public.work_assignments
  alter column ref_no set default nextval('app.ref_task_seq'),
  alter column ref_no set not null,
  add constraint work_assignments_ref_no_uq unique (ref_no);
alter table public.work_assignments
  add column ref text generated always as ('TSK-' || lpad(ref_no::text, greatest(4, length(ref_no::text)), '0')) stored;

-- --------------------------------------------------------------- requests --
alter table public.department_requests add column ref_no int;
update public.department_requests r set ref_no = x.n
  from (select request_id, row_number() over (order by sent_at, request_id) n from public.department_requests) x
 where x.request_id = r.request_id;
do $$ begin perform setval('app.ref_request_seq', coalesce((select max(ref_no) from public.department_requests), 0) + 1, false); end $$;
alter table public.department_requests
  alter column ref_no set default nextval('app.ref_request_seq'),
  alter column ref_no set not null,
  add constraint department_requests_ref_no_uq unique (ref_no);
alter table public.department_requests
  add column ref text generated always as ('REQ-' || lpad(ref_no::text, greatest(4, length(ref_no::text)), '0')) stored;

-- ----------------------------------------------------------------- issues --
alter table public.issues add column ref_no int;
update public.issues i set ref_no = x.n
  from (select issue_id, row_number() over (order by raised_at, issue_id) n from public.issues) x
 where x.issue_id = i.issue_id;
do $$ begin perform setval('app.ref_issue_seq', coalesce((select max(ref_no) from public.issues), 0) + 1, false); end $$;
alter table public.issues
  alter column ref_no set default nextval('app.ref_issue_seq'),
  alter column ref_no set not null,
  add constraint issues_ref_no_uq unique (ref_no);
alter table public.issues
  add column ref text generated always as ('ISS-' || lpad(ref_no::text, greatest(4, length(ref_no::text)), '0')) stored;

-- -------------------------------------------------------------- campaigns --
alter table public.campaigns add column ref_no int;
update public.campaigns c set ref_no = x.n
  from (select campaign_id, row_number() over (order by created_at, campaign_id) n from public.campaigns) x
 where x.campaign_id = c.campaign_id;
do $$ begin perform setval('app.ref_campaign_seq', coalesce((select max(ref_no) from public.campaigns), 0) + 1, false); end $$;
alter table public.campaigns
  alter column ref_no set default nextval('app.ref_campaign_seq'),
  alter column ref_no set not null,
  add constraint campaigns_ref_no_uq unique (ref_no);
alter table public.campaigns
  add column ref text generated always as ('CMP-' || lpad(ref_no::text, greatest(4, length(ref_no::text)), '0')) stored;

-- ---------------------------------------------------------------- history --
-- p_ref is a reference (TSK-0142, any case) or the item's own id.
-- Returns {ref, kind, id, title, status, mine (the task is yours), events: [{at, event, actor, note, details}]}.
create or replace function api.record_history(p_ref text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member();
  v_key text := upper(btrim(coalesce(p_ref, '')));
  v_prefix text := split_part(v_key, '-', 1);
  v_no int;
  v_kind text; v_id text; v_ref text; v_title text; v_status text; v_events jsonb; v_mine boolean := false;
  w public.work_assignments; r public.department_requests; i public.issues; c public.campaigns;
begin
  if v_key ~ '^(TSK|REQ|ISS|CMP)-[0-9]{1,9}$' then v_no := split_part(v_key, '-', 2)::int; end if;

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
  end if;

  if v_kind is null then
    raise exception using errcode = 'P0001', message = 'RECORD_NOT_FOUND';
  end if;
  return jsonb_build_object('ref', v_ref, 'kind', v_kind, 'id', v_id, 'title', v_title, 'status', v_status, 'mine', v_mine, 'events', v_events);
end $$;

revoke all on function api.record_history(text) from public, anon;
grant execute on function api.record_history(text) to authenticated;
