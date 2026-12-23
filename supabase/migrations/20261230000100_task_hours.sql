-- =============================================================================
-- Volunteering hours on a task (owner, 23 Dec 2026). The hours are credited only when the reviewer
-- approves the work, whichever path the approval takes. docs/TASK-HOURS.md.
-- =============================================================================
alter table public.work_assignments add column hours numeric(5,2) check (hours > 0 and hours <= 100);

create or replace function api.set_task_hours(p_assignment_id text, p_hours numeric)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.work_assignments; v_hours numeric := round(p_hours, 2);
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.work_assignments where assignment_id = p_assignment_id for update;
  perform app.require(found, 'WORK_ASSIGNMENT_NOT_FOUND');
  perform app.require(app.can_assign_in(v.department_id), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(v.member_id <> v_me, 'TASK_HOURS_SELF');
  perform app.require(v.status not in ('approved', 'cancelled'), 'TASK_HOURS_CLOSED');
  perform app.require(v_hours is null or v_hours = 0 or v_hours between 0.25 and 100, 'TASK_HOURS_INVALID');
  update public.work_assignments set hours = nullif(v_hours, 0), updated_at = now() where assignment_id = p_assignment_id;
  perform app.audit('work', 'work.hours_set', v.member_id, p_assignment_id, v.department_id, null, jsonb_build_object('hours', v_hours));
  return jsonb_build_object('ok', true);
end $$;

create or replace function app.credit_task_hours()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.current_member_id(); v_done timestamptz; v_id text;
begin
  -- Never your own approval, and nothing for a member removed from the programme: the approval itself still stands.
  if v_actor is null or v_actor = new.member_id or app.volunteering_programme_removed(new.member_id)
     or exists (select 1 from public.volunteering_entries where member_id = new.member_id and unique_reference = new.assignment_id and activity_id = 'task') then
    return new;
  end if;
  select coalesce(max(submitted_at), now()) into v_done from public.work_submissions where assignment_id = new.assignment_id;
  insert into public.volunteering_enrolments (member_id) values (new.member_id) on conflict do nothing;
  insert into public.volunteering_entries (member_id, department_id, rule_group, activity_id, activity_label, rule_version, activity_date,
         activity_completed_at, calculated_hours, max_awarded_hours, approved_hours, output_description, output_verified, unique_reference,
         status, review_route, late_band, review_due_at, reviewer_member_id, reviewed_at, review_decision)
  values (new.member_id, new.department_id, coalesce(app.department_rule_group(new.department_id), 'task'), 'task', left(new.title, 160), 'task',
          (v_done at time zone 'Asia/Kolkata')::date, v_done, new.hours, new.hours, new.hours,
          left('Task signed off: ' || new.title, 1200), true, new.assignment_id,
          'approved', 'department_manager', 'on_time', now(), v_actor, now(), 'approve')
  returning entry_id into v_id;
  perform app.apply_volunteering_milestones(new.member_id, 'live');
  perform app.audit('volunteering', 'volunteer.entry_approved', new.member_id, v_id, new.department_id, null,
                    jsonb_build_object('awardedHours', new.hours, 'assignmentId', new.assignment_id));
  perform app.notify(new.member_id, 'volunteering', 'volunteer.entry_approved', 'Volunteering hours verified',
                     new.hours || ' hours were added to your approved volunteering total.', 'volunteering', v_id);
  return new;
end $$;

create trigger work_assignment_hours after update of status on public.work_assignments
  for each row when (new.status = 'approved' and old.status is distinct from 'approved' and new.hours is not null)
  execute function app.credit_task_hours();

-- A moved task keeps its hours.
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
  update public.work_assignments set hours = v.hours where assignment_id = v_new ->> 'assignmentId';
  return jsonb_build_object('ok', true, 'assignmentId', v_new ->> 'assignmentId');
end $$;

revoke all on function app.credit_task_hours() from public, anon, authenticated;
revoke all on function api.set_task_hours(text, numeric) from public, anon;
grant execute on function api.set_task_hours(text, numeric) to authenticated;
