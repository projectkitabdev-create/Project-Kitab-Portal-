-- =============================================================================
-- Task tools (owner, 23 Dec 2026): move a task to someone else, ask for more time, see who is on
-- leave when assigning, and see what a member still holds before they leave. docs/TASK-TOOLS.md.
-- =============================================================================

create table public.task_extensions (
  request_id   text primary key default app.new_id('TX-', 12),
  assignment_id text not null references public.work_assignments(assignment_id) on delete cascade,
  member_id    text not null references public.members(member_id),
  new_due      date not null,
  reason       text not null check (length(reason) between 4 and 500),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  requested_at timestamptz not null default now(),
  decided_by_member_id text references public.members(member_id),
  decided_at   timestamptz
);
create unique index task_extensions_one_pending on public.task_extensions (assignment_id) where status = 'pending';
alter table public.task_extensions enable row level security;
revoke all on public.task_extensions from anon, authenticated;

create or replace function app.can_assign_in(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_department_capability('work.assign.department', p_department) or app.has_capability('work.assign.all')
$$;

-- A cancel and a fresh copy, so the first person's history stays theirs and the usual rules apply.
create or replace function api.reassign_task(p_assignment_id text, p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.work_assignments; v_new jsonb;
begin
  perform app.require_member();
  select * into v from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(app.can_assign_in(v.department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(p_member_id is distinct from v.member_id, 'WORK_REASSIGN_SAME_MEMBER');
  perform api.cancel_work_assignment(p_assignment_id, p_reason);
  update public.task_extensions set status = 'declined', decided_at = now() where assignment_id = p_assignment_id and status = 'pending';
  v_new := api.assign_department_task(v.department_id, p_member_id, v.title, v.description, v.due_date, v.priority, v.details);
  return jsonb_build_object('ok', true, 'assignmentId', v_new ->> 'assignmentId');
end $$;

create or replace function api.request_task_extension(p_assignment_id text, p_new_due date, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.work_assignments; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found and v.member_id = v_me, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(v.status in ('assigned', 'in_progress', 'changes_requested') and v.due_date is not null, 'WORK_EXTENSION_NOT_OPEN');
  perform app.require(p_new_due > v.due_date and p_new_due >= app.ist_today() and p_new_due <= app.ist_today() + 180, 'WORK_EXTENSION_DATE_INVALID');
  v_reason := app.clean_text(p_reason, 4, 500, 'WORK_EXTENSION_REASON_REQUIRED');
  perform app.require(not exists (select 1 from public.task_extensions where assignment_id = p_assignment_id and status = 'pending'),
                      'WORK_EXTENSION_PENDING');
  insert into public.task_extensions (assignment_id, member_id, new_due, reason) values (p_assignment_id, v_me, p_new_due, v_reason);
  perform app.audit('work', 'work.extension_requested', v_me, p_assignment_id, v.department_id, v_reason);
  perform app.notify(v.assigned_by_member_id, 'work', 'work.extension_requested', 'Someone asked for more time',
                     'A new due date is waiting for your decision on the department board.', 'work', p_assignment_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.decide_task_extension(p_request_id text, p_approve boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); x public.task_extensions; v public.work_assignments;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into x from public.task_extensions where request_id = p_request_id for update;
  perform app.require(found, 'WORK_ASSIGNMENT_NOT_FOUND');
  select * into v from public.work_assignments where assignment_id = x.assignment_id for update;
  perform app.require(app.can_assign_in(v.department_id) and x.member_id <> v_me, 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(x.status = 'pending' and v.status not in ('approved', 'cancelled'), 'WORK_EXTENSION_NOT_OPEN');
  update public.task_extensions set status = case when p_approve then 'approved' else 'declined' end,
         decided_by_member_id = v_me, decided_at = now() where request_id = p_request_id;
  if p_approve then
    update public.work_assignments set due_date = x.new_due, updated_at = now() where assignment_id = x.assignment_id;
  end if;
  perform app.audit('work', 'work.extension_decided', x.member_id, x.assignment_id, v.department_id, null,
                    jsonb_build_object('approved', p_approve, 'newDue', x.new_due));
  perform app.notify(x.member_id, 'work', 'work.extension_decided',
                     case when p_approve then 'You have more time' else 'The due date stays' end,
                     'Your request on "' || left(v.title, 80) || '" was ' || case when p_approve then 'approved.' else 'declined.' end,
                     'work', x.assignment_id);
  return jsonb_build_object('ok', true);
end $$;

-- Mine, and the pending ones I can decide.
create or replace function api.task_extensions()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
             'requestId', x.request_id, 'assignmentId', x.assignment_id, 'departmentId', w.department_id, 'title', w.title,
             'who', m.display_name, 'due', w.due_date, 'newDue', x.new_due, 'reason', x.reason, 'status', x.status, 'mine', x.member_id = v_me)
             order by x.requested_at desc)
        from public.task_extensions x
        join public.work_assignments w on w.assignment_id = x.assignment_id
        join public.members m on m.member_id = x.member_id
       where x.requested_at > now() - interval '90 days'
         and (x.member_id = v_me or x.status = 'pending' and app.can_assign_in(w.department_id))), '[]');
end $$;

-- Dates only, never the reason: who is away now or within two weeks, for people who assign there.
create or replace function api.department_leave(p_department_id text)
returns table (member_id text, starts_on date, ends_on date)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.can_assign_in(p_department_id) or app.can_plan_drives(p_department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  return query
    select distinct on (l.member_id) l.member_id, l.starts_on, l.ends_on
      from public.leaves l
      join public.member_departments md on md.member_id = l.member_id and md.department_id = p_department_id
     where l.status = 'approved' and l.ends_on >= app.ist_today() and l.starts_on <= app.ist_today() + 14
     order by l.member_id, l.starts_on;
end $$;

-- What a member still holds, for whoever is about to deactivate them.
create or replace function api.member_handover(p_member_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.has_capability('hr.members.manage'), 'HR_NOT_AUTHORISED');
  return jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', assignment_id, 'title', title, 'departmentId', department_id) order by due_date)
                         from public.work_assignments where member_id = p_member_id and status not in ('approved', 'cancelled')), '[]'),
    'drives', coalesce((select jsonb_agg(jsonb_build_object('id', drive_id, 'title', title, 'departmentId', department_id) order by starts_at)
                          from public.drives where poc_member_id = p_member_id and status = 'open'), '[]'),
    'places', coalesce((select jsonb_agg(jsonb_build_object('id', place_id, 'title', name,
                                 'role', case when lead_member_id = p_member_id then 'Lead' else 'POC' end) order by name)
                          from public.places where (lead_member_id = p_member_id or poc_member_id = p_member_id) and status <> 'closed'), '[]'),
    'interns', coalesce((select jsonb_agg(jsonb_build_object('id', i.internship_id, 'title', m.display_name) order by m.display_name)
                           from public.internships i join public.members m on m.member_id = i.member_id
                          where i.supervisor_member_id = p_member_id and i.status = 'open'), '[]'));
end $$;

create or replace function api.set_drive_poc(p_drive_id text, p_member_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.drives;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.drives where drive_id = p_drive_id for update;
  perform app.require(found, 'DRIVE_NOT_FOUND');
  perform app.require(app.can_plan_drives(v.department_id) or app.has_capability('hr.members.manage'), 'DRIVE_ACTION_NOT_AUTHORISED');
  perform app.require(v.status = 'open', 'DRIVE_NOT_OPEN');
  perform app.require(exists (select 1 from public.members where member_id = p_member_id and status = 'active'), 'DRIVE_POC_INVALID');
  update public.drives set poc_member_id = p_member_id where drive_id = p_drive_id;
  perform app.audit('drives', 'drive.poc_changed', p_member_id, p_drive_id, v.department_id, null,
                    jsonb_build_object('from', v.poc_member_id, 'to', p_member_id));
  if p_member_id <> v_me and p_member_id <> v.poc_member_id then
    perform app.notify(p_member_id, 'drives', 'drive.poc_assigned', 'You are the POC for a drive',
                       'You now own "' || left(v.title, 80) || '".', 'drives', p_drive_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function app.can_assign_in(text) from public, anon, authenticated;
revoke all on function api.reassign_task(text, text, text), api.request_task_extension(text, date, text), api.decide_task_extension(text, boolean),
  api.task_extensions(), api.department_leave(text), api.member_handover(text), api.set_drive_poc(text, text) from public, anon;
grant execute on function api.reassign_task(text, text, text), api.request_task_extension(text, date, text), api.decide_task_extension(text, boolean),
  api.task_extensions(), api.department_leave(text), api.member_handover(text), api.set_drive_poc(text, text) to authenticated;
