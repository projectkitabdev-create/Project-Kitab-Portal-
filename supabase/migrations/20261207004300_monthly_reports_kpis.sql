-- =============================================================================
-- Migration 4300: Feature F, monthly reports and KPIs (spec: docs/departments/monthly-reports.md,
-- signed off by the owner on 7 Dec 2026).
--
-- What this adds:
--   * kpi_definitions: standing KPIs per role. HR proposes them, the Executive Council (board)
--     approves them (decision 1).
--   * kpi_items: each holder's KPI set for one month. Standing KPIs are copied in when the holder
--     opens the month; reviewers add one-month KPIs. A set is locked after the 5th.
--   * monthly_reports: one department report per department per month, sent by a department
--     head, with its numbers frozen at the moment it is sent.
--   * app.kpi_metric(): the numbers the portal fills in from work, volunteering, issues,
--     requests, drives and members. No new data entry.
--   * Met or Missed: the portal suggests it, the reviewer confirms or overrides with a reason
--     (decision 3); every miss gets a fix, an owner and a date, and becomes a task (decision 4).
--
-- Reviewers (decision 2; the CEO stand-in is still open, so the board stands in):
--   * HR Members (hr_admin, an organisation-wide role): the department heads of their own
--     department (the HR Manager), plus the board.
--   * Integrated Operations members: the Integrated Operations Director, plus the board.
--   * Department and acting managers: the department or division director of their department,
--     plus the board.
--   * Directors and everyone above: the board. A board member's KPIs: another board member.
--   * Nobody ever marks their own KPI.
--
-- Not in this first version (see PARITY.md): the HR department snapshot (2nd) and the compiled
-- HR report (3rd), reminder notifications the day before each deadline, charts across months,
-- PDF export and KPIs for ordinary members.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Role groups for the KPI rules (one place for every role list, migration 4100)
-- -----------------------------------------------------------------------------
insert into public.role_groups (group_code, role_code)
select g, r from (values
  -- Who holds a KPI set and sees the Reports page (every appointed role; not ordinary members).
  ('kpi_holder', array['department_director', 'division_director', 'department_manager', 'acting_manager', 'hr_admin',
                       'integrated_operations', 'integrated_operations_director', 'campaigns_leadership',
                       'executive_council', 'managing_trustee']),
  -- Organisation-wide holders reviewed by the department heads of their own department (an HR
  -- Member by the HR Manager).
  ('kpi_reviewed_by_head', array['hr_admin']),
  -- Holders reviewed by the Integrated Operations Director, and who that is.
  ('kpi_reviewed_by_io_director', array['integrated_operations']),
  ('kpi_io_director', array['integrated_operations_director']),
  -- Holders reviewed by the department or division director of their department.
  ('kpi_reviewed_by_director', array['department_manager', 'acting_manager']),
  -- Who reviews managers' KPIs and reports in their department.
  ('kpi_director', array['department_director', 'division_director']),
  -- Who reads every department report (HR and the Executive Council).
  ('kpi_report_reader', array['hr_admin', 'executive_council', 'managing_trustee'])
) as v(g, rs), unnest(rs) as r;

-- Notifications from this feature open the Reports page.
alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports'));

-- -----------------------------------------------------------------------------
-- Metric codes and the shape of a KPI
-- -----------------------------------------------------------------------------
create or replace function app.kpi_metric_codes()
returns text[] language sql immutable set search_path = '' as $$
  select array['tasks_assigned', 'tasks_approved', 'tasks_overdue', 'tasks_with_deadline_pct', 'reviews_48h_pct',
               'hours_approved', 'hours_reviewed_on_time_pct', 'issues_raised', 'issues_first_response_24h_pct',
               'issues_settled_48h_pct', 'unauthorised_escalations', 'issues_open', 'requests_answered_1wd_pct',
               'drives_held', 'members_active', 'joiners']
$$;

-- Counted: a metric, a comparator and a threshold. Tracked: a metric only, never scored.
-- Checked: no metric; the holder ticks it.
create or replace function app.kpi_shape_ok(p_kind text, p_metric text, p_comparator text, p_threshold numeric)
returns boolean language sql immutable set search_path = '' as $$
  select case p_kind
    when 'counted' then p_metric = any (app.kpi_metric_codes()) and p_comparator in ('>=', '<=') and p_threshold is not null
    when 'tracked' then p_metric = any (app.kpi_metric_codes()) and p_comparator is null and p_threshold is null
    when 'checked' then p_metric is null and p_comparator is null and p_threshold is null
    else false end
$$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.kpi_definitions (
  kpi_id        text primary key default app.new_id('KPD-', 12),
  holder_role   text not null references public.role_definitions(role_code),
  department_id text references public.departments(department_id),  -- null: every department
  title         text not null check (length(title) between 4 and 160),
  target        text not null check (length(target) between 4 and 300),
  kind          text not null check (kind in ('counted', 'checked', 'tracked')),
  metric_code   text,
  comparator    text,
  threshold     numeric,
  status        text not null default 'proposed' check (status in ('proposed', 'active', 'rejected', 'retired')),
  proposed_by_member_id text not null references public.members(member_id),
  proposed_at   timestamptz not null default now(),
  decided_by_member_id  text references public.members(member_id),
  decided_at    timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 500),
  retired_at    timestamptz,
  constraint kpi_definitions_shape check (app.kpi_shape_ok(kind, metric_code, comparator, threshold)),
  constraint kpi_definitions_not_self_approved check (decided_by_member_id is null or decided_by_member_id <> proposed_by_member_id),
  constraint kpi_definitions_decision_complete check ((status = 'proposed') = (decided_at is null))
);
create index kpi_definitions_role_idx on public.kpi_definitions (holder_role, status);

