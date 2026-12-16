-- =============================================================================
-- Migration 9300: KPIs for ordinary members (docs/departments/monthly-reports.md, "Proposal: KPIs
-- for ordinary members", signed off as written by the owner on 16 Dec 2026).
--
-- What this adds:
--   * member_kpi_templates: three to five KPIs a department can give its members, kept by HR.
--     Each is "checked" (done or not done) or "counted" (a number the portal already counts for
--     that member, with a target).
--   * member_kpi_items: one member's KPIs for one month, set by their department head from the
--     department's templates. The member adds one line of context; the head marks Met or Missed
--     at month end. Nobody sets or marks their own.
--   * member_kpi_totals: after twelve months a member's marks are folded into the month's
--     totals (met and missed) and the KPI lines are removed (decision: data kept twelve months).
--
-- Who sees a member's KPIs: the member, their department head, that department's director, and
-- HR. The Executive Council and the Managing Trustee see department totals only, never named
-- members. Members never see each other's KPIs and nothing is ranked (R5).
-- Not included: interns (an open internship) and appointed roles, who keep their own KPIs.
-- =============================================================================

insert into public.role_groups (group_code, role_code) values ('member_kpi_hr', 'hr_admin');

-- Notifications from this feature open the KPIs page.
alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships', 'conduct',
                         'messages', 'press', 'kpis'));

-- -----------------------------------------------------------------------------
-- Who is who
-- -----------------------------------------------------------------------------
-- An ordinary member: active, a regular member, not on an open internship.
create or replace function app.member_kpi_eligible(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.member_id = p_member and m.status = 'active'
                   and m.member_type = 'regular_member')
     and not exists (select 1 from public.internships i where i.member_id = p_member and i.status = 'open')
$$;

