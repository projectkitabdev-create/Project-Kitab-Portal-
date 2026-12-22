-- =============================================================================
-- Submissions board (owner, 22 Dec 2026): what has and hasn't been handed in, what was sent, and a
-- reminder. Tasks, monthly reports, induction and internship reports. Spec: docs/SUBMISSIONS.md.
--   sees:    organisation leads, the HR Lead, Department HR and department heads (their departments)
--   reminds: the HR Lead, Department HR and department heads (their departments)
--   internship report text: organisation leads and HR only
-- =============================================================================

create table public.submission_reminders (
  kind        text not null check (kind in ('task', 'report', 'induction', 'internship')),
  ref         text not null,
  reminded_at timestamptz not null default now(),
  reminded_by_member_id text not null references public.members (member_id),
  primary key (kind, ref)
);
alter table public.submission_reminders enable row level security;
revoke all on public.submission_reminders from anon, authenticated;

create or replace function app.sub_hr(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_hr(app.current_member_id()) or app.has_department_capability('hr.department.members', p_department)
$$;
create or replace function app.sub_reminds(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.sub_hr(p_department) or app.member_in_group(app.current_member_id(), 'department_head', p_department)
$$;
create or replace function app.sub_sees(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_org_lead() or app.sub_reminds(p_department)
$$;
-- A person is in scope through any of their departments.
create or replace function app.sub_sees_member(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_org_lead() or exists (select 1 from public.member_departments md where md.member_id = p_member and app.sub_sees(md.department_id))
$$;
create or replace function app.sub_reminds_member(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_hr(app.current_member_id())
      or exists (select 1 from public.member_departments md where md.member_id = p_member and app.sub_reminds(md.department_id))
$$;
-- The month whose report is being collected: this one once its review week opens, else last month.
create or replace function app.sub_report_period()
returns date language sql stable security definer set search_path = '' as $$
  select case when app.kpi_review_open(app.kpi_current_period()) then app.kpi_current_period()
              else (app.kpi_current_period() - interval '1 month')::date end
$$;
create or replace function app.sub_reminded(p_kind text, p_ref text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select reminded_at from public.submission_reminders where kind = p_kind and ref = p_ref
$$;

create or replace function api.submissions_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_period date := app.sub_report_period(); v_lead boolean := app.is_org_lead();
begin
  perform app.require(v_lead or exists (select 1 from public.departments d where app.sub_sees(d.department_id)), 'SUBMISSIONS_NOT_ALLOWED');
  return jsonb_build_object(
    'period', v_period,
    'tasks', coalesce((
      select jsonb_agg(t.j order by t.due nulls last) from (
        select w.due_date as due, jsonb_build_object(
                 'ref', w.assignment_id, 'who', m.display_name, 'departmentId', w.department_id, 'title', w.title, 'due', w.due_date,
                 'state', w.status, 'overdue', w.status in ('assigned', 'in_progress', 'changes_requested') and w.due_date < app.ist_today(),
                 'note', s.note, 'link', s.evidence_url, 'sentAt', s.submitted_at, 'remindedAt', app.sub_reminded('task', w.assignment_id),
                 'canRemind', w.status in ('assigned', 'in_progress', 'changes_requested') and w.member_id <> v_me and app.sub_reminds(w.department_id)) as j
          from public.work_assignments w
          join public.members m on m.member_id = w.member_id and m.status = 'active'
          left join lateral (select note, evidence_url, submitted_at from public.work_submissions s
                              where s.assignment_id = w.assignment_id order by revision_number desc limit 1) s on true
         where app.sub_sees(w.department_id)
           and (w.status in ('assigned', 'in_progress', 'changes_requested', 'submitted')
                or w.status = 'approved' and w.updated_at > now() - interval '30 days')
         order by w.due_date nulls last limit 500) t), '[]'),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ref', d.department_id, 'who', d.name, 'departmentId', d.department_id, 'state', case when r.report_id is null then 'missing' else 'sent' end,
               'issues', r.issues_line, 'focus', r.focus, 'sentAt', r.sent_at, 'remindedAt', app.sub_reminded('report', d.department_id || ' ' || v_period),
               'canRemind', r.report_id is null and app.sub_reminds(d.department_id)) order by d.name)
        from public.departments d
        left join public.monthly_reports r on r.department_id = d.department_id and r.period = v_period
       where d.status = 'active' and app.sub_sees(d.department_id)
         and (r.report_id is not null or exists (select 1 from public.role_assignments ra
                join public.role_groups g on g.role_code = ra.role_code and g.group_code = 'department_head'
               where ra.department_id = d.department_id and ra.revoked_at is null))), '[]'),
    'induction', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ref', m.member_id, 'who', m.display_name, 'departmentId', m.primary_department_id,
               'state', case when o.review_status = 'changes_requested' then 'changes_requested'
                             when o.status = 'member_completed_pending_review' then 'submitted'
                             else coalesce(o.status, 'not_started') end,
               'done', coalesce((select jsonb_agg(i.title order by c.completed_at) from public.onboarding_item_completions c
                                   join public.onboarding_template_items i on i.template_id = c.template_id and i.item_id = c.item_id
                                  where c.member_id = m.member_id), '[]'),
               'remindedAt', app.sub_reminded('induction', m.member_id),
               'canRemind', m.member_id <> v_me and app.sub_reminds_member(m.member_id)
                            and (coalesce(o.status, 'not_started') in ('not_started', 'in_progress') or o.review_status = 'changes_requested'))
               order by m.display_name)
        from public.members m
        left join public.onboarding_runs o on o.member_id = m.member_id
       where m.status = 'active' and coalesce(o.status, 'not_started') <> 'completed' and app.sub_sees_member(m.member_id)), '[]'),
    'internships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ref', i.internship_id, 'who', m.display_name, 'departmentId', m.primary_department_id, 'due', i.planned_end_on,
               'state', case when r.internship_id is null then 'missing' else 'sent' end,
               'supervisor', s.display_name, 'sentAt', r.sent_at,
               'wentWell', case when v_lead or app.sub_hr(m.primary_department_id) then r.went_well end,
               'workOn', case when v_lead or app.sub_hr(m.primary_department_id) then r.work_on end,
               'remindedAt', app.sub_reminded('internship', i.internship_id),
               'canRemind', r.internship_id is null and i.planned_end_on <= app.ist_today()
                            and i.supervisor_member_id <> v_me and app.sub_reminds_member(m.member_id))
               order by i.planned_end_on)
        from public.internships i
        join public.members m on m.member_id = i.member_id
        join public.members s on s.member_id = i.supervisor_member_id
        left join public.internship_reports r on r.internship_id = i.internship_id
       where i.status in ('open', 'reported') and app.sub_sees_member(i.member_id)), '[]'));