create table public.kpi_items (
  item_id       text primary key default app.new_id('KPI-', 16),
  period        date not null check (extract(day from period) = 1),
  member_id     text not null references public.members(member_id),
  role_code     text not null references public.role_definitions(role_code),
  department_id text references public.departments(department_id),
  kpi_id        text references public.kpi_definitions(kpi_id),  -- null: a one-month KPI
  title         text not null check (length(title) between 4 and 160),
  target        text not null check (length(target) between 4 and 300),
  kind          text not null check (kind in ('counted', 'checked', 'tracked')),
  metric_code   text,
  comparator    text,
  threshold     numeric,
  added_by_member_id text references public.members(member_id),
  holder_done_at timestamptz,
  holder_link   text check (holder_link is null or holder_link ~* '^https://[^\s]+$'),
  holder_note   text check (holder_note is null or length(holder_note) <= 300),
  measured_value numeric,
  suggested     text check (suggested in ('met', 'missed')),
  mark          text check (mark in ('met', 'missed')),
  mark_reason   text check (mark_reason is null or length(mark_reason) between 4 and 300),
  marked_by_member_id text references public.members(member_id),
  marked_at     timestamptz,
  fix_text      text check (fix_text is null or length(fix_text) between 4 and 300),
  fix_owner_member_id text references public.members(member_id),
  fix_due       date,
  fix_assignment_id text references public.work_assignments(assignment_id),
  created_at    timestamptz not null default now(),
  constraint kpi_items_shape check (app.kpi_shape_ok(kind, metric_code, comparator, threshold)),
  constraint kpi_items_one_month_added_by check (kpi_id is not null or added_by_member_id is not null),
  constraint kpi_items_not_self_marked check (marked_by_member_id is null or marked_by_member_id <> member_id),
  constraint kpi_items_mark_complete check ((mark is null) = (marked_at is null) and (mark is null) = (mark_reason is null)),
  constraint kpi_items_tracked_unscored check (kind <> 'tracked' or mark is null),
  constraint kpi_items_miss_has_fix check (mark is distinct from 'missed'
                                           or (fix_text is not null and fix_owner_member_id is not null and fix_due is not null))
);
create unique index kpi_items_standing_uq on public.kpi_items (period, member_id, role_code, coalesce(department_id, ''), kpi_id)
  where kpi_id is not null;
create index kpi_items_member_idx on public.kpi_items (member_id, period);
create index kpi_items_period_idx on public.kpi_items (period, department_id);

create table public.monthly_reports (
  report_id     text primary key default app.new_id('MR-', 16),
  department_id text not null references public.departments(department_id),
  period        date not null check (extract(day from period) = 1),
  author_member_id text not null references public.members(member_id),
  author_role   text not null references public.role_definitions(role_code),
  numbers       jsonb not null,   -- frozen when sent
  kpis          jsonb not null,   -- the author's KPI lines, frozen when sent
  issues_line   text not null check (length(issues_line) between 4 and 300),
  focus         text not null check (length(focus) between 4 and 600),
  due_on        date not null,
  sent_at       timestamptz not null default now(),
  reviewed_by_member_id text references public.members(member_id),
  reviewed_at   timestamptz,
  review_note   text check (review_note is null or length(review_note) between 4 and 500),
  constraint monthly_reports_one_per_month unique (department_id, period),
  constraint monthly_reports_not_self_reviewed check (reviewed_by_member_id is null or reviewed_by_member_id <> author_member_id),
  constraint monthly_reports_review_complete check ((reviewed_at is null) = (reviewed_by_member_id is null))
);

-- -----------------------------------------------------------------------------
-- Dates: India time, deadlines on calendar days moved off weekends (decision 5)
-- -----------------------------------------------------------------------------
create or replace function app.kpi_current_period()
returns date language sql stable set search_path = '' as $$
  select date_trunc('month', app.ist_today())::date
$$;

-- The given day of the month, moved to Monday when it falls on a Saturday or Sunday.
create or replace function app.kpi_deadline(p_period date, p_day int)
returns date language sql immutable set search_path = '' as $$
  select d + case extract(isodow from d)::int when 6 then 2 when 7 then 1 else 0 end
    from (select p_period + (p_day - 1) as d) x
$$;

-- A set takes no new, removed or reworded KPIs after its 5th (moved off a weekend).
create or replace function app.kpi_set_locked(p_period date)
returns boolean language sql stable set search_path = '' as $$
  select app.ist_today() > app.kpi_deadline(p_period, 5)
$$;

-- The month-end review opens in the last week of the month and stays open afterwards.
create or replace function app.kpi_review_open(p_period date)
returns boolean language sql stable set search_path = '' as $$
  select app.ist_today() >= (p_period + interval '1 month' - interval '7 days')::date
$$;

-- -----------------------------------------------------------------------------
-- Who reviews whom
-- -----------------------------------------------------------------------------
create or replace function app.member_in_group(p_member text, p_group text, p_department text default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                   join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = p_group
                  where ra.member_id = p_member and ra.revoked_at is null
                    and (p_department is null or ra.department_id = p_department))
$$;