create or replace function app.member_kpi_head(p_actor text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor is not null and p_department is not null and app.member_in_group(p_actor, 'department_head', p_department)
$$;

create or replace function app.member_kpi_hr(p_actor text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor is not null and app.member_in_group(p_actor, 'member_kpi_hr')
$$;

-- The member, their head, the department's director, and HR.
create or replace function app.member_kpi_can_read(p_actor text, p_member text, p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_actor is not null and (p_actor = p_member or app.member_kpi_head(p_actor, p_department)
         or app.member_in_group(p_actor, 'kpi_director', p_department) or app.member_kpi_hr(p_actor))
$$;

-- -----------------------------------------------------------------------------
-- The numbers, counted for one member and one month. Nothing is typed in.
-- -----------------------------------------------------------------------------
create or replace function app.member_kpi_metric_codes()
returns text[] language sql immutable set search_path = '' as $$
  select array['tasks_finished', 'tasks_on_time', 'tasks_overdue', 'hours_approved', 'drives_attended', 'onboarding_steps']
$$;

create or replace function app.member_kpi_shape_ok(p_kind text, p_metric text, p_comparator text, p_threshold numeric)
returns boolean language sql immutable set search_path = '' as $$
  select case p_kind
    when 'counted' then p_metric = any (app.member_kpi_metric_codes()) and p_comparator in ('>=', '<=')
                        and p_threshold is not null and p_threshold >= 0
    when 'checked' then p_metric is null and p_comparator is null and p_threshold is null
    else false end
$$;

create or replace function app.member_kpi_metric(p_code text, p_member text, p_period date)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := (p_period::timestamp at time zone 'Asia/Kolkata');
  v_to   timestamptz := ((p_period + interval '1 month')::timestamp at time zone 'Asia/Kolkata');
  v_end  date := (p_period + interval '1 month')::date;
  v numeric;
begin
  case p_code
  when 'tasks_finished' then
    select count(distinct s.assignment_id) into v from public.work_submissions s
     where s.member_id = p_member and s.review_status = 'approved' and s.reviewed_at >= v_from and s.reviewed_at < v_to;
  when 'tasks_on_time' then
    select count(distinct s.assignment_id) into v from public.work_submissions s
      join public.work_assignments w on w.assignment_id = s.assignment_id
     where s.member_id = p_member and s.review_status = 'approved' and s.reviewed_at >= v_from and s.reviewed_at < v_to
       and w.due_date is not null and (s.submitted_at at time zone 'Asia/Kolkata')::date <= w.due_date;
  when 'tasks_overdue' then
    select count(*) into v from public.work_assignments w
     where w.member_id = p_member and w.due_date >= p_period and w.due_date < least(v_end, app.ist_today())
       and w.status not in ('approved', 'cancelled') and not w.is_demo;
  when 'hours_approved' then
    select coalesce(sum(e.approved_hours), 0) into v from public.volunteering_entries e
     where e.member_id = p_member and e.status in ('approved', 'adjusted') and e.reviewed_at >= v_from and e.reviewed_at < v_to;
  when 'drives_attended' then
    select count(*) into v from public.drive_attendance a join public.drives d on d.drive_id = a.drive_id
     where a.member_id = p_member and a.outcome = 'counted' and d.starts_at >= v_from and d.starts_at < v_to;
  when 'onboarding_steps' then
    select count(*) into v from public.onboarding_item_completions c
     where c.member_id = p_member and c.completed_at >= v_from and c.completed_at < v_to;
  else
    raise exception using errcode = 'P0001', message = 'MEMBER_KPI_METRIC_INVALID';
  end case;
  return v;
end $$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.member_kpi_templates (
  template_id   text primary key default app.new_id('MKT-', 12),
  department_id text not null references public.departments(department_id),
  title         text not null check (length(title) between 4 and 160),
  target        text not null check (length(target) between 4 and 300),
  kind          text not null check (kind in ('checked', 'counted')),
  metric_code   text,
  comparator    text,
  threshold     numeric,
  status        text not null default 'active' check (status in ('active', 'retired')),
  created_by_member_id text not null references public.members(member_id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  retired_at    timestamptz,
  constraint member_kpi_templates_shape check (app.member_kpi_shape_ok(kind, metric_code, comparator, threshold)),
  constraint member_kpi_templates_retired check ((status = 'retired') = (retired_at is not null))
);
create index member_kpi_templates_dept_idx on public.member_kpi_templates (department_id, status);

create table public.member_kpi_items (
  item_id       text primary key default app.new_id('MKI-', 16),
  period        date not null check (extract(day from period) = 1),
  member_id     text not null references public.members(member_id),
  department_id text not null references public.departments(department_id),
  template_id   text not null references public.member_kpi_templates(template_id),
  title         text not null,
  target        text not null,
  kind          text not null check (kind in ('checked', 'counted')),
  metric_code   text,
  comparator    text,
  threshold     numeric,
  set_by_member_id text not null references public.members(member_id),
  member_note   text check (member_note is null or length(member_note) between 2 and 200),
  measured_value numeric,
  mark          text check (mark in ('met', 'missed')),
  marked_by_member_id text references public.members(member_id),
  marked_at     timestamptz,
  created_at    timestamptz not null default now(),
  constraint member_kpi_items_shape check (app.member_kpi_shape_ok(kind, metric_code, comparator, threshold)),
  constraint member_kpi_items_not_self_set check (set_by_member_id <> member_id),
  constraint member_kpi_items_not_self_marked check (marked_by_member_id is null or marked_by_member_id <> member_id),
  constraint member_kpi_items_mark_complete check ((mark is null) = (marked_at is null) and (mark is null) = (marked_by_member_id is null))
);
create unique index member_kpi_items_uq on public.member_kpi_items (period, member_id, department_id, template_id);
create index member_kpi_items_dept_idx on public.member_kpi_items (department_id, period);
create index member_kpi_items_member_idx on public.member_kpi_items (member_id, period);

-- What stays after twelve months: the month's totals only.
create table public.member_kpi_totals (
  member_id     text not null references public.members(member_id),
  department_id text not null references public.departments(department_id),
  period        date not null check (extract(day from period) = 1),
  met           int not null check (met >= 0),
  missed        int not null check (missed >= 0),
  unmarked      int not null check (unmarked >= 0),
  primary key (member_id, department_id, period)
);

alter table public.member_kpi_templates enable row level security;
alter table public.member_kpi_items enable row level security;
alter table public.member_kpi_totals enable row level security;
-- Templates are titles and targets, not member data: any member reads them.
create policy member_kpi_templates_read on public.member_kpi_templates for select to authenticated
  using (app.current_member_id() is not null);
create policy member_kpi_items_read on public.member_kpi_items for select to authenticated
  using (app.member_kpi_can_read(app.current_member_id(), member_id, department_id));
create policy member_kpi_totals_read on public.member_kpi_totals for select to authenticated
  using (app.member_kpi_can_read(app.current_member_id(), member_id, department_id));
grant select on public.member_kpi_templates, public.member_kpi_items, public.member_kpi_totals to authenticated;

-- Fold KPI lines older than twelve months into totals, then remove the lines.
create or replace function app.member_kpi_compact()
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_cut date := (date_trunc('month', app.ist_today()::timestamp) - interval '12 months')::date;
begin
  insert into public.member_kpi_totals (member_id, department_id, period, met, missed, unmarked)
  select member_id, department_id, period, count(*) filter (where mark = 'met'), count(*) filter (where mark = 'missed'),
         count(*) filter (where mark is null)
    from public.member_kpi_items where period < v_cut group by member_id, department_id, period
  on conflict (member_id, department_id, period) do update
     set met = public.member_kpi_totals.met + excluded.met, missed = public.member_kpi_totals.missed + excluded.missed,
         unmarked = public.member_kpi_totals.unmarked + excluded.unmarked;
  delete from public.member_kpi_items where period < v_cut;
end $$;

-- -----------------------------------------------------------------------------
-- Writes
-- -----------------------------------------------------------------------------
-- HR adds or changes a department's template.
create or replace function api.save_member_kpi_template(p_template_id text, p_department_id text, p_title text, p_target text,
                                                        p_kind text, p_metric_code text default null,
                                                        p_comparator text default null, p_threshold numeric default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_id text; v_title text; v_target text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.member_kpi_hr(v_actor), 'MEMBER_KPI_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.departments where department_id = p_department_id), 'MEMBER_KPI_DEPARTMENT_INVALID');
  v_title := app.clean_text(p_title, 4, 160, 'MEMBER_KPI_TITLE_INVALID');
  v_target := app.clean_text(p_target, 4, 300, 'MEMBER_KPI_TARGET_INVALID');
  perform app.require(app.member_kpi_shape_ok(p_kind, case when p_kind = 'counted' then p_metric_code end,
                                              case when p_kind = 'counted' then p_comparator end,
                                              case when p_kind = 'counted' then p_threshold end), 'MEMBER_KPI_SHAPE_INVALID');
  if p_template_id is null then
    perform app.require((select count(*) from public.member_kpi_templates
                          where department_id = p_department_id and status = 'active') < 12, 'MEMBER_KPI_TOO_MANY_TEMPLATES');
    insert into public.member_kpi_templates (department_id, title, target, kind, metric_code, comparator, threshold, created_by_member_id)
    values (p_department_id, v_title, v_target, p_kind, case when p_kind = 'counted' then p_metric_code end,
            case when p_kind = 'counted' then p_comparator end, case when p_kind = 'counted' then p_threshold end, v_actor)
    returning template_id into v_id;
    perform app.audit('member_kpi', 'member_kpi.template_added', null, v_id, p_department_id, v_title, '{}'::jsonb);
  else
    update public.member_kpi_templates
       set title = v_title, target = v_target, kind = p_kind,
           metric_code = case when p_kind = 'counted' then p_metric_code end,
           comparator = case when p_kind = 'counted' then p_comparator end,
           threshold = case when p_kind = 'counted' then p_threshold end, updated_at = now()
     where template_id = p_template_id and department_id = p_department_id and status = 'active'
    returning template_id into v_id;
    perform app.require(v_id is not null, 'MEMBER_KPI_NOT_FOUND');
    perform app.audit('member_kpi', 'member_kpi.template_changed', null, v_id, p_department_id, v_title, '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'templateId', v_id);
end $$;

create or replace function api.retire_member_kpi_template(p_template_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.member_kpi_templates;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.member_kpi_hr(v_actor), 'MEMBER_KPI_NOT_AUTHORISED');
  update public.member_kpi_templates set status = 'retired', retired_at = now(), updated_at = now()
   where template_id = p_template_id and status = 'active' returning * into v;
  perform app.require(v.template_id is not null, 'MEMBER_KPI_NOT_FOUND');
  perform app.audit('member_kpi', 'member_kpi.template_retired', null, v.template_id, v.department_id, v.title, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- The department head sets a member's KPIs for this month or next: three to five of the
-- department's templates. A set with a mark in it can no longer be changed.
create or replace function api.set_member_kpis(p_member_id text, p_department_id text, p_period date, p_template_ids text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member();
        v_now date := date_trunc('month', app.ist_today()::timestamp)::date;
        v_ids text[] := array(select distinct unnest(coalesce(p_template_ids, '{}'::text[])));
        v_count int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.member_kpi_compact();
  perform app.require(app.member_kpi_head(v_actor, p_department_id), 'MEMBER_KPI_NOT_AUTHORISED');
  perform app.require(p_member_id is distinct from v_actor, 'MEMBER_KPI_SELF');
  perform app.require(app.member_kpi_eligible(p_member_id)
                      and exists (select 1 from public.member_departments where member_id = p_member_id and department_id = p_department_id),
                      'MEMBER_KPI_MEMBER_INVALID');
  perform app.require(p_period in (v_now, (v_now + interval '1 month')::date), 'MEMBER_KPI_PERIOD_INVALID');
  perform app.require(cardinality(v_ids) between 3 and 5, 'MEMBER_KPI_COUNT_INVALID');
  select count(*) into v_count from public.member_kpi_templates
   where template_id = any (v_ids) and department_id = p_department_id and status = 'active';
  perform app.require(v_count = cardinality(v_ids), 'MEMBER_KPI_TEMPLATE_INVALID');
  perform 1 from public.member_kpi_items where member_id = p_member_id and department_id = p_department_id and period = p_period
    for update;
  perform app.require(not exists (select 1 from public.member_kpi_items where member_id = p_member_id
                                    and department_id = p_department_id and period = p_period and mark is not null),
                      'MEMBER_KPI_ALREADY_MARKED');
  delete from public.member_kpi_items where member_id = p_member_id and department_id = p_department_id and period = p_period
     and template_id <> all (v_ids);
  insert into public.member_kpi_items (period, member_id, department_id, template_id, title, target, kind, metric_code,
                                       comparator, threshold, set_by_member_id)
  select p_period, p_member_id, p_department_id, t.template_id, t.title, t.target, t.kind, t.metric_code, t.comparator,
         t.threshold, v_actor
    from public.member_kpi_templates t where t.template_id = any (v_ids)
  on conflict (period, member_id, department_id, template_id) do nothing;
  perform app.audit('member_kpi', 'member_kpi.set', p_member_id, null, p_department_id, null,
                    jsonb_build_object('period', p_period, 'templates', to_jsonb(v_ids)));
  perform app.notify(p_member_id, 'member_kpi', 'member_kpi.set', 'Your KPIs for ' || to_char(p_period, 'FMMonth YYYY'),
    'Your department head set ' || cardinality(v_ids) || ' KPIs for the month. Add a line of context to any of them before month end.',
    'kpis', null);
  return jsonb_build_object('ok', true);
end $$;

-- The member adds (or clears) one line of context, before the KPI is marked.
create or replace function api.note_member_kpi(p_item_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.member_kpi_items; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.member_kpi_items where item_id = p_item_id for update;
  perform app.require(found and v.member_id = v_actor, 'MEMBER_KPI_NOT_FOUND');
  perform app.require(v.mark is null, 'MEMBER_KPI_ALREADY_MARKED');
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  perform app.require(v_note is null or length(v_note) between 2 and 200, 'MEMBER_KPI_NOTE_INVALID');
  update public.member_kpi_items set member_note = v_note where item_id = v.item_id;
  perform app.audit('member_kpi', 'member_kpi.noted', v.member_id, v.item_id, v.department_id, v_note, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- The department head marks Met or Missed from the last week of the month on. A counted KPI keeps
-- the number as it stood when it was marked.
create or replace function api.mark_member_kpi(p_item_id text, p_mark text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.member_kpi_items; v_value numeric;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.member_kpi_items where item_id = p_item_id for update;
  perform app.require(found and app.member_kpi_head(v_actor, v.department_id), 'MEMBER_KPI_NOT_FOUND');
  perform app.require(v.member_id <> v_actor, 'MEMBER_KPI_SELF');
  perform app.require(p_mark in ('met', 'missed') or p_mark is null, 'MEMBER_KPI_MARK_INVALID');
  perform app.require(app.ist_today() >= (v.period + interval '1 month' - interval '7 days')::date, 'MEMBER_KPI_TOO_EARLY');
  if v.kind = 'counted' then v_value := app.member_kpi_metric(v.metric_code, v.member_id, v.period); end if;
  update public.member_kpi_items
     set mark = p_mark, marked_by_member_id = case when p_mark is null then null else v_actor end,
         marked_at = case when p_mark is null then null else now() end,
         measured_value = case when p_mark is null then null else v_value end
   where item_id = v.item_id;
  perform app.audit('member_kpi', case when p_mark is null then 'member_kpi.unmarked' else 'member_kpi.marked' end,
                    v.member_id, v.item_id, v.department_id, p_mark, jsonb_build_object('value', v_value));
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------
create or replace function app.member_kpi_item_json(i public.member_kpi_items)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'itemId', i.item_id, 'title', i.title, 'target', i.target, 'kind', i.kind, 'metricCode', i.metric_code,
    'comparator', i.comparator, 'threshold', i.threshold, 'note', i.member_note, 'mark', i.mark, 'markedAt', i.marked_at,
    'templateId', i.template_id,
    'value', case when i.kind = 'counted' then coalesce(i.measured_value, app.member_kpi_metric(i.metric_code, i.member_id, i.period)) end)
$$;

-- Everything the KPIs page shows for one month, cut to what the caller may see.
create or replace function api.member_kpi_board(p_period date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
        v_period date := date_trunc('month', coalesce(p_period, app.ist_today())::timestamp)::date;
        v_hr boolean := app.member_kpi_hr(v_actor);
        v_board boolean := app.member_in_group(v_actor, 'board');
        v_depts text[];
begin
  -- Departments whose members the caller sees by name: those they head or direct, or every one for HR.
  select array_agg(d.department_id order by d.name) into v_depts from public.departments d
   where d.status = 'active' and (v_hr or app.member_kpi_head(v_actor, d.department_id)
                                   or app.member_in_group(v_actor, 'kpi_director', d.department_id));
  return jsonb_build_object(
    'period', v_period,
    'eligible', app.member_kpi_eligible(v_actor),
    'canTemplates', v_hr,
    'markOpens', (v_period + interval '1 month' - interval '7 days')::date,
    'mine', coalesce((select jsonb_agg(app.member_kpi_item_json(i) || jsonb_build_object('departmentId', i.department_id)
                                       order by i.department_id, i.title)
                        from public.member_kpi_items i where i.member_id = v_actor and i.period = v_period), '[]'::jsonb),
    'departments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'departmentId', d.department_id, 'name', d.name,
        'canSet', app.member_kpi_head(v_actor, d.department_id),
        'templates', coalesce((select jsonb_agg(jsonb_build_object(
            'templateId', t.template_id, 'title', t.title, 'target', t.target, 'kind', t.kind, 'metricCode', t.metric_code,
            'comparator', t.comparator, 'threshold', t.threshold) order by t.created_at)
          from public.member_kpi_templates t where t.department_id = d.department_id and t.status = 'active'), '[]'::jsonb),
        'members', coalesce((select jsonb_agg(jsonb_build_object(
            'memberId', m.member_id, 'name', m.display_name,
            'items', coalesce((select jsonb_agg(app.member_kpi_item_json(i) order by i.title) from public.member_kpi_items i
                                where i.member_id = m.member_id and i.department_id = d.department_id and i.period = v_period), '[]'::jsonb))
            order by m.display_name)
          from public.members m join public.member_departments md on md.member_id = m.member_id and md.department_id = d.department_id
          where m.member_id <> v_actor and app.member_kpi_eligible(m.member_id)), '[]'::jsonb)
      ) order by d.name)
      from public.departments d where d.department_id = any (coalesce(v_depts, '{}'::text[]))), '[]'::jsonb),
    -- The board sees each department's totals for the month, never named members.
    'totals', case when v_board or v_hr then coalesce((
      select jsonb_agg(jsonb_build_object('departmentId', x.department_id, 'name', d.name, 'members', x.members,
                                          'met', x.met, 'missed', x.missed, 'unmarked', x.unmarked) order by d.name)
        from (select i.department_id, count(distinct i.member_id) as members,
                     count(*) filter (where i.mark = 'met') as met, count(*) filter (where i.mark = 'missed') as missed,
                     count(*) filter (where i.mark is null) as unmarked
                from public.member_kpi_items i where i.period = v_period group by i.department_id) x
        join public.departments d on d.department_id = x.department_id), '[]'::jsonb) end
  );
end $$;

-- Whether the KPIs page belongs in the caller's navigation.
create or replace function api.member_kpi_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.member_kpi_eligible(app.current_member_id()) or app.member_kpi_hr(app.current_member_id())
      or app.member_in_group(app.current_member_id(), 'board')
      or app.member_in_group(app.current_member_id(), 'department_head')
      or app.member_in_group(app.current_member_id(), 'kpi_director')
$$;

revoke all on function app.member_kpi_eligible(text), app.member_kpi_head(text, text), app.member_kpi_hr(text),
  app.member_kpi_can_read(text, text, text), app.member_kpi_metric(text, text, date), app.member_kpi_compact(),
  app.member_kpi_item_json(public.member_kpi_items) from public, anon;
grant execute on function app.member_kpi_can_read(text, text, text), app.member_kpi_eligible(text), app.member_kpi_head(text, text),
  app.member_kpi_hr(text) to authenticated;
revoke all on function app.member_kpi_compact(), app.member_kpi_metric(text, text, date), app.member_kpi_item_json(public.member_kpi_items)
  from authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'api.save_member_kpi_template(text, text, text, text, text, text, text, numeric)',
    'api.retire_member_kpi_template(text)',
    'api.set_member_kpis(text, text, date, text[])',
    'api.note_member_kpi(text, text)',
    'api.mark_member_kpi(text, text)',
    'api.member_kpi_board(date)',
    'api.member_kpi_access()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
