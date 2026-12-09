-- =============================================================================
-- Migration 5300: Internship reports (spec: "Internship reports" in docs/departments/volunteer-management.md,
-- signed off by the owner on 9 Dec 2026 with every recommended answer).
--
--   * internships: one per member at a time (a repeat is a new one): the university (a partner college,
--     or typed in), the start and planned end, and one supervisor: a director, manager or acting manager
--     (the department_head group) of one of the intern's departments. HR opens them (decision 1).
--   * internship_reports: written by the supervisor from day 30, then locked. The hours and drives for
--     the internship period are filled in by the portal. HR can reopen a sent report with a reason; the
--     sent version is kept in the audit log.
--
-- Who sees what:
--   * the intern: their internships, and their report once sent;
--   * the supervisor: the internships they supervise, the intern's counted hours and drives for the
--     internship period only, and the report they write (decision 2);
--   * HR and the board: everything (decision 6);
--   * the heads of the intern's department: that an internship exists and is due or overdue, no report;
--   * the University POC of the intern's college: whether there is a report and its outcome (decision 4).
-- Nothing leaves the portal (decision 5). The portal has no scheduler, so "due" and "overdue" are shown
-- in the list from day 30 and day 37 instead of being sent as reminders on those days.
-- =============================================================================

create table public.internships (
  internship_id         text primary key default app.new_id('INT-', 12),
  member_id             text not null references public.members(member_id),
  partner_id            text references public.partners(partner_id) on delete set null,
  university            text not null check (length(university) between 2 and 160),
  started_on            date not null,
  planned_end_on        date not null,
  supervisor_member_id  text not null references public.members(member_id),
  status                text not null default 'open' check (status in ('open', 'reported', 'closed')),
  closed_reason         text check (closed_reason is null or length(closed_reason) between 4 and 300),
  repeat_of             text references public.internships(internship_id),
  opened_by_member_id   text not null references public.members(member_id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint internships_dates check (planned_end_on >= started_on + 30),
  constraint internships_not_self check (supervisor_member_id <> member_id),
  constraint internships_closed_reason check ((status = 'closed') = (closed_reason is not null))
);
create unique index internships_one_open on public.internships (member_id) where status = 'open';
create index internships_supervisor_idx on public.internships (supervisor_member_id);
create index internships_partner_idx on public.internships (partner_id) where partner_id is not null;

create table public.internship_reports (
  internship_id     text primary key references public.internships(internship_id) on delete cascade,
  period_from       date not null,
  period_to         date not null,
  hours             numeric(7,2) not null check (hours >= 0),
  drives            int not null check (drives >= 0),
  reliability       text not null check (reliability in ('needs_work', 'meets', 'strong', 'outstanding')),
  reliability_note  text not null check (length(reliability_note) between 4 and 300),
  quality           text not null check (quality in ('needs_work', 'meets', 'strong', 'outstanding')),
  quality_note      text not null check (length(quality_note) between 4 and 300),
  communication     text not null check (communication in ('needs_work', 'meets', 'strong', 'outstanding')),
  communication_note text not null check (length(communication_note) between 4 and 300),
  teamwork          text not null check (teamwork in ('needs_work', 'meets', 'strong', 'outstanding')),
  teamwork_note     text not null check (length(teamwork_note) between 4 and 300),
  went_well         text not null check (length(went_well) between 10 and 1000),
  work_on           text not null check (length(work_on) between 10 and 1000),
  outcome           text not null check (outcome in ('completed', 'repeat_recommended')),
  written_by_member_id text not null references public.members(member_id),
  sent_at           timestamptz,             -- null while HR has reopened it
  reopened_at       timestamptz,
  reopened_by_member_id text references public.members(member_id),
  reopen_reason     text check (reopen_reason is null or length(reopen_reason) between 4 and 300),
  constraint internship_reports_period check (period_to >= period_from)
);

alter table public.notifications drop constraint notifications_action_view_check;
alter table public.notifications add constraint notifications_action_view_check
  check (action_view in ('home', 'work', 'management', 'volunteering', 'campaigns', 'operations',
                         'hr', 'administration', 'executive', 'onboarding', 'profile', 'drives', 'issues', 'requests', 'workflows',
                         'leaves', 'complaints', 'reports', 'partners', 'places', 'calendar', 'welcome', 'internships'));

-- -----------------------------------------------------------------------------
-- Who
-- -----------------------------------------------------------------------------
-- HR opens, closes and reopens; HR and the board read everything.
create or replace function app.internship_hr(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and app.member_has_capability(p_member, 'hr.members.manage')
$$;
create or replace function app.internship_full_reader(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and (app.member_has_capability(p_member, 'hr.members.read') or app.member_in_group(p_member, 'board'))
$$;

-- A supervisor: an active director, manager or acting manager of one of the intern's departments.
create or replace function app.internship_supervisor_ok(p_intern text, p_supervisor text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_supervisor is not null and p_supervisor <> p_intern
     and exists (select 1 from public.members m where m.member_id = p_supervisor and m.status = 'active')
     and exists (select 1 from public.member_departments md where md.member_id = p_intern
                    and app.member_in_group(p_supervisor, 'department_head', md.department_id))
$$;

-- A head of one of the intern's departments (sees the status, not the report).
create or replace function app.internship_department_head(p_member text, p_intern text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and exists (select 1 from public.member_departments md where md.member_id = p_intern
                                            and app.member_in_group(p_member, 'department_head', md.department_id))
$$;

create or replace function app.internship_can_read(p_internship text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.internships i where i.internship_id = p_internship and (
           i.member_id = app.current_member_id() or i.supervisor_member_id = app.current_member_id()
        or app.internship_full_reader(app.current_member_id())
        or app.internship_department_head(app.current_member_id(), i.member_id)))
$$;

create or replace function app.internship_can_read_report(p_internship text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.internships i join public.internship_reports r on r.internship_id = i.internship_id
                  where i.internship_id = p_internship and (
                        (i.member_id = app.current_member_id() and r.sent_at is not null)
                     or i.supervisor_member_id = app.current_member_id()
                     or app.internship_full_reader(app.current_member_id())))
$$;

-- Counted hours and drives for one member over a period (the supervisor's view; decision 2).
create or replace function app.internship_numbers(p_member text, p_from date, p_to date)
returns table (hours numeric, drives int) language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(ve.approved_hours) from public.volunteering_entries ve
                    where ve.member_id = p_member and ve.status in ('approved', 'adjusted')
                      and ve.activity_date between p_from and p_to), 0)::numeric,
         (select count(distinct a.drive_id) from public.drive_attendance a join public.drives d on d.drive_id = a.drive_id
           where a.member_id = p_member and a.outcome = 'counted'
             and (d.starts_at at time zone 'Asia/Kolkata')::date between p_from and p_to)::int
$$;

revoke all on function app.internship_hr(text), app.internship_full_reader(text), app.internship_supervisor_ok(text, text),
  app.internship_department_head(text, text), app.internship_numbers(text, date, date) from public, anon, authenticated;
revoke all on function app.internship_can_read(text), app.internship_can_read_report(text) from public, anon;
grant execute on function app.internship_can_read(text), app.internship_can_read_report(text) to authenticated;

alter table public.internships enable row level security;
alter table public.internship_reports enable row level security;
create policy internships_read on public.internships for select to authenticated using (app.internship_can_read(internship_id));
create policy internship_reports_read on public.internship_reports for select to authenticated using (app.internship_can_read_report(internship_id));
revoke all on public.internships, public.internship_reports from anon, authenticated;
grant select on public.internships, public.internship_reports to authenticated;

-- -----------------------------------------------------------------------------
-- HR: open, change the supervisor, close.
-- -----------------------------------------------------------------------------
create or replace function api.open_internship(p_member_id text, p_started_on date, p_planned_end_on date,
                                               p_supervisor_member_id text, p_partner_id text default null,
                                               p_university text default null, p_repeat_of text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_uni text; v_id text; v_partner public.partners;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.internship_hr(v_actor), 'INTERNSHIP_NOT_AUTHORISED');
  perform app.require(exists (select 1 from public.members m where m.member_id = p_member_id and m.status in ('active', 'invited')),
                      'INTERNSHIP_MEMBER_NOT_FOUND');
  perform app.require(not exists (select 1 from public.internships i where i.member_id = p_member_id and i.status = 'open'),
                      'INTERNSHIP_ALREADY_OPEN');
  perform app.require(p_started_on is not null and p_planned_end_on is not null and p_planned_end_on >= p_started_on + 30
                      and p_started_on between app.ist_today() - 365 and app.ist_today() + 90, 'INTERNSHIP_DATES_INVALID');
  perform app.require(app.internship_supervisor_ok(p_member_id, p_supervisor_member_id), 'INTERNSHIP_SUPERVISOR_INVALID');
  if p_partner_id is not null then
    select * into v_partner from public.partners where partner_id = p_partner_id;
    perform app.require(found and v_partner.kind = 'college', 'INTERNSHIP_UNIVERSITY_INVALID');
    v_uni := v_partner.name;
  else
    v_uni := app.clean_text(p_university, 2, 160, 'INTERNSHIP_UNIVERSITY_INVALID');
  end if;
  perform app.require(p_repeat_of is null or exists (select 1 from public.internships i
                        where i.internship_id = p_repeat_of and i.member_id = p_member_id), 'INTERNSHIP_NOT_FOUND');
  insert into public.internships (member_id, partner_id, university, started_on, planned_end_on, supervisor_member_id, repeat_of, opened_by_member_id)
  values (p_member_id, p_partner_id, v_uni, p_started_on, p_planned_end_on, p_supervisor_member_id, p_repeat_of, v_actor)
  returning internship_id into v_id;
  perform app.audit('internships', 'internship.opened', p_member_id, v_id, null, null,
                    jsonb_build_object('supervisor', p_supervisor_member_id, 'started_on', p_started_on, 'repeat_of', p_repeat_of));
  perform app.notify(p_member_id, 'internships', 'internship.opened', 'Your internship has started',
                     'Your supervisor writes your internship report from ' || to_char(p_started_on + 30, 'DD Mon YYYY') || '.', 'internships', v_id);
  perform app.notify(p_supervisor_member_id, 'internships', 'internship.supervising', 'You supervise an intern',
                     'Their internship report is due from ' || to_char(p_started_on + 30, 'DD Mon YYYY') || '.', 'internships', v_id);
  return jsonb_build_object('ok', true, 'internshipId', v_id);
end $$;

create or replace function api.change_internship_supervisor(p_internship_id text, p_supervisor_member_id text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.internships; v_note text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.internship_hr(v_actor), 'INTERNSHIP_NOT_AUTHORISED');
  select * into v from public.internships where internship_id = p_internship_id for update;
  perform app.require(found, 'INTERNSHIP_NOT_FOUND');
  perform app.require(v.status = 'open', 'INTERNSHIP_NOT_OPEN');
  perform app.require(app.internship_supervisor_ok(v.member_id, p_supervisor_member_id), 'INTERNSHIP_SUPERVISOR_INVALID');
  if p_supervisor_member_id = v.supervisor_member_id then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  v_note := app.clean_text(p_note, 4, 300, 'INTERNSHIP_NOTE_REQUIRED');
  update public.internships set supervisor_member_id = p_supervisor_member_id, updated_at = now() where internship_id = p_internship_id;
  perform app.audit('internships', 'internship.supervisor_changed', v.member_id, p_internship_id, null, v_note,
                    jsonb_build_object('from', v.supervisor_member_id, 'to', p_supervisor_member_id));
  perform app.notify(p_supervisor_member_id, 'internships', 'internship.supervising', 'You supervise an intern',
                     'Their internship report is due from ' || to_char(v.started_on + 30, 'DD Mon YYYY') || '.', 'internships', p_internship_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function api.close_internship(p_internship_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.internships; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.internship_hr(v_actor), 'INTERNSHIP_NOT_AUTHORISED');
  select * into v from public.internships where internship_id = p_internship_id for update;
  perform app.require(found, 'INTERNSHIP_NOT_FOUND');
  perform app.require(v.status = 'open', 'INTERNSHIP_NOT_OPEN');
  v_reason := app.clean_text(p_reason, 4, 300, 'INTERNSHIP_NOTE_REQUIRED');
  update public.internships set status = 'closed', closed_reason = v_reason, updated_at = now() where internship_id = p_internship_id;
  perform app.audit('internships', 'internship.closed', v.member_id, p_internship_id, null, v_reason, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- The supervisor sends the report; HR can reopen it.
-- -----------------------------------------------------------------------------
create or replace function api.send_internship_report(p_internship_id text,
  p_reliability text, p_reliability_note text, p_quality text, p_quality_note text,
  p_communication text, p_communication_note text, p_teamwork text, p_teamwork_note text,
  p_went_well text, p_work_on text, p_outcome text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.internships; v_to date := app.ist_today(); n record;
        v_levels text[] := array['needs_work', 'meets', 'strong', 'outstanding'];
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  select * into v from public.internships where internship_id = p_internship_id for update;
  perform app.require(found and v.supervisor_member_id = v_actor, 'INTERNSHIP_NOT_SUPERVISOR');
  perform app.require(v.status = 'open', 'INTERNSHIP_NOT_OPEN');
  perform app.require(v_to >= v.started_on + 30, 'INTERNSHIP_REPORT_TOO_EARLY');
  perform app.require(p_reliability = any (v_levels) and p_quality = any (v_levels) and p_communication = any (v_levels)
                      and p_teamwork = any (v_levels), 'INTERNSHIP_RATING_INVALID');
  perform app.require(p_outcome in ('completed', 'repeat_recommended'), 'INTERNSHIP_OUTCOME_INVALID');
  if v_to > v.planned_end_on then v_to := v.planned_end_on; end if;
  select * into n from app.internship_numbers(v.member_id, v.started_on, v_to);
  insert into public.internship_reports as r (internship_id, period_from, period_to, hours, drives,
      reliability, reliability_note, quality, quality_note, communication, communication_note, teamwork, teamwork_note,
      went_well, work_on, outcome, written_by_member_id, sent_at)
  values (p_internship_id, v.started_on, v_to, n.hours, n.drives,
      p_reliability, app.clean_text(p_reliability_note, 4, 300, 'INTERNSHIP_REASON_REQUIRED'),
      p_quality, app.clean_text(p_quality_note, 4, 300, 'INTERNSHIP_REASON_REQUIRED'),
      p_communication, app.clean_text(p_communication_note, 4, 300, 'INTERNSHIP_REASON_REQUIRED'),
      p_teamwork, app.clean_text(p_teamwork_note, 4, 300, 'INTERNSHIP_REASON_REQUIRED'),
      app.clean_text(p_went_well, 10, 1000, 'INTERNSHIP_SUMMARY_REQUIRED'), app.clean_text(p_work_on, 10, 1000, 'INTERNSHIP_SUMMARY_REQUIRED'),
      p_outcome, v_actor, now())
  on conflict (internship_id) do update set
      period_from = excluded.period_from, period_to = excluded.period_to, hours = excluded.hours, drives = excluded.drives,
      reliability = excluded.reliability, reliability_note = excluded.reliability_note, quality = excluded.quality,
      quality_note = excluded.quality_note, communication = excluded.communication, communication_note = excluded.communication_note,
      teamwork = excluded.teamwork, teamwork_note = excluded.teamwork_note, went_well = excluded.went_well,
      work_on = excluded.work_on, outcome = excluded.outcome, written_by_member_id = excluded.written_by_member_id, sent_at = now()
    where r.sent_at is null;
  update public.internships set status = 'reported', updated_at = now() where internship_id = p_internship_id;
  perform app.audit('internships', 'internship.report_sent', v.member_id, p_internship_id, null, null,
                    jsonb_build_object('outcome', p_outcome, 'hours', n.hours, 'drives', n.drives));
  perform app.notify(v.member_id, 'internships', 'internship.report_sent', 'Your internship report is ready',
                     'Your supervisor has sent your internship report. Open it to read it.', 'internships', p_internship_id);
  return jsonb_build_object('ok', true, 'hours', n.hours, 'drives', n.drives);
end $$;

create or replace function api.reopen_internship_report(p_internship_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.internships; r public.internship_reports; v_reason text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.internship_hr(v_actor), 'INTERNSHIP_NOT_AUTHORISED');
  select * into v from public.internships where internship_id = p_internship_id for update;
  perform app.require(found, 'INTERNSHIP_NOT_FOUND');
  select * into r from public.internship_reports where internship_id = p_internship_id;
  perform app.require(found and r.sent_at is not null and v.status = 'reported', 'INTERNSHIP_NOT_REPORTED');
  v_reason := app.clean_text(p_reason, 4, 300, 'INTERNSHIP_NOTE_REQUIRED');
  -- The sent version is kept for good in the audit log.
  perform app.audit('internships', 'internship.report_reopened', v.member_id, p_internship_id, null, v_reason, to_jsonb(r));
  update public.internship_reports set sent_at = null, reopened_at = now(), reopened_by_member_id = v_actor, reopen_reason = v_reason
   where internship_id = p_internship_id;
  update public.internships set status = 'open', updated_at = now() where internship_id = p_internship_id;
  perform app.notify(v.supervisor_member_id, 'internships', 'internship.report_reopened', 'An internship report was reopened',
                     'HR reopened an internship report you wrote: ' || left(v_reason, 200), 'internships', p_internship_id);
  return jsonb_build_object('ok', true);
end $$;

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------
-- Every internship the caller may see, with only the fields their role allows.
create or replace function api.internships()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_today date := app.ist_today(); v_full boolean;
begin
  v_full := app.internship_full_reader(v_actor);
  return coalesce((
    select jsonb_agg(x.item order by (x.item->>'overdue')::boolean desc, (x.item->>'due')::boolean desc, x.item->>'startedOn' desc)
      from (
        select jsonb_build_object(
          'internshipId', i.internship_id, 'memberId', i.member_id, 'name', m.display_name,
          'departmentId', m.primary_department_id, 'university', i.university, 'partnerId', i.partner_id,
          'startedOn', i.started_on, 'plannedEndOn', i.planned_end_on, 'dueOn', i.started_on + 30,
          'status', i.status, 'closedReason', case when see_all or is_intern then i.closed_reason end,
          'supervisorMemberId', i.supervisor_member_id, 'supervisorName', s.display_name,
          'repeatOf', i.repeat_of,
          'due', i.status = 'open' and v_today >= i.started_on + 30,
          'overdue', i.status = 'open' and v_today >= i.started_on + 37,
          'isMine', is_intern, 'isSupervisor', is_sup,
          'canWrite', is_sup and i.status = 'open' and v_today >= i.started_on + 30,
          'canManage', app.internship_hr(v_actor),
          'outcome', case when see_all or is_poc or (is_intern and r.sent_at is not null) then
                       case when r.sent_at is not null then r.outcome end end,
          'reported', r.sent_at is not null,
          'numbers', case when see_all or is_sup then
                       (select jsonb_build_object('hours', n.hours, 'drives', n.drives)
                          from app.internship_numbers(i.member_id, i.started_on, least(v_today, i.planned_end_on)) n) end,
          'report', case when r.internship_id is not null and (see_all or is_sup or (is_intern and r.sent_at is not null)) then
                       to_jsonb(r) - 'written_by_member_id' - 'reopened_by_member_id'
                       || jsonb_build_object('writtenByName', w.display_name) end) as item
          from public.internships i
          join public.members m on m.member_id = i.member_id
          join public.members s on s.member_id = i.supervisor_member_id
          left join public.internship_reports r on r.internship_id = i.internship_id
          left join public.members w on w.member_id = r.written_by_member_id
          left join public.partners p on p.partner_id = i.partner_id
          cross join lateral (select i.member_id = v_actor as is_intern, i.supervisor_member_id = v_actor as is_sup,
                                     v_full as see_all,
                                     coalesce(p.university_poc_member_id = v_actor, false) as is_poc) k
         where is_intern or is_sup or see_all or is_poc or app.internship_department_head(v_actor, i.member_id)) x), '[]');
end $$;

-- HR's forms: members who could be interns, the supervisors for one member, and partner colleges.
create or replace function api.internship_options(p_member_id text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member();
begin
  perform app.require(app.internship_hr(v_actor), 'INTERNSHIP_NOT_AUTHORISED');
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name) order by m.display_name)
                           from public.members m where m.status in ('active', 'invited') and m.member_type = 'regular_member'
                            and not exists (select 1 from public.internships i where i.member_id = m.member_id and i.status = 'open')), '[]'),
    'supervisors', case when p_member_id is null then '[]'::jsonb else
                     coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name) order by m.display_name)
                                 from public.members m where app.internship_supervisor_ok(p_member_id, m.member_id)), '[]') end,
    'colleges', coalesce((select jsonb_agg(jsonb_build_object('partnerId', p.partner_id, 'name', p.name, 'city', p.city) order by p.name)
                            from public.partners p where p.kind = 'college' and p.closed_at is null), '[]'));
end $$;

revoke all on function api.open_internship(text, date, date, text, text, text, text), api.change_internship_supervisor(text, text, text),
  api.close_internship(text, text),
  api.send_internship_report(text, text, text, text, text, text, text, text, text, text, text, text),
  api.reopen_internship_report(text, text), api.internships(), api.internship_options(text) from public, anon;
grant execute on function api.open_internship(text, date, date, text, text, text, text), api.change_internship_supervisor(text, text, text),
  api.close_internship(text, text),
  api.send_internship_report(text, text, text, text, text, text, text, text, text, text, text, text),
  api.reopen_internship_report(text, text), api.internships(), api.internship_options(text) to authenticated;
