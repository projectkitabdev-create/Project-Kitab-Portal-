-- =============================================================================
-- Tasks in parts (owner, 28 Dec 2026): one task split into 2 to 10 parts, each part given to a
-- different person. Spec: docs/TASK-PARTS.md.
--  - Every part is an ordinary assignment (own stages, hand-in, review, hours, extra time), linked
--    by split_ref, so everything that already works on a task works on a part.
--  - The whole task completes by itself, and only when every part has been approved.
--  - A single part cannot be cancelled, because the task could then never be complete or would be
--    complete with work missing: it is given to someone else, or the whole task is cancelled.
--  - split_tasks is never read directly; api.split_task() and api.department_split_tasks() answer.
-- =============================================================================

create table public.split_tasks (
  split_ref    text primary key default app.new_id('SP-', 12),
  title        text not null check (length(title) between 4 and 80),
  description  text not null check (length(description) between 8 and 1200),
  due_date     date,
  part_count   int  not null check (part_count between 2 and 10),
  created_by_member_id text not null references public.members(member_id),
  created_at   timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  constraint split_one_ending check (completed_at is null or cancelled_at is null)
);
alter table public.split_tasks enable row level security;
revoke all on public.split_tasks from anon, authenticated;

alter table public.work_assignments
  add column split_ref     text references public.split_tasks(split_ref),
  add column part_position int check (part_position between 1 and 10),
  add column part_title    text check (length(part_title) between 3 and 70),
  add constraint work_part_complete check ((split_ref is null) = (part_position is null) and (split_ref is null) = (part_title is null));
create unique index work_assignments_split_part   on public.work_assignments (split_ref, part_position) where split_ref is not null;
create unique index work_assignments_split_member on public.work_assignments (split_ref, member_id)     where split_ref is not null;