create or replace function app.kpi_can_review(p_actor text, p_holder text, p_role text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor is not null and p_actor <> p_holder and (
    app.member_in_group(p_actor, 'board')
    -- HR roles are organisation-wide, so the holder's own department decides who their head is.
    or (exists (select 1 from public.role_groups where group_code = 'kpi_reviewed_by_head' and role_code = p_role)
        and exists (select 1 from public.members h where h.member_id = p_holder
                       and coalesce(p_department, h.primary_department_id) is not null
                       and app.member_in_group(p_actor, 'department_head', coalesce(p_department, h.primary_department_id))))
    or (exists (select 1 from public.role_groups where group_code = 'kpi_reviewed_by_io_director' and role_code = p_role)
        and app.member_in_group(p_actor, 'kpi_io_director'))
    or (p_department is not null
        and exists (select 1 from public.role_groups where group_code = 'kpi_reviewed_by_director' and role_code = p_role)
        and app.member_in_group(p_actor, 'kpi_director', p_department)))
$$;

create or replace function app.kpi_can_read_item(p_item text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.kpi_items i where i.item_id = p_item
                   and (i.member_id = app.current_member_id()
                        or app.kpi_can_review(app.current_member_id(), i.member_id, i.role_code, i.department_id)))
$$;

-- A report is reviewed like its author's KPIs: a manager's by their director, a director's by the board.
create or replace function app.report_can_review(p_actor text, p_report text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.monthly_reports r where r.report_id = p_report
                   and app.kpi_can_review(p_actor, r.author_member_id, r.author_role, r.department_id))
$$;

create or replace function app.report_can_read(p_report text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.monthly_reports r where r.report_id = p_report
                   and (r.author_member_id = app.current_member_id()
                        or app.has_role_group('department_head', r.department_id)
                        or app.has_role_group('kpi_report_reader')
                        or app.report_can_review(app.current_member_id(), r.report_id)))
$$;

-- -----------------------------------------------------------------------------
-- The numbers (decision: filled in, never typed). p_department null: the whole organisation.
-- Percentages are null when there is nothing to measure.
-- -----------------------------------------------------------------------------
create or replace function app.kpi_metric(p_code text, p_department text, p_period date)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (p_period::timestamp at time zone 'Asia/Kolkata');
  v_to   timestamptz := ((p_period + interval '1 month')::timestamp at time zone 'Asia/Kolkata');
  v_end  date := (p_period + interval '1 month')::date;
  v numeric;
begin
  case p_code
  when 'tasks_assigned' then
    select count(*) into v from public.work_assignments w
     where w.assigned_at >= v_from and w.assigned_at < v_to and w.status <> 'cancelled' and not w.is_demo
       and (p_department is null or w.department_id = p_department);
  when 'tasks_approved' then
    select count(distinct s.assignment_id) into v from public.work_submissions s
     where s.review_status = 'approved' and s.reviewed_at >= v_from and s.reviewed_at < v_to
       and (p_department is null or s.department_id = p_department);
  when 'tasks_overdue' then
    select count(*) into v from public.work_assignments w
     where w.due_date >= p_period and w.due_date < least(v_end, app.ist_today())
       and w.status not in ('approved', 'cancelled') and not w.is_demo
       and (p_department is null or w.department_id = p_department);
  when 'tasks_with_deadline_pct' then
    select round(100.0 * count(*) filter (where w.due_date is not null) / nullif(count(*), 0), 1) into v
      from public.work_assignments w
     where w.assigned_at >= v_from and w.assigned_at < v_to and w.status <> 'cancelled' and not w.is_demo
       and (p_department is null or w.department_id = p_department);
  when 'reviews_48h_pct' then
    select round(100.0 * count(*) filter (where s.reviewed_at <= s.submitted_at + interval '48 hours') / nullif(count(*), 0), 1) into v
      from public.work_submissions s
     where s.submitted_at >= v_from and s.submitted_at < v_to and s.review_status <> 'superseded'
       and (p_department is null or s.department_id = p_department);
  when 'hours_approved' then
    select coalesce(sum(e.approved_hours), 0) into v from public.volunteering_entries e
     where e.status in ('approved', 'adjusted') and e.reviewed_at >= v_from and e.reviewed_at < v_to
       and (p_department is null or e.department_id = p_department);
  when 'hours_reviewed_on_time_pct' then
    select round(100.0 * count(*) filter (where e.reviewed_at <= e.review_due_at) / nullif(count(*), 0), 1) into v
      from public.volunteering_entries e
     where e.submitted_at >= v_from and e.submitted_at < v_to
       and (p_department is null or e.department_id = p_department);
  when 'issues_raised' then
    select count(*) into v from public.issues i
     where i.raised_at >= v_from and i.raised_at < v_to and (p_department is null or i.department_id = p_department);
  when 'issues_first_response_24h_pct' then
    select round(100.0 * count(*) filter (where i.first_response_at <= i.raised_at + interval '24 hours') / nullif(count(*), 0), 1) into v
      from public.issues i
     where i.raised_at >= v_from and i.raised_at < v_to and (p_department is null or i.department_id = p_department);
  when 'issues_settled_48h_pct' then
    select round(100.0 * count(*) filter (where i.settled_at <= i.raised_at + interval '48 hours') / nullif(count(*), 0), 1) into v
      from public.issues i
     where i.raised_at >= v_from and i.raised_at < v_to and (p_department is null or i.department_id = p_department);
  when 'unauthorised_escalations' then
    select count(*) into v from public.issues i
     where i.board_tag = 'unauthorised' and i.board_tagged_at >= v_from and i.board_tagged_at < v_to
       and (p_department is null or i.department_id = p_department);
  when 'issues_open' then
    select count(*) into v from public.issues i
     where i.status = 'open' and i.raised_at < v_to and (p_department is null or i.department_id = p_department);
  when 'requests_answered_1wd_pct' then
    select round(100.0 * count(*) filter (where r.replied_at <= r.reply_due_at) / nullif(count(*), 0), 1) into v
      from public.department_requests r
     where r.sent_at >= v_from and r.sent_at < v_to and r.status <> 'withdrawn'
       and (p_department is null or r.to_department_id = p_department);
  when 'drives_held' then
    select count(*) into v from public.drives d
     where d.status = 'completed' and d.starts_at >= v_from and d.starts_at < v_to
       and (p_department is null or d.department_id = p_department);
  when 'members_active' then
    select count(distinct m.member_id) into v from public.members m
     where m.status = 'active'
       and (p_department is null or exists (select 1 from public.member_departments md
                                             where md.member_id = m.member_id and md.department_id = p_department));
  when 'joiners' then
    if p_department is null then
      select count(*) into v from public.members m where m.created_at >= v_from and m.created_at < v_to and m.status <> 'invited';
    else
      select count(*) into v from public.member_departments md
       where md.department_id = p_department and md.assigned_at >= v_from and md.assigned_at < v_to;
    end if;
  else
    raise exception using errcode = 'P0001', message = 'KPI_METRIC_UNKNOWN';
  end case;
  return v;
end $$;

-- Every number for one department and month, as the frozen block of a report.
create or replace function app.kpi_department_numbers(p_department text, p_period date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(c, app.kpi_metric(c, p_department, p_period)) from unnest(app.kpi_metric_codes()) c
$$;

-- The portal's suggestion for a scored KPI: counted from its number, checked from the tick.
create or replace function app.kpi_suggest(p_kind text, p_value numeric, p_comparator text, p_threshold numeric, p_done timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_kind = 'checked' then case when p_done is not null then 'met' else 'missed' end
    when p_kind = 'counted' and p_value is not null then
      case when (p_comparator = '>=' and p_value >= p_threshold) or (p_comparator = '<=' and p_value <= p_threshold)
           then 'met' else 'missed' end
    else null end
$$;

-- -----------------------------------------------------------------------------
-- RLS: holders read their own items, reviewers the items they review; reports as above.
-- Definitions are not secret (titles and targets), so any member reads them.
-- -----------------------------------------------------------------------------
alter table public.kpi_definitions enable row level security;
alter table public.kpi_items enable row level security;
alter table public.monthly_reports enable row level security;
create policy kpi_definitions_read on public.kpi_definitions for select to authenticated using (app.current_member_id() is not null);
create policy kpi_items_read on public.kpi_items for select to authenticated using (app.kpi_can_read_item(item_id));
create policy monthly_reports_read on public.monthly_reports for select to authenticated using (app.report_can_read(report_id));
revoke all on public.kpi_definitions, public.kpi_items, public.monthly_reports from anon, authenticated;
grant select on public.kpi_definitions, public.kpi_items, public.monthly_reports to authenticated;

-- -----------------------------------------------------------------------------
-- api: standing KPIs (HR proposes, the board approves; decision 1)
-- -----------------------------------------------------------------------------
create or replace function api.propose_kpi(
  p_holder_role text, p_department_id text, p_title text, p_target text, p_kind text,
  p_metric_code text default null, p_comparator text default null, p_threshold numeric default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; r record;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role('hr_admin'), 'KPI_PROPOSE_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.role_groups where group_code = 'kpi_holder' and role_code = p_holder_role),
                      'KPI_HOLDER_ROLE_INVALID');
  perform app.require(p_department_id is null
                      or exists (select 1 from public.departments where department_id = p_department_id and status = 'active'),
                      'DEPARTMENT_NOT_AVAILABLE');
  perform app.require(app.kpi_shape_ok(p_kind, p_metric_code, p_comparator, p_threshold), 'KPI_DEFINITION_INVALID');
  insert into public.kpi_definitions (holder_role, department_id, title, target, kind, metric_code, comparator, threshold,
                                      proposed_by_member_id)
  values (p_holder_role, p_department_id, app.clean_text(p_title, 4, 160, 'KPI_TITLE_INVALID'),
          app.clean_text(p_target, 4, 300, 'KPI_TARGET_INVALID'), p_kind, p_metric_code, p_comparator, p_threshold, v_actor)
  returning kpi_id into v_id;
  perform app.audit('kpi', 'kpi.proposed', null, v_id, p_department_id, null,
                    jsonb_build_object('holderRole', p_holder_role, 'kind', p_kind, 'metric', p_metric_code));
  for r in select distinct ra.member_id from public.role_assignments ra
             join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'board'
            where ra.revoked_at is null and ra.member_id <> v_actor loop
    perform app.notify(r.member_id, 'kpi', 'kpi.proposed', 'A KPI needs approval',
                       'HR proposed a standing KPI. Approve or reject it on the Reports page.', 'reports', v_id);
  end loop;
  return jsonb_build_object('ok', true, 'kpiId', v_id);
end $$;

create or replace function api.decide_kpi(p_kpi_id text, p_approve boolean, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.kpi_definitions; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role_group('board'), 'KPI_APPROVE_NOT_AUTHORISED');
  select * into v_d from public.kpi_definitions where kpi_id = p_kpi_id for update;
  perform app.require(found, 'KPI_NOT_FOUND');
  perform app.require(v_d.status = 'proposed', 'KPI_NOT_PROPOSED');
  perform app.require(v_d.proposed_by_member_id <> v_actor, 'KPI_SELF_APPROVAL');
  perform app.require(p_approve is not null, 'KPI_DECISION_REQUIRED');
  if p_approve then
    v_note := case when nullif(btrim(coalesce(p_note, '')), '') is null then null
                   else app.clean_text(p_note, 1, 500, 'KPI_NOTE_INVALID') end;
  else
    v_note := app.clean_text(p_note, 4, 500, 'KPI_REJECT_REASON_REQUIRED');
  end if;
  update public.kpi_definitions
     set status = case when p_approve then 'active' else 'rejected' end,
         decided_by_member_id = v_actor, decided_at = now(), decision_note = v_note
   where kpi_id = p_kpi_id;
  perform app.audit('kpi', case when p_approve then 'kpi.approved' else 'kpi.rejected' end, v_d.proposed_by_member_id,
                    p_kpi_id, v_d.department_id, v_note, '{}');
  perform app.notify(v_d.proposed_by_member_id, 'kpi', 'kpi.decided',
                     case when p_approve then 'KPI approved' else 'KPI rejected' end,
                     '"' || left(v_d.title, 100) || '" was ' || case when p_approve then 'approved' else 'rejected' end || '.',
                     'reports', p_kpi_id);
  return jsonb_build_object('ok', true, 'status', case when p_approve then 'active' else 'rejected' end);
end $$;

create or replace function api.retire_kpi(p_kpi_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_d public.kpi_definitions; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role_group('board'), 'KPI_APPROVE_NOT_AUTHORISED');
  select * into v_d from public.kpi_definitions where kpi_id = p_kpi_id for update;
  perform app.require(found, 'KPI_NOT_FOUND');
  perform app.require(v_d.status = 'active', 'KPI_NOT_ACTIVE');
  v_reason := app.clean_text(p_reason, 4, 500, 'KPI_RETIRE_REASON_REQUIRED');
  update public.kpi_definitions set status = 'retired', retired_at = now() where kpi_id = p_kpi_id;
  perform app.audit('kpi', 'kpi.retired', null, p_kpi_id, v_d.department_id, v_reason, '{}');
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: the holder opens a month (the 1st step of the chain; no scheduler needed).
-- Copies in every active standing KPI for each role the member holds. Safe to call again:
-- KPIs approved later are added until the set locks.
-- -----------------------------------------------------------------------------
create or replace function api.open_my_kpis(p_period date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_count int := 0;
begin
  perform app.require(p_period is not null and extract(day from p_period) = 1
                      and p_period in (app.kpi_current_period(), (app.kpi_current_period() + interval '1 month')::date),
                      'KPI_PERIOD_INVALID');
  if app.kpi_set_locked(p_period) then
    return jsonb_build_object('ok', true, 'opened', 0, 'locked', true);
  end if;
  insert into public.kpi_items (period, member_id, role_code, department_id, kpi_id, title, target, kind, metric_code, comparator, threshold)
  select p_period, v_actor, ra.role_code, ra.department_id, d.kpi_id, d.title, d.target, d.kind, d.metric_code, d.comparator, d.threshold
    from public.role_assignments ra
    join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'kpi_holder'
    join public.kpi_definitions d on d.holder_role = ra.role_code and d.status = 'active'
                                 and (d.department_id is null or d.department_id = ra.department_id)
   where ra.member_id = v_actor and ra.revoked_at is null
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'opened', v_count, 'locked', false);
end $$;

-- -----------------------------------------------------------------------------
-- api: a reviewer adds or removes a one-month KPI for someone they review
-- -----------------------------------------------------------------------------
create or replace function api.add_month_kpi(
  p_member_id text, p_role_code text, p_department_id text, p_period date, p_title text, p_target text, p_kind text,
  p_metric_code text default null, p_comparator text default null, p_threshold numeric default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; v_title text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(p_period is not null and extract(day from p_period) = 1
                      and p_period in (app.kpi_current_period(), (app.kpi_current_period() + interval '1 month')::date),
                      'KPI_PERIOD_INVALID');
  perform app.require(exists (select 1 from public.role_assignments ra
                                join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'kpi_holder'
                               where ra.member_id = p_member_id and ra.role_code = p_role_code and ra.revoked_at is null
                                 and coalesce(ra.department_id, '') = coalesce(p_department_id, '')),
                      'KPI_HOLDER_ROLE_MISSING');
  perform app.require(p_member_id <> v_actor, 'KPI_SELF_MARK');
  perform app.require(app.kpi_can_review(v_actor, p_member_id, p_role_code, p_department_id), 'KPI_REVIEW_NOT_AUTHORISED');
  perform app.require(not app.kpi_set_locked(p_period), 'KPI_SET_LOCKED');
  perform app.require(app.kpi_shape_ok(p_kind, p_metric_code, p_comparator, p_threshold), 'KPI_DEFINITION_INVALID');
  v_title := app.clean_text(p_title, 4, 160, 'KPI_TITLE_INVALID');
  insert into public.kpi_items (period, member_id, role_code, department_id, title, target, kind, metric_code, comparator, threshold,
                                added_by_member_id)
  values (p_period, p_member_id, p_role_code, p_department_id, v_title, app.clean_text(p_target, 4, 300, 'KPI_TARGET_INVALID'),
          p_kind, p_metric_code, p_comparator, p_threshold, v_actor)
  returning item_id into v_id;
  perform app.audit('kpi', 'kpi.month_added', p_member_id, v_id, p_department_id, null,
                    jsonb_build_object('period', p_period, 'kind', p_kind));
  perform app.notify(p_member_id, 'kpi', 'kpi.month_added', 'A KPI was added for you',
                     '"' || left(v_title, 100) || '" was added to your KPIs for ' || to_char(p_period, 'FMMonth YYYY') || '.',
                     'reports', v_id);
  return jsonb_build_object('ok', true, 'itemId', v_id);
end $$;

create or replace function api.remove_month_kpi(p_item_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_i public.kpi_items; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_i from public.kpi_items where item_id = p_item_id for update;
  perform app.require(found and app.kpi_can_review(v_actor, v_i.member_id, v_i.role_code, v_i.department_id), 'KPI_ITEM_NOT_FOUND');
  perform app.require(v_i.kpi_id is null, 'KPI_STANDING_NOT_REMOVABLE');
  perform app.require(not app.kpi_set_locked(v_i.period), 'KPI_SET_LOCKED');
  v_reason := app.clean_text(p_reason, 4, 300, 'KPI_REASON_REQUIRED');
  delete from public.kpi_items where item_id = p_item_id;
  perform app.audit('kpi', 'kpi.month_removed', v_i.member_id, p_item_id, v_i.department_id, v_reason,
                    jsonb_build_object('period', v_i.period, 'title', v_i.title));
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: the holder ticks a checked KPI and keeps one line on any KPI
-- -----------------------------------------------------------------------------
create or replace function api.update_my_kpi(p_item_id text, p_done boolean, p_link text default null, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_i public.kpi_items; v_link text; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_i from public.kpi_items where item_id = p_item_id for update;
  perform app.require(found and v_i.member_id = v_actor, 'KPI_ITEM_NOT_FOUND');
  perform app.require(v_i.mark is null, 'KPI_ALREADY_MARKED');
  perform app.require(not coalesce(p_done, false) or v_i.kind = 'checked', 'KPI_NOT_CHECKED_KIND');
  v_link := nullif(btrim(coalesce(p_link, '')), '');
  perform app.require(v_link is null or v_link ~* '^https://[^\s]+$', 'KPI_LINK_INVALID');
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  perform app.require(v_note is null or length(v_note) <= 300, 'KPI_NOTE_INVALID');
  update public.kpi_items
     set holder_done_at = case when coalesce(p_done, false) then coalesce(holder_done_at, now()) else null end,
         holder_link = v_link, holder_note = v_note
   where item_id = p_item_id;
  perform app.audit('kpi', 'kpi.holder_updated', v_actor, p_item_id, v_i.department_id, null,
                    jsonb_build_object('done', coalesce(p_done, false)));
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- api: the month-end review. Met or Missed with a one-line reason; a miss needs a fix, an owner
-- and a date next month, and becomes a task in the owner's department.
-- -----------------------------------------------------------------------------
create or replace function api.mark_kpi(
  p_item_id text, p_mark text, p_reason text,
  p_fix text default null, p_fix_owner text default null, p_fix_due date default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_i public.kpi_items; v_reason text; v_value numeric; v_suggested text;
  v_fix text; v_next date; v_dept text; v_template text; v_stage text; v_task text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_i from public.kpi_items where item_id = p_item_id for update;
  perform app.require(found and (v_i.member_id = v_actor
                                 or app.kpi_can_review(v_actor, v_i.member_id, v_i.role_code, v_i.department_id)), 'KPI_ITEM_NOT_FOUND');
  perform app.require(v_i.member_id <> v_actor, 'KPI_SELF_MARK');
  perform app.require(v_i.kind <> 'tracked', 'KPI_NOT_SCORED');
  perform app.require(v_i.mark is null, 'KPI_ALREADY_MARKED');
  perform app.require(app.kpi_review_open(v_i.period), 'KPI_REVIEW_NOT_OPEN');
  perform app.require(p_mark in ('met', 'missed'), 'KPI_MARK_INVALID');
  v_reason := app.clean_text(p_reason, 4, 300, 'KPI_REASON_REQUIRED');
  if v_i.kind = 'counted' then
    v_value := app.kpi_metric(v_i.metric_code, v_i.department_id, v_i.period);
  end if;
  v_suggested := app.kpi_suggest(v_i.kind, v_value, v_i.comparator, v_i.threshold, v_i.holder_done_at);

  if p_mark = 'missed' then
    v_fix := app.clean_text(p_fix, 4, 300, 'KPI_FIX_REQUIRED');
    perform app.require(p_fix_owner is not null and p_fix_owner <> v_actor
                        and exists (select 1 from public.members where member_id = p_fix_owner and status = 'active'),
                        'KPI_FIX_OWNER_INVALID');
    v_next := (v_i.period + interval '1 month')::date;
    -- A date next month; a review done after next month has started may use the coming 30 days.
    perform app.require(p_fix_due >= greatest(v_next, app.ist_today())
                        and p_fix_due <= greatest((v_next + interval '1 month')::date - 1, app.ist_today() + 30),
                        'KPI_FIX_DATE_INVALID');
    -- The task goes to the owner's department: the KPI's department, else the owner's own.
    select coalesce(v_i.department_id, m.primary_department_id) into v_dept from public.members m where m.member_id = p_fix_owner;
    if v_dept is not null and exists (select 1 from public.departments where department_id = v_dept and status = 'active') then
      v_template := app.department_template(v_dept);
      select stage_id into v_stage from public.workflow_stages where template_id = v_template order by sort_order limit 1;
      insert into public.work_assignments (member_id, department_id, title, description, priority, due_date, assigned_by_member_id,
                                           workflow_template_id, stage_id, details)
      values (p_fix_owner, v_dept, left('KPI fix: ' || v_i.title, 160),
              'Missed KPI for ' || to_char(v_i.period, 'FMMonth YYYY') || ': ' || v_i.title || '. Fix: ' || v_fix,
              'high', p_fix_due, v_actor, v_template, v_stage, '{}'::jsonb)
      returning assignment_id into v_task;
      perform app.notify(p_fix_owner, 'work', 'work.assignment_received', 'New work assigned',
                         'A fix for a missed KPI was added to your workspace.', 'work', v_task);
    end if;
  end if;

  update public.kpi_items
     set mark = p_mark, mark_reason = v_reason, marked_by_member_id = v_actor, marked_at = now(),
         measured_value = v_value, suggested = v_suggested,
         fix_text = v_fix, fix_owner_member_id = case when p_mark = 'missed' then p_fix_owner end,
         fix_due = case when p_mark = 'missed' then p_fix_due end, fix_assignment_id = v_task
   where item_id = p_item_id;
  perform app.audit('kpi', 'kpi.marked', v_i.member_id, p_item_id, v_i.department_id, v_reason,
                    jsonb_build_object('mark', p_mark, 'suggested', v_suggested, 'value', v_value,
                                       'override', v_suggested is not null and v_suggested <> p_mark, 'fixTask', v_task));
  perform app.notify(v_i.member_id, 'kpi', 'kpi.marked', 'KPI ' || case when p_mark = 'met' then 'met' else 'missed' end,
                     '"' || left(v_i.title, 100) || '" was marked ' || p_mark || ' for ' || to_char(v_i.period, 'FMMonth YYYY') || '.',
                     'reports', p_item_id);
  return jsonb_build_object('ok', true, 'mark', p_mark, 'suggested', v_suggested, 'fixAssignmentId', v_task);
end $$;

-- -----------------------------------------------------------------------------
-- api: one view of the KPIs the signed-in member may see for a month (their own and the
-- people they review), with names and the live number. Members' names are not readable
-- through RLS, so they come only through here.
-- -----------------------------------------------------------------------------
create or replace function api.kpi_board(p_period date)
returns table (item_id text, member_id text, display_name text, role_code text, department_id text, kpi_id text,
               title text, target text, kind text, metric_code text, comparator text, threshold numeric,
               live_value numeric, suggested text, holder_done_at timestamptz, holder_link text, holder_note text,
               mark text, mark_reason text, marked_at timestamptz, fix_text text, fix_due date, fix_assignment_id text,
               is_mine boolean, can_mark boolean, locked boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select i.item_id, i.member_id, m.display_name, i.role_code, i.department_id, i.kpi_id, i.title, i.target, i.kind,
           i.metric_code, i.comparator, i.threshold, x.v,
           coalesce(i.suggested, app.kpi_suggest(i.kind, x.v, i.comparator, i.threshold, i.holder_done_at)),
           i.holder_done_at, i.holder_link, i.holder_note, i.mark, i.mark_reason, i.marked_at, i.fix_text, i.fix_due,
           i.fix_assignment_id, i.member_id = v_actor,
           i.member_id <> v_actor and i.mark is null and i.kind <> 'tracked' and app.kpi_review_open(i.period),
           app.kpi_set_locked(i.period)
      from public.kpi_items i
      join public.members m on m.member_id = i.member_id
      cross join lateral (select case when i.mark is not null then i.measured_value
                                      when i.metric_code is not null then app.kpi_metric(i.metric_code, i.department_id, i.period)
                                 end as v) x
     where i.period = p_period
       and (i.member_id = v_actor or app.kpi_can_review(v_actor, i.member_id, i.role_code, i.department_id))
     order by i.member_id <> v_actor, m.display_name, i.role_code, i.created_at;
end $$;

-- The people the signed-in member reviews (to add one-month KPIs), one row per role held.
create or replace function api.kpi_reviewees()
returns table (member_id text, display_name text, role_code text, department_id text)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select distinct ra.member_id, m.display_name, ra.role_code, ra.department_id
      from public.role_assignments ra
      join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'kpi_holder'
      join public.members m on m.member_id = ra.member_id and m.status = 'active'
     where ra.revoked_at is null and app.kpi_can_review(v_actor, ra.member_id, ra.role_code, ra.department_id)
     order by m.display_name, ra.role_code;
end $$;

-- -----------------------------------------------------------------------------
-- api: department monthly report (the 3rd) and its review (the 5th)
-- -----------------------------------------------------------------------------
-- Live numbers for a department and month, for the report form before it is sent.
create or replace function api.department_numbers(p_department_id text, p_period date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.has_role_group('department_head', p_department_id) or app.has_role_group('kpi_report_reader'),
                      'REPORT_NOT_AUTHORISED');
  perform app.require(p_period is not null and extract(day from p_period) = 1, 'KPI_PERIOD_INVALID');
  return app.kpi_department_numbers(p_department_id, p_period);
end $$;

create or replace function api.send_monthly_report(p_department_id text, p_period date, p_issues_line text, p_focus text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_role text; v_id text; v_due date; r record;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select ra.role_code into v_role from public.role_assignments ra
    join public.role_groups rg on rg.role_code = ra.role_code and rg.group_code = 'department_head'
   where ra.member_id = v_actor and ra.revoked_at is null and ra.department_id = p_department_id
   order by (ra.role_code in ('department_director', 'division_director')) desc, ra.granted_at
   limit 1;
  perform app.require(v_role is not null, 'REPORT_NOT_AUTHORISED');
  perform app.require(p_period is not null and extract(day from p_period) = 1 and p_period <= app.kpi_current_period()
                      and app.kpi_review_open(p_period), 'REPORT_PERIOD_NOT_OPEN');
  perform app.require(not exists (select 1 from public.monthly_reports where department_id = p_department_id and period = p_period),
                      'REPORT_ALREADY_SENT');
  v_due := app.kpi_deadline((p_period + interval '1 month')::date, 3);
  insert into public.monthly_reports (department_id, period, author_member_id, author_role, numbers, kpis, issues_line, focus, due_on)
  values (p_department_id, p_period, v_actor, v_role, app.kpi_department_numbers(p_department_id, p_period),
          coalesce((select jsonb_agg(jsonb_build_object(
                      'itemId', i.item_id, 'title', i.title, 'target', i.target, 'kind', i.kind,
                      'value', case when i.metric_code is not null then app.kpi_metric(i.metric_code, i.department_id, i.period) end,
                      'done', i.holder_done_at is not null, 'note', i.holder_note) order by i.created_at)
                      from public.kpi_items i
                     where i.member_id = v_actor and i.period = p_period
                       and (i.department_id = p_department_id or i.department_id is null)), '[]'::jsonb),
          app.clean_text(p_issues_line, 4, 300, 'REPORT_ISSUES_LINE_REQUIRED'),
          app.clean_text(p_focus, 4, 600, 'REPORT_FOCUS_REQUIRED'), v_due)
  returning report_id into v_id;
  perform app.audit('kpi', 'report.sent', null, v_id, p_department_id, null,
                    jsonb_build_object('period', p_period, 'late', app.ist_today() > v_due));
  for r in select distinct ra.member_id from public.role_assignments ra
            where ra.revoked_at is null and ra.member_id <> v_actor
              and app.kpi_can_review(ra.member_id, v_actor, v_role, p_department_id)
              and (app.member_in_group(ra.member_id, 'kpi_director', p_department_id) or app.member_in_group(ra.member_id, 'board')) loop
    perform app.notify(r.member_id, 'kpi', 'report.sent', 'A monthly report is ready to review',
                       'A department report for ' || to_char(p_period, 'FMMonth YYYY') || ' was sent.', 'reports', v_id);
  end loop;
  return jsonb_build_object('ok', true, 'reportId', v_id, 'dueOn', v_due, 'late', app.ist_today() > v_due);
end $$;

create or replace function api.review_monthly_report(p_report_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_r public.monthly_reports; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v_r from public.monthly_reports where report_id = p_report_id for update;
  perform app.require(found and app.report_can_read(p_report_id), 'REPORT_NOT_FOUND');
  perform app.require(v_r.author_member_id <> v_actor, 'REPORT_SELF_REVIEW');
  perform app.require(app.report_can_review(v_actor, p_report_id), 'REPORT_REVIEW_NOT_AUTHORISED');
  perform app.require(v_r.reviewed_at is null, 'REPORT_ALREADY_REVIEWED');
  v_note := app.clean_text(p_note, 4, 500, 'REPORT_REVIEW_NOTE_REQUIRED');
  update public.monthly_reports set reviewed_by_member_id = v_actor, reviewed_at = now(), review_note = v_note
   where report_id = p_report_id;
  perform app.audit('kpi', 'report.reviewed', v_r.author_member_id, p_report_id, v_r.department_id, v_note,
                    jsonb_build_object('period', v_r.period));
  perform app.notify(v_r.author_member_id, 'kpi', 'report.reviewed', 'Your monthly report was reviewed',
                     'Your report for ' || to_char(v_r.period, 'FMMonth YYYY') || ' has a review note.', 'reports', p_report_id);
  return jsonb_build_object('ok', true);
end $$;

-- Reports the signed-in member may read, with the author's name.
create or replace function api.monthly_reports_list(p_period date default null)
returns table (report_id text, department_id text, period date, author_member_id text, author_name text, author_role text,
               numbers jsonb, kpis jsonb, issues_line text, focus text, due_on date, sent_at timestamptz,
               reviewed_at timestamptz, reviewer_name text, review_note text, is_mine boolean, can_review boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  return query
    select r.report_id, r.department_id, r.period, r.author_member_id, a.display_name, r.author_role, r.numbers, r.kpis,
           r.issues_line, r.focus, r.due_on, r.sent_at, r.reviewed_at, v.display_name, r.review_note,
           r.author_member_id = v_actor, r.reviewed_at is null and app.report_can_review(v_actor, r.report_id)
      from public.monthly_reports r
      join public.members a on a.member_id = r.author_member_id
      left join public.members v on v.member_id = r.reviewed_by_member_id
     where (p_period is null or r.period = p_period) and app.report_can_read(r.report_id)
     order by r.period desc, r.department_id;
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function app.kpi_metric(text, text, date) from public, anon, authenticated;
revoke all on function app.kpi_department_numbers(text, date) from public, anon, authenticated;
revoke all on function app.member_in_group(text, text, text) from public, anon;
revoke all on function app.kpi_can_review(text, text, text, text) from public, anon;
revoke all on function app.kpi_can_read_item(text) from public, anon;
revoke all on function app.report_can_review(text, text) from public, anon;
revoke all on function app.report_can_read(text) from public, anon;
grant execute on function app.member_in_group(text, text, text), app.kpi_can_review(text, text, text, text),
  app.kpi_can_read_item(text), app.report_can_review(text, text), app.report_can_read(text) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.propose_kpi(text, text, text, text, text, text, text, numeric)',
    'api.decide_kpi(text, boolean, text)',
    'api.retire_kpi(text, text)',
    'api.open_my_kpis(date)',
    'api.add_month_kpi(text, text, text, date, text, text, text, text, text, numeric)',
    'api.remove_month_kpi(text, text)',
    'api.update_my_kpi(text, boolean, text, text)',
    'api.mark_kpi(text, text, text, text, text, date)',
    'api.kpi_board(date)',
    'api.kpi_reviewees()',
    'api.department_numbers(text, date)',
    'api.send_monthly_report(text, date, text, text)',
    'api.review_monthly_report(text, text)',
    'api.monthly_reports_list(date)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
