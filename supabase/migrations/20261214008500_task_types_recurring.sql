-- =============================================================================
-- Migration 8500: task types and recurring tasks (owner decisions, 14 Dec 2026).
--
-- Task type: an assigner gives either one task, or a to-do list. A to-do list is bulk
-- assignment: every item becomes its own task (own hand-in and review), grouped by list_ref
-- and shown under the list's name. With several members, each member gets every item.
--
-- Task frequency: either type can repeat daily, weekly, fortnightly or monthly, with an
-- optional end date. A task_series row holds the pattern. The first copy is issued at once;
-- each later copy is issued the day after the previous copy's due date (on the schedule,
-- whether or not the last copy was done), by app.issue_due_task_series(), which a free daily GitHub Actions
-- job runs (.github/workflows/recurring-tasks.yml). Monthly copies keep the first due date's
-- day of the month (clamped to the month's last day).
--
-- Every copy is issued through api.assign_department_task as the series' creator, so the
-- usual rules apply each time: if the creator can no longer assign to that department, or a
-- member has left it, the series stops and the creator is told why.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------
create table public.task_series (
  series_id text primary key default app.new_id('TR-', 12),
  department_id text not null references public.departments (department_id),
  task_type text not null check (task_type in ('task', 'todo')),
  title text not null check (char_length(title) between 4 and 160),
  description text not null check (char_length(description) between 8 and 1200),
  items text[] not null default '{}',
  assignees text[] not null check (cardinality(assignees) between 1 and 10),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  details jsonb not null default '{}'::jsonb,
  frequency text not null check (frequency in ('daily', 'weekly', 'fortnightly', 'monthly')),
  first_due date not null,
  ends_on date,
  issued_count integer not null default 0 check (issued_count >= 0),
  next_due date not null,
  status text not null default 'active' check (status in ('active', 'ended', 'stopped')),
  stop_reason text,
  created_by_member_id text not null references public.members (member_id),
  created_at timestamptz not null default now(),
  stopped_at timestamptz,
  stopped_by_member_id text references public.members (member_id),
  updated_at timestamptz not null default now(),
  constraint task_series_items check ((task_type = 'todo') = (cardinality(items) between 2 and 25)
                                      and (task_type = 'todo' or cardinality(items) = 0)),
  constraint task_series_end check (ends_on is null or ends_on >= first_due),
  constraint task_series_stop check ((status = 'active') = (stopped_at is null))
);
create index task_series_due on public.task_series (next_due) where status = 'active';
create index task_series_department on public.task_series (department_id);

alter table public.work_assignments
  add column task_type text not null default 'task',
  add column list_ref text,
  add column list_title text,
  add column list_position smallint,
  add column series_id text references public.task_series (series_id);
alter table public.work_assignments
  add constraint work_task_type check (task_type in ('task', 'todo_item')),
  add constraint work_list_ref_format check (list_ref is null or list_ref ~ '^TL-[A-F0-9]{12}$'),
  add constraint work_list_complete check (
    (task_type = 'todo_item') = (list_ref is not null and list_title is not null and list_position is not null));
create index work_assignments_list on public.work_assignments (list_ref) where list_ref is not null;
create index work_assignments_series on public.work_assignments (series_id) where series_id is not null;

-- Who sees a series: its members, its creator, and whoever reads the department's work.
alter table public.task_series enable row level security;
create policy task_series_scope on public.task_series for select to authenticated using (
  app.current_member_id() = any (assignees)
  or created_by_member_id = app.current_member_id()
  or app.has_department_capability('work.read.department', department_id)
  or app.has_capability('work.read.all'));
grant select on public.task_series to authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
-- The due date of copy p_n (0 = the first) of a series.
create or replace function app.series_due(p_first date, p_frequency text, p_n integer)
returns date language sql immutable set search_path = '' as $$
  select case p_frequency
    when 'daily' then p_first + p_n
    when 'weekly' then p_first + 7 * p_n
    when 'fortnightly' then p_first + 14 * p_n
    else (p_first + make_interval(months => p_n))::date
  end
$$;

-- Checks a to-do list's items and returns them trimmed.
create or replace function app.clean_todo_items(p_items text[])
returns text[] language plpgsql immutable set search_path = '' as $$
declare v_out text[] := '{}'; v text;
begin
  perform app.require(coalesce(cardinality(p_items), 0) between 2 and 25 and array_position(p_items, null) is null,
                      'TODO_ITEMS_INVALID');
  foreach v in array p_items loop
    v_out := v_out || app.clean_text(v, 4, 160, 'TODO_ITEM_INVALID');
  end loop;
  return v_out;
end $$;

-- Issues one task or one to-do list to the members, as the current caller, through the usual
-- assignment rules. A to-do list sends each member one notification, not one per item.
create or replace function app.issue_work(
  p_department_id text, p_assignees text[], p_task_type text, p_title text, p_description text,
  p_items text[], p_due_date date, p_priority text, p_details jsonb, p_series_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_ids text[] := '{}'; v_id text; v_member text; v_list text; v_items text[]; v_title text; v_desc text;
        v_i integer; v_res jsonb; v_shared text;
begin
  perform app.require(coalesce(cardinality(p_assignees), 0) between 1 and 10
                      and array_position(p_assignees, null) is null
                      and (select count(distinct x) from unnest(p_assignees) x) = cardinality(p_assignees),
                      'WORK_ASSIGNEES_INVALID');
  if p_task_type = 'task' then
    if cardinality(p_assignees) = 1 then
      v_res := api.assign_department_task(p_department_id, p_assignees[1], p_title, p_description, p_due_date, p_priority, p_details);
      v_ids := array[v_res ->> 'assignmentId'];
    else
      v_res := api.assign_shared_task(p_department_id, p_assignees, p_title, p_description, p_due_date, p_priority, p_details);
      v_shared := v_res ->> 'sharedRef';
      select array_agg(x) into v_ids from jsonb_array_elements_text(v_res -> 'assignmentIds') x;
    end if;
  elsif p_task_type = 'todo' then
    v_items := app.clean_todo_items(p_items);
    perform app.require(cardinality(v_items) * cardinality(p_assignees) <= 100, 'TODO_TOO_LARGE');
    v_title := app.clean_text(p_title, 4, 160, 'TODO_TITLE_INVALID');
    v_desc := coalesce(nullif(btrim(coalesce(p_description, '')), ''), 'An item on the to-do list "' || v_title || '".');
    v_list := app.new_id('TL-', 12);
    foreach v_member in array p_assignees loop
      for v_i in 1 .. cardinality(v_items) loop
        v_id := api.assign_department_task(p_department_id, v_member, v_items[v_i], v_desc, p_due_date, p_priority, p_details) ->> 'assignmentId';
        update public.work_assignments
           set task_type = 'todo_item', list_ref = v_list, list_title = v_title, list_position = v_i
         where assignment_id = v_id;
        v_ids := v_ids || v_id;
      end loop;
    end loop;
    -- One notification per member for the whole list.
    delete from public.notifications
     where related_record_id = any (v_ids) and event_type = 'work.assignment_received';
    foreach v_member in array p_assignees loop
      perform app.notify(v_member, 'work', 'work.assignment_received', 'New to-do list',
                         'A to-do list with ' || cardinality(v_items) || ' items was added to your workspace: '
                         || left(v_title, 100) || '.', 'work',
                         (select assignment_id from public.work_assignments
                           where list_ref = v_list and member_id = v_member and list_position = 1));
    end loop;
    perform app.audit('work', 'work.todo_assigned', null, v_list, p_department_id, null,
                      jsonb_build_object('items', cardinality(v_items), 'members', to_jsonb(p_assignees)));
  else
    perform app.require(false, 'TASK_TYPE_INVALID');
  end if;
  if p_series_id is not null then
    update public.work_assignments set series_id = p_series_id where assignment_id = any (v_ids);
  end if;
  return jsonb_build_object('ok', true, 'assignmentIds', to_jsonb(v_ids), 'listRef', v_list, 'sharedRef', v_shared);
end $$;

-- -----------------------------------------------------------------------------
-- api: assign a to-do list (each item its own task)
-- -----------------------------------------------------------------------------
create or replace function api.assign_todo_list(
  p_department_id text, p_assignees text[], p_title text, p_items text[], p_due_date date,
  p_priority text default 'normal', p_description text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_department_capability('work.assign.department', p_department_id)
                      or app.has_capability('work.assign.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  return app.issue_work(p_department_id, p_assignees, 'todo', p_title, p_description, p_items, p_due_date,
                        coalesce(p_priority, 'normal'), '{}'::jsonb, null);
end $$;

-- -----------------------------------------------------------------------------
-- api: start a repeating task or to-do list; the first copy is issued now
-- -----------------------------------------------------------------------------
create or replace function api.create_task_series(
  p_department_id text, p_assignees text[], p_task_type text, p_title text, p_description text,
  p_items text[], p_frequency text, p_first_due date, p_ends_on date default null,
  p_priority text default 'normal', p_details jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; v_items text[] := '{}'; v_title text; v_desc text; v_res jsonb;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_department_capability('work.assign.department', p_department_id)
                      or app.has_capability('work.assign.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(p_task_type in ('task', 'todo'), 'TASK_TYPE_INVALID');
  perform app.require(p_frequency in ('daily', 'weekly', 'fortnightly', 'monthly'), 'TASK_FREQUENCY_INVALID');
  perform app.require(p_first_due is not null and p_first_due >= app.ist_today(), 'TASK_SERIES_START_INVALID');
  perform app.require(p_ends_on is null or p_ends_on >= p_first_due, 'TASK_SERIES_END_INVALID');
  if p_task_type = 'todo' then
    v_items := app.clean_todo_items(p_items);
    v_title := app.clean_text(p_title, 4, 160, 'TODO_TITLE_INVALID');
    v_desc := coalesce(nullif(btrim(coalesce(p_description, '')), ''), 'An item on the to-do list "' || v_title || '".');
  else
    v_title := app.clean_text(p_title, 4, 160, 'WORK_TITLE_INVALID');
    v_desc := app.clean_text(p_description, 8, 1200, 'WORK_DESCRIPTION_INVALID');
  end if;
  insert into public.task_series (department_id, task_type, title, description, items, assignees, priority, details,
                                  frequency, first_due, ends_on, issued_count, next_due, created_by_member_id)
  values (p_department_id, p_task_type, v_title, v_desc, v_items, coalesce(p_assignees, '{}'), coalesce(p_priority, 'normal'),
          coalesce(p_details, '{}'::jsonb), p_frequency, p_first_due, p_ends_on, 1,
          app.series_due(p_first_due, p_frequency, 1), v_actor)
  returning series_id into v_id;
  v_res := app.issue_work(p_department_id, p_assignees, p_task_type, v_title, v_desc, v_items, p_first_due,
                          coalesce(p_priority, 'normal'), coalesce(p_details, '{}'::jsonb), v_id);
  if p_ends_on is not null and app.series_due(p_first_due, p_frequency, 1) > p_ends_on then
    update public.task_series set status = 'ended', stopped_at = now(), updated_at = now() where series_id = v_id;
  end if;
  perform app.audit('work', 'work.series_created', null, v_id, p_department_id, null,
                    jsonb_build_object('frequency', p_frequency, 'taskType', p_task_type, 'members', to_jsonb(p_assignees)));
  return v_res || jsonb_build_object('seriesId', v_id);
end $$;

-- -----------------------------------------------------------------------------
-- api: stop a series (copies already issued stay)
-- -----------------------------------------------------------------------------
create or replace function api.stop_task_series(p_series_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_s public.task_series; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_s from public.task_series where series_id = p_series_id for update;
  perform app.require(found and (v_s.created_by_member_id = v_actor
                                 or app.has_department_capability('work.assign.department', v_s.department_id)
                                 or app.has_capability('work.assign.all')), 'TASK_SERIES_NOT_FOUND');
  perform app.require(v_s.status = 'active', 'TASK_SERIES_NOT_ACTIVE');
  v_reason := app.clean_text(p_reason, 4, 300, 'TASK_SERIES_REASON_REQUIRED');
  update public.task_series
     set status = 'stopped', stop_reason = v_reason, stopped_at = now(), stopped_by_member_id = v_actor, updated_at = now()
   where series_id = p_series_id;
  perform app.audit('work', 'work.series_stopped', null, p_series_id, v_s.department_id, v_reason, '{}');
  return jsonb_build_object('ok', true, 'status', 'stopped');
end $$;

-- -----------------------------------------------------------------------------
-- The daily job: issue every copy whose turn has come
-- -----------------------------------------------------------------------------
-- A copy is due for issue the day after the previous copy's due date. If the job missed days, copies
-- whose due date has already passed are skipped, not issued late. Each copy is issued as the
-- series' creator; if that fails, the series stops and the creator is told why.
create or replace function app.issue_due_task_series()
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare v_s public.task_series; v_today date := app.ist_today(); v_n integer; v_due date; v_issued integer := 0;
        v_sub text; v_err text;
begin
  for v_s in select * from public.task_series
              where status = 'active'
                and app.series_due(first_due, frequency, greatest(issued_count - 1, 0)) < v_today
              order by next_due, series_id
              for update skip locked loop
    -- Skip copies whose due date has already passed.
    v_n := v_s.issued_count;
    v_due := app.series_due(v_s.first_due, v_s.frequency, v_n);
    while v_due < v_today loop
      v_n := v_n + 1;
      v_due := app.series_due(v_s.first_due, v_s.frequency, v_n);
    end loop;
    if v_s.ends_on is not null and v_due > v_s.ends_on then
      update public.task_series set status = 'ended', stopped_at = now(), issued_count = v_n, next_due = v_due, updated_at = now()
       where series_id = v_s.series_id;
      continue;
    end if;
    -- Only issue once the previous copy's due date has passed.
    if v_n > 0 and app.series_due(v_s.first_due, v_s.frequency, v_n - 1) >= v_today then
      update public.task_series set issued_count = v_n, next_due = v_due, updated_at = now() where series_id = v_s.series_id;
      continue;
    end if;
    select auth_user_id::text into v_sub from public.members where member_id = v_s.created_by_member_id;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', coalesce(v_sub, ''), 'role', 'authenticated')::text, true);
    begin
      perform app.issue_work(v_s.department_id, v_s.assignees, v_s.task_type, v_s.title, v_s.description, v_s.items,
                             v_due, v_s.priority, v_s.details, v_s.series_id);
      update public.task_series
         set issued_count = v_n + 1, next_due = app.series_due(first_due, frequency, v_n + 1), updated_at = now()
       where series_id = v_s.series_id;
      update public.task_series set status = 'ended', stopped_at = now()
       where series_id = v_s.series_id and ends_on is not null and next_due > ends_on;
      v_issued := v_issued + 1;
    exception when others then
      v_err := sqlerrm;
      update public.task_series
         set status = 'stopped', stopped_at = now(), updated_at = now(),
             stop_reason = left('Could not issue the next copy: ' || v_err, 300)
       where series_id = v_s.series_id;
      perform app.audit('work', 'work.series_failed', v_s.created_by_member_id, v_s.series_id, v_s.department_id, left(v_err, 300), '{}');
      perform app.notify(v_s.created_by_member_id, 'work', 'work.series_stopped', 'A repeating task stopped',
                         '"' || left(v_s.title, 80) || '" could not be issued again (' || left(v_err, 80)
                         || '). Set it up again once that is fixed.', 'management', v_s.series_id, 'high');
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return v_issued;
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function app.issue_work(text, text[], text, text, text, text[], date, text, jsonb, text) from public, anon, authenticated;
revoke all on function app.issue_due_task_series() from public, anon, authenticated;
revoke all on function app.clean_todo_items(text[]) from public, anon;
do $$
declare f text;
begin
  foreach f in array array[
    'api.assign_todo_list(text, text[], text, text[], date, text, text)',
    'api.create_task_series(text, text[], text, text, text, text[], text, date, date, text, jsonb)',
    'api.stop_task_series(text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