-- ------------------------------------------------------------------ assign --
-- p_parts: [{ "assignee", "title", "description"?, "dueDate"?, "hours"? }, ...] in order.
create or replace function api.assign_split_task(
  p_department_id text, p_title text, p_description text, p_parts jsonb, p_due_date date default null,
  p_priority text default 'normal', p_details jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_title text; v_desc text; v_ref text; v_n int; v_i int := 0; v_part jsonb;
        v_name text; v_due date; v_id text; v_ids text[] := '{}';
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.can_assign_in(p_department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(coalesce(jsonb_typeof(p_parts), '') = 'array', 'SPLIT_PARTS_INVALID');
  v_n := jsonb_array_length(p_parts);
  perform app.require(v_n between 2 and 10
                      and not exists (select 1 from jsonb_array_elements(p_parts) x
                                       where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'assignee', '') = ''), 'SPLIT_PARTS_INVALID');
  perform app.require((select count(distinct x ->> 'assignee') from jsonb_array_elements(p_parts) x) = v_n, 'SPLIT_PERSON_TAKEN');
  v_title := app.clean_text(p_title, 4, 80, 'SPLIT_TITLE_INVALID');
  v_desc := app.clean_text(p_description, 8, 1200, 'WORK_DESCRIPTION_INVALID');
  insert into public.split_tasks (title, description, due_date, part_count, created_by_member_id)
  values (v_title, v_desc, p_due_date, v_n, v_actor) returning split_ref into v_ref;

  -- Each part goes through the single-task rules; any failure rolls the whole task back.
  for v_part in select x from jsonb_array_elements(p_parts) with ordinality as t(x, n) order by n loop
    v_i := v_i + 1;
    v_name := app.clean_text(v_part ->> 'title', 3, 70, 'SPLIT_PART_TITLE_INVALID');
    v_due := coalesce(nullif(v_part ->> 'dueDate', '')::date, p_due_date);
    perform app.require(p_due_date is null or v_due <= p_due_date, 'SPLIT_PART_DUE_LATE');
    v_id := api.assign_department_task(p_department_id, v_part ->> 'assignee', v_title || ': ' || v_name,
              coalesce(nullif(btrim(coalesce(v_part ->> 'description', '')), ''), v_desc), v_due, p_priority, p_details) ->> 'assignmentId';
    update public.work_assignments set split_ref = v_ref, part_position = v_i, part_title = v_name where assignment_id = v_id;
    if nullif(v_part ->> 'hours', '') is not null then
      perform api.set_task_hours(v_id, (v_part ->> 'hours')::numeric);
    end if;
    update public.notifications set body = 'You have part ' || v_i || ' of ' || v_n || ' of “' || v_title || '”: ' || v_name || '.'
     where related_record_id = v_id and event_type = 'work.assignment_received';
    v_ids := v_ids || v_id;
  end loop;
  perform app.audit('work', 'work.split_assigned', null, v_ref, p_department_id, null,
                    jsonb_build_object('assignmentIds', to_jsonb(v_ids), 'parts', v_n));
  return jsonb_build_object('ok', true, 'splitRef', v_ref, 'assignmentIds', to_jsonb(v_ids));
end $$;

-- ---------------------------------------------------------------- complete --
-- Runs on every approval of a part. The row lock makes two reviewers approving the last two parts
-- at the same moment take turns, so exactly one of them completes the task.
create or replace function app.complete_split_task()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare v public.split_tasks; v_member text;
begin
  select * into v from public.split_tasks where split_ref = new.split_ref for update;
  if v.completed_at is not null or v.cancelled_at is not null
     or (select count(*) from public.work_assignments where split_ref = v.split_ref and status = 'approved') < v.part_count then
    return new;
  end if;
  update public.split_tasks set completed_at = now() where split_ref = v.split_ref;
  perform app.audit('work', 'work.split_completed', null, v.split_ref, new.department_id, null, jsonb_build_object('parts', v.part_count));
  for v_member in select member_id from public.work_assignments where split_ref = v.split_ref
                  union select v.created_by_member_id loop
    perform app.notify(v_member, 'work', 'work.split_completed', 'Task complete: ' || v.title,
                       'All ' || v.part_count || ' parts have been approved.', 'work',
                       coalesce((select assignment_id from public.work_assignments where split_ref = v.split_ref and member_id = v_member), new.assignment_id));
  end loop;
  return new;
end $$;
create trigger work_assignment_split after update of status on public.work_assignments
  for each row when (new.status = 'approved' and old.status is distinct from 'approved' and new.split_ref is not null)
  execute function app.complete_split_task();
revoke execute on function app.complete_split_task() from public, anon, authenticated;

-- ------------------------------------------------------------ cancel, move --
-- As in migration 4102, plus: a part is only cancelled together with its whole task.
create or replace function api.cancel_work_assignment(p_assignment_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_a public.work_assignments; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  v_reason := app.clean_text(p_reason, 10, 1000, 'WORK_CANCEL_REASON_REQUIRED');
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(app.has_department_capability('work.assign.department', v_a.department_id)
                      or app.has_capability('work.assign.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(v_a.status not in ('approved', 'cancelled'), 'WORK_STATUS_NOT_CANCELLABLE');
  perform app.require(v_a.split_ref is null
                      or exists (select 1 from public.split_tasks where split_ref = v_a.split_ref and cancelled_at is not null), 'SPLIT_PART_CANCEL');
  update public.work_submissions set review_status = 'superseded' where assignment_id = p_assignment_id and review_status = 'pending_review';
  update public.work_assignments set status = 'cancelled', cancelled_at = now(), cancelled_by_member_id = v_actor,
         cancel_reason = v_reason, updated_at = now() where assignment_id = p_assignment_id;
  perform app.audit('work', 'work.cancelled', v_a.member_id, p_assignment_id, v_a.department_id, v_reason);
  perform app.notify(v_a.member_id, 'work', 'work.cancelled', 'An assignment was cancelled', v_reason, 'work', p_assignment_id);
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end $$;

-- As in 20261230000100, plus: the new person takes over the part. The old copy leaves the task first.
create or replace function api.reassign_task(p_assignment_id text, p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.work_assignments; v_new jsonb;
begin
  perform app.require_member();
  select * into v from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(app.can_assign_in(v.department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(p_member_id is distinct from v.member_id, 'WORK_REASSIGN_SAME_MEMBER');
  perform app.require(v.status not in ('approved', 'cancelled'), 'WORK_STATUS_NOT_CANCELLABLE');
  if v.split_ref is not null then
    perform app.require(not exists (select 1 from public.work_assignments where split_ref = v.split_ref and member_id = p_member_id), 'SPLIT_PERSON_TAKEN');
    update public.work_assignments set split_ref = null, part_position = null, part_title = null where assignment_id = p_assignment_id;
  end if;
  perform api.cancel_work_assignment(p_assignment_id, p_reason);
  update public.task_extensions set status = 'declined', decided_at = now() where assignment_id = p_assignment_id and status = 'pending';
  v_new := api.assign_department_task(v.department_id, p_member_id, v.title, v.description, v.due_date, v.priority, v.details);
  update public.work_assignments set hours = v.hours, split_ref = v.split_ref, part_position = v.part_position, part_title = v.part_title
   where assignment_id = v_new ->> 'assignmentId';
  if v.split_ref is not null then
    perform app.audit('work', 'work.split_part_moved', p_member_id, v.split_ref, v.department_id, null,
                      jsonb_build_object('part', v.part_position, 'from', p_assignment_id, 'to', v_new ->> 'assignmentId'));
  end if;
  return jsonb_build_object('ok', true, 'assignmentId', v_new ->> 'assignmentId');
end $$;

-- The whole task: approved parts keep their approval and hours, the open ones are cancelled.
create or replace function api.cancel_split_task(p_split_ref text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.split_tasks; v_dept text; v_id text; v_n int := 0;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  -- Parts first, then the task: the same order as an approval, so the two can never deadlock.
  perform 1 from public.work_assignments where split_ref = p_split_ref order by assignment_id for update;
  select * into v from public.split_tasks where split_ref = p_split_ref for update;
  perform app.require(found, 'WORK_ASSIGNMENT_NOT_FOUND');
  select department_id into v_dept from public.work_assignments where split_ref = p_split_ref limit 1;
  perform app.require(app.can_assign_in(v_dept), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(v.completed_at is null and v.cancelled_at is null, 'WORK_STATUS_NOT_CANCELLABLE');
  update public.split_tasks set cancelled_at = now() where split_ref = p_split_ref;
  for v_id in select assignment_id from public.work_assignments
               where split_ref = p_split_ref and status not in ('approved', 'cancelled') order by part_position loop
    perform api.cancel_work_assignment(v_id, p_reason);
    v_n := v_n + 1;
  end loop;
  perform app.audit('work', 'work.split_cancelled', null, p_split_ref, v_dept, btrim(p_reason), jsonb_build_object('partsCancelled', v_n));
  return jsonb_build_object('ok', true, 'partsCancelled', v_n);
end $$;

-- -------------------------------------------------------------------- read --
create or replace function app.split_json(p_split_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('splitRef', s.split_ref, 'title', s.title, 'description', s.description, 'due', s.due_date,
           'state', case when s.cancelled_at is not null then 'cancelled' when s.completed_at is not null then 'complete' else 'open' end,
           'parts', (select jsonb_agg(jsonb_build_object('assignmentId', w.assignment_id, 'part', w.part_position, 'title', w.part_title,
                              'memberId', w.member_id, 'who', m.display_name, 'status', w.status, 'due', w.due_date) order by w.part_position)
                       from public.work_assignments w join public.members m on m.member_id = w.member_id where w.split_ref = s.split_ref))
    from public.split_tasks s where s.split_ref = p_split_ref
$$;
revoke execute on function app.split_json(text) from public, anon, authenticated;

-- The people doing the parts, and those who can read the department's work, see the whole task:
-- names and progress only, never another person's notes or files.
create or replace function api.split_task(p_assignment_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_a public.work_assignments;
begin
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id;
  perform app.require(found and (v_a.member_id = v_actor
                                 or app.has_department_capability('work.read.department', v_a.department_id)
                                 or app.has_capability('work.read.all')), 'WORK_ASSIGNMENT_NOT_FOUND');
  return app.split_json(v_a.split_ref);
end $$;

-- For the Board: open tasks in parts, and those finished in the last 30 days.
create or replace function api.department_split_tasks(p_department_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.has_department_capability('work.read.department', p_department_id) or app.has_capability('work.read.all'),
                      'DEPARTMENT_ACTION_NOT_AUTHORISED');
  return coalesce((
    select jsonb_agg(app.split_json(s.split_ref) order by s.completed_at is not null, s.due_date nulls last, s.created_at desc)
      from public.split_tasks s
     where s.cancelled_at is null and (s.completed_at is null or s.completed_at > now() - interval '30 days')
       and exists (select 1 from public.work_assignments w where w.split_ref = s.split_ref and w.department_id = p_department_id)), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'api.assign_split_task(text, text, text, jsonb, date, text, jsonb)', 'api.cancel_split_task(text, text)',
    'api.split_task(text)', 'api.department_split_tasks(text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