end $$;

create or replace function api.remind_submission(p_kind text, p_ref text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me text := app.require_member(); v_period date := app.sub_report_period(); v_key text := p_ref;
  v_to text[]; v_title text; v_body text; v_view text; v_dept text; v_w public.work_assignments; v_i public.internships;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  if p_kind = 'task' then
    select * into v_w from public.work_assignments where assignment_id = p_ref;
    perform app.require(found and app.sub_reminds(v_w.department_id), 'SUBMISSION_REMIND_NOT_ALLOWED');
    perform app.require(v_w.status in ('assigned', 'in_progress', 'changes_requested'), 'SUBMISSION_NOTHING_DUE');
    v_to := array[v_w.member_id]; v_dept := v_w.department_id; v_view := 'work';
    v_title := 'Reminder: a task is waiting'; v_body := 'Please submit "' || left(v_w.title, 80) || '".';
  elsif p_kind = 'report' then
    perform app.require(app.sub_reminds(p_ref), 'SUBMISSION_REMIND_NOT_ALLOWED');
    perform app.require(not exists (select 1 from public.monthly_reports where department_id = p_ref and period = v_period), 'SUBMISSION_NOTHING_DUE');
    select array_agg(distinct ra.member_id) into v_to from public.role_assignments ra
      join public.role_groups g on g.role_code = ra.role_code and g.group_code = 'department_head'
     where ra.department_id = p_ref and ra.revoked_at is null;
    v_dept := p_ref; v_view := 'reports'; v_key := p_ref || ' ' || v_period;
    v_title := 'Reminder: the monthly report'; v_body := 'The report for ' || to_char(v_period, 'FMMonth YYYY') || ' has not been sent.';
  elsif p_kind = 'induction' then
    perform app.require(app.sub_reminds_member(p_ref), 'SUBMISSION_REMIND_NOT_ALLOWED');
    perform app.require(exists (select 1 from public.members m left join public.onboarding_runs o on o.member_id = m.member_id
                                 where m.member_id = p_ref and m.status = 'active'
                                   and (coalesce(o.status, 'not_started') in ('not_started', 'in_progress') or o.review_status = 'changes_requested')),
                        'SUBMISSION_NOTHING_DUE');
    v_to := array[p_ref]; v_view := 'onboarding';
    v_title := 'Reminder: finish your induction'; v_body := 'Your induction checklist still has steps to do.';
  elsif p_kind = 'internship' then
    select * into v_i from public.internships where internship_id = p_ref;
    perform app.require(found and app.sub_reminds_member(v_i.member_id), 'SUBMISSION_REMIND_NOT_ALLOWED');
    perform app.require(v_i.status = 'open' and v_i.planned_end_on <= app.ist_today(), 'SUBMISSION_NOTHING_DUE');
    v_to := array[v_i.supervisor_member_id]; v_view := 'internships';
    v_title := 'Reminder: an internship report is due'; v_body := 'An intern you supervise has reached their end date.';
  else
    perform app.require(false, 'SUBMISSION_REMIND_NOT_ALLOWED');
  end if;
  v_to := array_remove(v_to, v_me);
  perform app.require(coalesce(cardinality(v_to), 0) > 0, 'SUBMISSION_NOTHING_DUE');
  perform app.require(coalesce(app.sub_reminded(p_kind, v_key) < now() - interval '24 hours', true), 'SUBMISSION_REMINDED_RECENTLY');
  insert into public.submission_reminders (kind, ref, reminded_by_member_id) values (p_kind, v_key, v_me)
  on conflict (kind, ref) do update set reminded_at = now(), reminded_by_member_id = excluded.reminded_by_member_id;
  perform app.notify(x, case p_kind when 'task' then 'work' when 'report' then 'kpi' when 'induction' then 'onboarding' else 'internships' end,
                     'submission.reminder', v_title, v_body, v_view, p_ref) from unnest(v_to) x;
  perform app.audit('submissions', 'submission.reminded', case when cardinality(v_to) = 1 then v_to[1] end, p_ref, v_dept, null,
                    jsonb_build_object('kind', p_kind));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function app.sub_hr(text), app.sub_reminds(text), app.sub_sees(text), app.sub_sees_member(text), app.sub_reminds_member(text),
  app.sub_report_period(), app.sub_reminded(text, text) from public, anon, authenticated;
revoke all on function api.submissions_board(), api.remind_submission(text, text) from public, anon;
grant execute on function api.submissions_board(), api.remind_submission(text, text) to authenticated;
