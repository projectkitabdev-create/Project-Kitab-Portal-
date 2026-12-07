-- =============================================================================
-- Migration 4200: Shared tasks ("shared task, own progress", owner decision 7 Dec 2026).
--
-- One task can go to several members of a department. Each member gets their own assignment
-- row (own status, stage, submissions and review), and the rows are linked by shared_ref.
-- Every existing work function keeps working unchanged on each row.
--
-- Members cannot read other members' rows or names through RLS, so an assignee sees who else
-- has the task through api.shared_task_peers(), which returns only names and progress.
-- =============================================================================

alter table public.work_assignments add column shared_ref text;
alter table public.work_assignments
  add constraint work_shared_ref_format check (shared_ref is null or shared_ref ~ '^WS-[A-F0-9]{12}$');
create unique index work_assignments_shared_member on public.work_assignments (shared_ref, member_id)
  where shared_ref is not null;

-- -----------------------------------------------------------------------------
-- api: a department leader assigns one task to 2 to 10 members
-- -----------------------------------------------------------------------------
create or replace function api.assign_shared_task(
  p_department_id text, p_assignees text[], p_title text, p_description text, p_due_date date,
  p_priority text default 'normal', p_details jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_ref text := app.new_id('WS-', 12); v_member text; v_id text; v_ids text[] := '{}';
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(app.has_department_capability('work.assign.department', p_department_id)
                      or app.has_capability('work.assign.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(coalesce(cardinality(p_assignees), 0) between 2 and 10
                      and array_position(p_assignees, null) is null
                      and (select count(distinct x) from unnest(p_assignees) x) = cardinality(p_assignees),
                      'WORK_SHARED_ASSIGNEES_INVALID');
  -- Each member goes through the single-assignee rules (department, active, can receive work,
  -- not the assigner); any failure rolls the whole task back.
  foreach v_member in array p_assignees loop
    v_id := api.assign_department_task(p_department_id, v_member, p_title, p_description, p_due_date, p_priority, p_details) ->> 'assignmentId';
    update public.work_assignments set shared_ref = v_ref where assignment_id = v_id;
    v_ids := v_ids || v_id;
  end loop;
  perform app.audit('work', 'work.shared_assigned', null, v_ref, p_department_id, null,
                    jsonb_build_object('assignmentIds', to_jsonb(v_ids), 'members', to_jsonb(p_assignees)));
  return jsonb_build_object('ok', true, 'sharedRef', v_ref, 'assignmentIds', to_jsonb(v_ids));
end $$;

-- -----------------------------------------------------------------------------
-- api: who else has this task, and how far they are (assignee or department reader only)
-- -----------------------------------------------------------------------------
create or replace function api.shared_task_peers(p_assignment_id text)
returns table (member_id text, display_name text, status text, stage_id text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_a public.work_assignments;
begin
  select * into v_a from public.work_assignments where assignment_id = p_assignment_id;
  perform app.require(found and (v_a.member_id = v_actor
                                 or app.has_department_capability('work.read.department', v_a.department_id)
                                 or app.has_capability('work.read.all')), 'WORK_ASSIGNMENT_NOT_FOUND');
  if v_a.shared_ref is null then return; end if;
  return query
    select w.member_id, m.display_name, w.status, w.stage_id
      from public.work_assignments w
      join public.members m on m.member_id = w.member_id
     where w.shared_ref = v_a.shared_ref and w.assignment_id <> p_assignment_id
     order by m.display_name;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'api.assign_shared_task(text, text[], text, text, date, text, jsonb)',
    'api.shared_task_peers(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
