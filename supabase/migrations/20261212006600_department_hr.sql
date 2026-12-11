-- =============================================================================
-- Migration 6600: department-specific HR (owner request and sign-off, 11 Dec 2026).
-- Spec: docs/departments/human-resources.md, "Department-specific roles".
--
-- Until now HR was one organisation-wide role (hr_admin). An HR member who is not the HR Director
-- or HR Manager is now "Department HR": HR for one or more named departments. Their powers (member
-- records, leave, onboarding review, volunteering records, activity flags, welcomes,
-- conduct notes, people issues) apply only to members of those departments, and never to themself.
-- The HR Lead (hr_admin, held by the HR Director and HR Manager) keeps organisation-wide HR.
--
-- Additive: no role assignment is removed or rewritten. Everyone who holds hr_admin today keeps it;
-- the Council moves HR members over one at a time (owner decision 4).
--
-- Department HR holds ONE new capability, hr.department.members, and none of the hr.* codes the HR
-- Lead has. Several helpers (app.member_has_capability, used by conduct and internships) ignore the
-- department a capability came with, so an hr.* code on a department role would leak organisation-
-- wide reads. Every Department HR check goes through app.department_hr_covers(member).
--
-- Who appoints Department HR (owner decision 3): the HR Lead directly, through
-- api.hr_set_department_hr (reason + audit), or the Council through the usual appointment workflow.
--
-- Functions below the helpers are the latest version of each, copied from the migration named above
-- it, with only the Department HR clause added.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- The role. Live databases already hold the catalogues (the seed ran once); a new database gets the
-- same rows from seed.sql, which runs after the migrations.
-- -----------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from public.role_definitions) then
    insert into public.capabilities (capability_code, label, capability_group, regular_allowed)
    values ('hr.department.members', 'HR for appointed departments: their members'' records, leave, onboarding and conduct',
            'Human Resources', false)
    on conflict (capability_code) do nothing;
    insert into public.role_definitions (role_code, name, description, member_type, scope_kind, is_protected, is_council_role)
    values ('department_hr', 'Department HR',
            'HR for the departments it is appointed to: their members'' records, leave, onboarding, volunteering and conduct.',
            'appointed_role', 'department', true, false)
    on conflict (role_code) do nothing;
    insert into public.role_capabilities (role_code, capability_code) values ('department_hr', 'hr.department.members')
    on conflict do nothing;
    insert into public.role_allowed_capabilities (role_code, capability_code) values ('department_hr', 'hr.department.members')
    on conflict do nothing;
  end if;
end $$;

-- The plain names of the organisation-wide HR role and of the department roles, so every screen
-- names the job the same way (the label in the site follows these).
update public.role_definitions set name = 'HR Lead (organisation-wide)',
       description = 'Organisation-wide HR: held by the HR Director and the HR Manager.'
 where role_code = 'hr_admin' and name = 'Human Resources';

-- Department HR sees the Issues page (people issues of its departments) and can have its own
-- onboarding checklist. role_groups has no foreign key, so this row is safe on a new database.
insert into public.role_groups (group_code, role_code) values
  ('issue_handler', 'department_hr'), ('onboarding_template_role', 'department_hr')
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Helpers. They only answer questions about the signed-in member.
-- -----------------------------------------------------------------------------
-- Is the signed-in member Department HR for a department the given member belongs to (any of their
-- departments, not only the primary one)? Never true for the member themself.
create or replace function app.department_hr_covers(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_member is not null and p_member is distinct from app.current_member_id()
     and exists (select 1 from public.member_departments md
                   join public.role_assignments ra on ra.department_id = md.department_id and ra.revoked_at is null
                   join public.role_capabilities rc on rc.role_code = ra.role_code and rc.capability_code = 'hr.department.members'
                  where md.member_id = p_member and ra.member_id = app.current_member_id())
$$;

-- Does the signed-in member hold Department HR anywhere?
create or replace function app.is_department_hr()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                   join public.role_capabilities rc on rc.role_code = ra.role_code and rc.capability_code = 'hr.department.members'
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null and ra.department_id is not null)
$$;

-- Active Department HR members who cover the given member (for notifications).
create or replace function app.department_hr_for(p_member text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
    from public.member_departments md
    join public.role_assignments ra on ra.department_id = md.department_id and ra.revoked_at is null
    join public.role_capabilities rc on rc.role_code = ra.role_code and rc.capability_code = 'hr.department.members'
    join public.members m on m.member_id = ra.member_id and m.status = 'active'
   where md.member_id = p_member and ra.member_id <> p_member
$$;

revoke all on function app.department_hr_covers(text), app.is_department_hr(), app.department_hr_for(text) from public, anon;
grant execute on function app.department_hr_covers(text), app.is_department_hr(), app.department_hr_for(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Reads (RLS). Each policy is the one from the migration named, plus Department HR.
-- -----------------------------------------------------------------------------
-- 20261201000300_rls.sql
drop policy if exists self_or_admin on public.members;
create policy self_or_admin on public.members for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.members.read')
  or app.has_capability('admin.members.read')
  or app.department_hr_covers(member_id));

drop policy if exists self_or_admin on public.member_departments;
create policy self_or_admin on public.member_departments for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.members.read')
  or app.has_capability('admin.members.read')
  or app.department_hr_covers(member_id));

drop policy if exists self_or_admin on public.role_assignments;
create policy self_or_admin on public.role_assignments for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.members.read')
  or app.has_capability('admin.members.read')
  or app.department_hr_covers(member_id));

drop policy if exists self_or_hr on public.onboarding_runs;
create policy self_or_hr on public.onboarding_runs for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.onboarding.read') or app.department_hr_covers(member_id));
drop policy if exists self_or_hr on public.onboarding_item_completions;
create policy self_or_hr on public.onboarding_item_completions for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.onboarding.read') or app.department_hr_covers(member_id));
drop policy if exists self_or_hr on public.onboarding_reviews;
create policy self_or_hr on public.onboarding_reviews for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.onboarding.read') or app.department_hr_covers(member_id));

drop policy if exists volunteering_scope on public.volunteering_entries;
create policy volunteering_scope on public.volunteering_entries for select to authenticated using (
  member_id = app.current_member_id()
  or app.has_capability('hr.volunteering.read')
  or app.department_hr_covers(member_id)
  or (review_route = 'department_manager'    and app.has_department_capability('volunteer.hours.review.department', department_id))
  or (review_route = 'integrated_operations' and app.has_capability('volunteer.hours.review.managers'))
  or (review_route = 'executive_council'     and app.has_capability('volunteer.hours.review.executive')));
drop policy if exists self_or_hr on public.volunteering_enrolments;
create policy self_or_hr on public.volunteering_enrolments for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.volunteering.read') or app.department_hr_covers(member_id));
drop policy if exists self_or_hr on public.volunteering_legacy_claims;
create policy self_or_hr on public.volunteering_legacy_claims for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.volunteering.read') or app.department_hr_covers(member_id));
drop policy if exists self_or_hr on public.volunteering_certificate_requests;
create policy self_or_hr on public.volunteering_certificate_requests for select to authenticated using (
  member_id = app.current_member_id() or app.has_capability('hr.volunteering.read') or app.department_hr_covers(member_id));

-- 20261203002900_leaves_and_complaints.sql (decision R6 kept: every head still sees all leave)
drop policy if exists leaves_read on public.leaves;
create policy leaves_read on public.leaves for select to authenticated
  using (member_id = app.current_member_id() or app.can_see_leaves() or app.department_hr_covers(member_id));
drop policy if exists leave_events_read on public.leave_events;
create policy leave_events_read on public.leave_events for select to authenticated
  using (exists (select 1 from public.leaves l where l.leave_id = leave_events.leave_id
                  and (l.member_id = app.current_member_id() or app.can_see_leaves() or app.department_hr_covers(l.member_id))));

-- -----------------------------------------------------------------------------
-- Changed functions
-- -----------------------------------------------------------------------------

-- api.leaves, from 20261203002900_leaves_and_complaints.sql
create or replace function api.leaves()
returns table (leave_id text, ref text, member_id text, member_name text, department_id text, kind text, starts_on date, ends_on date,
               reason text, status text, requested_at timestamptz, decided_at timestamptz, decided_by_name text, decision_note text,
               mine boolean, can_decide boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_all boolean := app.can_see_leaves(); v_hr boolean := app.has_role('hr_admin');
begin
  return query
    select l.leave_id, l.ref, l.member_id, m.display_name, l.department_id, l.kind, l.starts_on, l.ends_on,
           l.reason, l.status, l.requested_at, l.decided_at, d.display_name, l.decision_note,
           l.member_id = v_me, (v_hr or app.department_hr_covers(l.member_id)) and l.member_id <> v_me and l.status = 'pending'
      from public.leaves l
      join public.members m on m.member_id = l.member_id
      left join public.members d on d.member_id = l.decided_by_member_id
     where l.member_id = v_me or v_all or app.department_hr_covers(l.member_id)
     order by (l.status = 'pending') desc, l.starts_on desc
     limit 500;
end $$;

-- api.decide_leave, from 20261206004102_role_groups_and_rate_limits.sql
create or replace function api.decide_leave(p_leave_id text, p_decision text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v public.leaves; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require(app.has_role('hr_admin')
                      or exists (select 1 from public.leaves x where x.leave_id = p_leave_id and app.department_hr_covers(x.member_id)),
                      'LEAVE_DECIDE_NOT_AUTHORISED');
  select * into v from public.leaves where leave_id = p_leave_id for update;
  perform app.require(found, 'LEAVE_NOT_FOUND');
  perform app.require(v.member_id <> v_me, 'LEAVE_OWN_DECISION');
  perform app.require(v.status = 'pending', 'LEAVE_NOT_PENDING');
  perform app.require(p_decision in ('approved', 'declined'), 'LEAVE_DECISION_INVALID');
  perform app.require(p_decision = 'approved' or length(coalesce(v_note, '')) >= 5, 'LEAVE_DECLINE_REASON_REQUIRED');
  perform app.require(v_note is null or length(v_note) <= 1000, 'LEAVE_NOTE_TOO_LONG');
  update public.leaves set status = p_decision, decided_at = now(), decided_by_member_id = v_me, decision_note = v_note, updated_at = now()
   where leave_id = p_leave_id;
  insert into public.leave_events (leave_id, kind, actor_member_id, note) values (p_leave_id, p_decision, v_me, v_note);
  perform app.notify(v.member_id, 'leaves', 'leave.' || p_decision,
                     v.ref || case when p_decision = 'approved' then ': your leave is approved' else ': your leave was declined' end,
                     coalesce(v_note, 'From ' || to_char(v.starts_on, 'DD Mon') || ' to ' || to_char(v.ends_on, 'DD Mon YYYY') || '.'),
                     'leaves', p_leave_id);
  perform app.audit('leaves', 'leave.' || p_decision, v.member_id, p_leave_id, v.department_id, v_note);
  return jsonb_build_object('ok', true, 'status', p_decision);
end $$;

-- api.request_leave, from 20261206004102_role_groups_and_rate_limits.sql
create or replace function api.request_leave(p_kind text, p_starts_on date, p_ends_on date, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_me text := app.require_member(); v_reason text := btrim(coalesce(p_reason, '')); v_id text; v_ref text; v_name text; v_hr text;
begin
  perform app.rate_limit('leave', 5, interval '1 day');  -- migration 4101
  perform app.require(p_kind in ('personal', 'medical', 'exams', 'family', 'other'), 'LEAVE_KIND_INVALID');
  perform app.require(p_starts_on is not null and p_ends_on is not null and p_ends_on >= p_starts_on, 'LEAVE_DATES_INVALID');
  perform app.require(p_ends_on - p_starts_on < 90, 'LEAVE_TOO_LONG');
  perform app.require(p_starts_on >= current_date - 14, 'LEAVE_TOO_FAR_BACK');
  perform app.require(length(v_reason) between 10 and 1000, 'LEAVE_REASON_REQUIRED');
  perform app.require(not exists (select 1 from public.leaves l where l.member_id = v_me and l.status in ('pending', 'approved')
                                   and l.starts_on <= p_ends_on and l.ends_on >= p_starts_on), 'LEAVE_OVERLAPS');
  insert into public.leaves (member_id, department_id, kind, starts_on, ends_on, reason)
  select v_me, m.primary_department_id, p_kind, p_starts_on, p_ends_on, v_reason from public.members m where m.member_id = v_me
  returning leave_id, ref into v_id, v_ref;
  insert into public.leave_events (leave_id, kind, actor_member_id, note) values (v_id, 'requested', v_me, null);
  select display_name into v_name from public.members where member_id = v_me;
  for v_hr in select * from app.hr_members() union select * from app.department_hr_for(v_me) loop
    if v_hr <> v_me then
      perform app.notify(v_hr, 'leaves', 'leave.requested', v_ref || ': leave to approve',
                         v_name || ' asked for leave from ' || to_char(p_starts_on, 'DD Mon') || ' to ' || to_char(p_ends_on, 'DD Mon YYYY') || '.',
                         'leaves', v_id);
    end if;
  end loop;
  perform app.audit('leaves', 'leave.requested', v_me, v_id, null, null, jsonb_build_object('kind', p_kind));
  return jsonb_build_object('ok', true, 'leaveId', v_id, 'ref', v_ref);
end $$;

-- api.record_history, from 20261203002900_leaves_and_complaints.sql
create or replace function api.record_history(p_ref text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member();
  v_key text := upper(btrim(coalesce(p_ref, '')));
  v_prefix text := split_part(v_key, '-', 1);
  v_no int;
  v_kind text; v_id text; v_ref text; v_title text; v_status text; v_events jsonb; v_mine boolean := false;
  w public.work_assignments; r public.department_requests; i public.issues; c public.campaigns; l public.leaves;
begin
  if v_key ~ '^(TSK|REQ|ISS|CMP|LVE)-[0-9]{1,9}$' then v_no := split_part(v_key, '-', 2)::int; end if;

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

  elsif v_prefix in ('LVE', 'LV') then
    select * into l from public.leaves x
     where (v_no is not null and x.ref_no = v_no) or (v_no is null and x.leave_id = btrim(p_ref));
    if found and (l.member_id = v_me or app.can_see_leaves() or app.department_hr_covers(l.member_id)) then
      v_kind := 'leave'; v_id := l.leave_id; v_ref := l.ref; v_status := l.status; v_mine := l.member_id = v_me;
      select initcap(l.kind) || ' leave: ' || m.display_name || ', ' || to_char(l.starts_on, 'DD Mon') || ' to ' || to_char(l.ends_on, 'DD Mon YYYY')
        into v_title from public.members m where m.member_id = l.member_id;
      select coalesce(jsonb_agg(e order by e ->> 'at' desc), '[]') into v_events from (
        select jsonb_build_object('at', ev.created_at, 'event', 'leave.' || ev.kind, 'actor', m.display_name,
                                  'note', ev.note, 'details', '{}'::jsonb) e
          from public.leave_events ev left join public.members m on m.member_id = ev.actor_member_id
         where ev.leave_id = l.leave_id
         order by ev.created_at desc limit 200) x;
    end if;
  end if;

  if v_kind is null then
    raise exception using errcode = 'P0001', message = 'RECORD_NOT_FOUND';
  end if;
  return jsonb_build_object('ref', v_ref, 'kind', v_kind, 'id', v_id, 'title', v_title, 'status', v_status, 'mine', v_mine, 'events', v_events);
end $$;

-- api.hr_review_onboarding, from 20261206004102_role_groups_and_rate_limits.sql
create or replace function api.hr_review_onboarding(p_member_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_decision text := lower(coalesce(p_decision, '')); v_note text;
  v_member public.members; v_run public.onboarding_runs; v_counts record; v_approved boolean;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');  -- migration 4101
  perform app.require((select member_type = 'appointed_role' from public.members where member_id = v_actor)
                      and ((app.has_role('hr_admin') or app.has_role('executive_council')) and app.has_capability('hr.onboarding.review')
                           or app.department_hr_covers(p_member_id)), 'HR_NOT_AUTHORISED');
  perform app.require(p_member_id <> v_actor, 'HR_SELF_ONBOARDING_REVIEW_NOT_ALLOWED');
  v_note := left(btrim(regexp_replace(coalesce(p_note, ''), '[\x00-\x1f\x7f]', ' ', 'g')), 1000);
  perform app.require(v_decision in ('approve', 'request_changes'), 'HR_ONBOARDING_DECISION_INVALID');
  perform app.require(v_decision = 'approve' or length(v_note) >= 10, 'HR_ONBOARDING_NOTE_REQUIRED');

  select * into v_member from public.members where member_id = p_member_id;
  perform app.require(v_member.member_id is not null and v_member.auth_user_id is not null and v_member.status = 'active', 'HR_MEMBER_NOT_FOUND');
  select * into v_run from public.onboarding_runs where member_id = p_member_id for update;
  select * into v_counts from app.onboarding_counts(p_member_id);
  perform app.require(v_run.member_id is not null and v_counts.total > 0 and v_counts.completed = v_counts.total
                      and v_run.review_status = 'pending_hr_or_department_review', 'HR_ONBOARDING_NOT_READY');

  v_approved := v_decision = 'approve';
  update public.onboarding_runs
     set status = case when v_approved then 'completed' else 'member_completed_pending_review' end,
         review_status = case when v_approved then 'approved' else 'changes_requested' end,
         member_completed_at = coalesce(member_completed_at, now()),
         reviewed_at = now(), reviewed_by_member_id = v_actor, review_note = nullif(v_note, ''), updated_at = now()
   where member_id = p_member_id;
  insert into public.onboarding_reviews (member_id, decision, note, reviewer_member_id)
  values (p_member_id, v_decision, nullif(v_note, ''), v_actor);
  perform app.audit('hr', case when v_approved then 'hr.onboarding_approved' else 'hr.onboarding_changes_requested' end,
                    p_member_id, p_member_id, null, nullif(v_note, ''), jsonb_build_object('decision', v_decision));
  perform app.notify(p_member_id, 'onboarding', case when v_approved then 'onboarding.approved' else 'onboarding.changes_requested' end,
                     case when v_approved then 'Your onboarding has been approved' else 'Your onboarding needs updates' end,
                     case when v_approved then 'HR has approved your completed induction.'
                          else 'HR has requested changes. Open Onboarding to review the feedback.' end,
                     'onboarding', p_member_id, case when v_approved then 'normal' else 'high' end);
  return jsonb_build_object('ok', true, 'memberId', p_member_id,
                            'status', case when v_approved then 'completed' else 'member_completed_pending_review' end,
                            'reviewStatus', case when v_approved then 'approved' else 'changes_requested' end, 'reviewedAt', now());
end $$;

-- api.my_needs, from 20261210006200_my_needs.sql with the events block of 20261211006500_event_timeline.sql
create or replace function api.my_needs()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member();
  v_out jsonb := '[]'::jsonb;
  v_n int; v_oldest timestamptz;
  v_today date := app.ist_today();
begin
  -- Work submitted for review in a department the member reviews (api.review_work_submission).
  select count(*), min(s.submitted_at) into v_n, v_oldest
    from public.work_submissions s
    join public.work_assignments a on a.assignment_id = s.assignment_id
   where s.review_status = 'pending_review' and a.status = 'submitted' and a.member_id <> v_me
     and app.has_department_capability('work.review.department', a.department_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'reviews', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Volunteering hours to review on the member's route (api.review_volunteering_entry).
  select count(*), min(e.submitted_at) into v_n, v_oldest
    from public.volunteering_entries e
   where e.status = 'pending_review' and e.member_id <> v_me
     and case e.review_route
           when 'department_manager'    then app.has_department_capability('volunteer.hours.review.department', e.department_id)
           when 'integrated_operations' then app.has_capability('volunteer.hours.review.managers')
           when 'executive_council'     then app.has_capability('volunteer.hours.review.executive')
           else false end;
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'volunteering', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Requests sent to a department the member heads (api.accept_department_request).
  select count(*), min(r.sent_at) into v_n, v_oldest
    from public.department_requests r
   where r.status = 'sent' and app.is_department_head(r.to_department_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'requests', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Open issues at a level the member handles (app.handled_issue).
  select count(*), min(i.level_entered_at) into v_n, v_oldest
    from public.issues i
   where i.status = 'open' and app.can_see_issue(i.issue_id) and app.handles_issue_level(i.level, i.department_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'issues', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Leave to decide: HR Lead, or Department HR for their departments' members (api.decide_leave).
  if app.has_role('hr_admin') or app.is_department_hr() then
    select count(*), min(l.requested_at) into v_n, v_oldest
      from public.leaves l where l.status = 'pending' and l.member_id <> v_me
       and (app.has_role('hr_admin') or app.department_hr_covers(l.member_id));
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'leave', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Council: open votes not yet cast, policy proposals to review, trustee sign-offs.
  if app.is_council_voter() then
    select count(*), min(d.created_at) into v_n, v_oldest
      from public.council_decisions d
     where d.status = 'open_for_vote'
       and not exists (select 1 from public.council_votes v where v.decision_id = d.decision_id and v.voter_member_id = v_me);
    select v_n + count(*), least(v_oldest, min(p.created_at)) into v_n, v_oldest
      from public.governance_policy_proposals p
     where p.status = 'pending_approval' and p.requested_by_member_id <> v_me;
  else
    v_n := 0; v_oldest := null;
  end if;
  if app.has_role('managing_trustee') and app.has_capability('executive.major_decision.signoff') then
    select v_n + count(*), least(v_oldest, min(d.created_at)) into v_n, v_oldest
      from public.council_decisions d
     where d.status = 'awaiting_trustee_signoff' and d.requested_by_member_id <> v_me;
  end if;
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'council', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Onboarding books waiting for HR sign-off (api.hr_review_onboarding).
  if (select member_type = 'appointed_role' from public.members where member_id = v_me)
     and ((app.has_role('hr_admin') or app.has_role('executive_council')) and app.has_capability('hr.onboarding.review')
          or app.is_department_hr()) then
    select count(*), min(o.updated_at) into v_n, v_oldest
      from public.onboarding_runs o
      join public.members m on m.member_id = o.member_id
     where o.review_status = 'pending_hr_or_department_review' and o.member_id <> v_me and m.status = 'active'
       and ((app.has_role('hr_admin') or app.has_role('executive_council')) and app.has_capability('hr.onboarding.review')
            or app.department_hr_covers(o.member_id));
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'members', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Conduct notes waiting for HR (api.decide_conduct_note).
  if app.member_has_capability(v_me, 'hr.members.manage') or app.is_department_hr() then
    select count(*), min(c.recorded_at) into v_n, v_oldest
      from public.drive_conduct_notes c where c.status = 'awaiting_hr' and c.member_id <> v_me
       and (app.member_has_capability(v_me, 'hr.members.manage') or app.department_hr_covers(c.member_id));
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'conduct', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  -- Monthly reports to review and KPIs to approve (api.review_monthly_report, api.decide_kpi).
  select count(*), min(r.sent_at) into v_n, v_oldest
    from public.monthly_reports r
   where r.reviewed_at is null and r.author_member_id <> v_me and app.report_can_review(v_me, r.report_id);
  if app.has_role_group('board') then
    select v_n + count(*), least(v_oldest, min(k.proposed_at)) into v_n, v_oldest
      from public.kpi_definitions k where k.status = 'proposed' and k.proposed_by_member_id <> v_me;
  end if;
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'reports', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Workflow proposals waiting for this side's approval (api.approve_workflow).
  select count(*), min(w.proposed_at) into v_n, v_oldest
    from public.workflow_proposals w
   where w.status = 'pending' and w.proposed_by_member_id <> v_me
     and ((app.has_role('hr_admin') and w.hr_approved_by is null and w.io_approved_by is distinct from v_me)
       or (app.has_role('integrated_operations') and w.io_approved_by is null and w.hr_approved_by is distinct from v_me));
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'workflows', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Internship reports due from the supervisor (api.send_internship_report): a month in, none sent.
  select count(*), min(i.started_on + 30)::timestamptz into v_n, v_oldest
    from public.internships i
   where i.supervisor_member_id = v_me and i.status = 'open' and v_today >= i.started_on + 30
     and not exists (select 1 from public.internship_reports r where r.internship_id = i.internship_id and r.sent_at is not null);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'internships', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Drives the member runs that start within two days and have not been briefed ("no briefing, no drive").
  select count(*), min(d.starts_at) into v_n, v_oldest
    from public.drives d
   where d.poc_member_id = v_me and d.status = 'open' and d.briefed_at is null
     and d.starts_at > now() and d.starts_at <= now() + interval '2 days';
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'drives', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- Event timeline stages due within three days or late (migration 6500).
  select count(*), min(s.due_at) into v_n, v_oldest
    from public.drives d cross join lateral app.event_open_stages(d.drive_id) s
   where d.kind = 'event' and d.status = 'open' and d.starts_at > now()
     and s.due_at <= now() + interval '3 days' and app.can_manage_drive(d.drive_id);
  if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'events', 'count', v_n, 'oldestAt', v_oldest); end if;

  -- New volunteers past their third day and not yet welcomed (the welcome list).
  if app.welcome_reader() then
    select count(*), min(m.created_at) into v_n, v_oldest
      from public.members m
     where app.is_new_volunteer(m.member_id) and m.member_id <> v_me
       and m.created_at < now() - interval '3 days'
       and not exists (select 1 from public.volunteer_welcomes w where w.member_id = m.member_id);
    if v_n > 0 then v_out := v_out || jsonb_build_object('key', 'welcome', 'count', v_n, 'oldestAt', v_oldest); end if;
  end if;

  return v_out;
end $$;

-- api.member_activity_flags, from 20261203002000_no_show_list_roles_and_notice.sql
create or replace function api.member_activity_flags(p_department_id text default null)
returns table (member_id text, display_name text, primary_department_id text, member_type text, last_activity_at timestamptz,
               inactive boolean, inactive_since timestamptz, check_in_due timestamptz, no_shows int,
               on_no_show_list boolean, suggested_for_list boolean, listed_at timestamptz, list_reason text, can_change_list boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean;
begin
  perform app.require_member();
  v_all := app.has_capability('hr.members.read') or app.has_capability('operations.read.all');
  perform app.require(v_all or (p_department_id is not null and (app.has_department_capability('work.read.department', p_department_id)
                                                                 or app.has_department_capability('hr.department.members', p_department_id)
                                                                 or app.has_capability('work.read.all'))), 'ACTIVITY_FLAGS_NOT_AUTHORISED');
  return query
    with base as (
      select m.member_id, m.display_name, m.primary_department_id, m.member_type, app.member_last_activity(m.member_id) as last_at,
             app.drive_no_shows(m.member_id) as ns, l.added_at, l.reason
      from public.members m
      left join public.no_show_list l on l.member_id = m.member_id and l.removed_at is null
      where m.status = 'active'
        and (p_department_id is null or exists (select 1 from public.member_departments md
                                                 where md.member_id = m.member_id and md.department_id = p_department_id)))
    select b.member_id, b.display_name, b.primary_department_id, b.member_type, b.last_at,
           b.last_at < now() - interval '6 weeks',
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '6 weeks' end,
           case when b.last_at < now() - interval '6 weeks' then b.last_at + interval '8 weeks' end,
           b.ns, b.added_at is not null, b.added_at is null and b.ns >= 3, b.added_at, b.reason,
           app.can_manage_no_show_list(b.member_id)
    from base b
    where b.last_at < now() - interval '6 weeks' or b.ns >= 3 or b.added_at is not null
    order by b.last_at;
end $$;

-- app.welcome_lead, from 20261209004900_new_volunteer_welcome.sql
create or replace function app.welcome_lead()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
     and (app.member_in_group(app.current_member_id(), 'department_head', app.welcome_department())
          or app.member_in_group(app.current_member_id(), 'board')
          or app.has_capability('hr.members.manage')
          or app.has_department_capability('hr.department.members', app.welcome_department()))
$$;

-- app.welcome_reader, from 20261209004900_new_volunteer_welcome.sql
create or replace function app.welcome_reader()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.current_member_id() is not null
     and (app.is_department_member(app.current_member_id(), app.welcome_department())
          or app.member_in_group(app.current_member_id(), 'department_head', app.welcome_department())
          or app.member_in_group(app.current_member_id(), 'board')
          or app.has_capability('hr.members.read')
          or app.has_department_capability('hr.department.members', app.welcome_department()))
$$;

-- app.conduct_can_read, from 20261209005400_drive_conduct.sql
create or replace function app.conduct_can_read(p_note text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.drive_conduct_notes n where n.note_id = p_note
                    and app.conduct_shown(n.severity, n.recorded_at)
                    and (n.recorded_by_member_id = app.current_member_id() or app.can_manage_drive(n.drive_id)
                         or app.conduct_full_reader(app.current_member_id())
                         or app.department_hr_covers(n.member_id)))
$$;

-- api.conduct_notes, from 20261209005400_drive_conduct.sql
create or replace function api.conduct_notes(p_drive_id text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_hr boolean;
begin
  v_hr := app.member_has_capability(v_actor, 'hr.members.manage');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'noteId', n.note_id, 'driveId', n.drive_id, 'driveTitle', d.title, 'driveStartsAt', d.starts_at,
             'memberId', n.member_id, 'name', m.display_name, 'category', n.category, 'severity', n.severity,
             'whatHappened', n.what_happened, 'askedToLeave', n.asked_to_leave, 'holdsCertificates', n.holds_certificates,
             'status', n.status, 'recordedByName', w.display_name, 'recordedAt', n.recorded_at,
             'decideBy', case when n.status = 'awaiting_hr' then n.recorded_at + interval '7 days' end,
             'reply', n.reply, 'repliedAt', n.replied_at, 'decidedByName', h.display_name, 'decidedAt', n.decided_at,
             'decisionNote', n.decision_note, 'canDecide', (v_hr or app.department_hr_covers(n.member_id)) and n.status = 'awaiting_hr' and n.member_id <> v_actor)
           order by (n.status = 'awaiting_hr') desc, n.recorded_at desc)
      from public.drive_conduct_notes n
      join public.drives d on d.drive_id = n.drive_id
      join public.members m on m.member_id = n.member_id
      join public.members w on w.member_id = n.recorded_by_member_id
      left join public.members h on h.member_id = n.decided_by_member_id
     where (p_drive_id is null or n.drive_id = p_drive_id)
       and app.conduct_shown(n.severity, n.recorded_at)
       and n.member_id <> v_actor
       and (n.recorded_by_member_id = v_actor or app.can_manage_drive(n.drive_id) or app.conduct_full_reader(v_actor)
            or app.department_hr_covers(n.member_id))), '[]');
end $$;

-- api.decide_conduct_note, from 20261209005400_drive_conduct.sql
create or replace function api.decide_conduct_note(p_note_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v public.drive_conduct_notes; v_note text; v_title text;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.member_has_capability(v_actor, 'hr.members.manage')
                      or exists (select 1 from public.drive_conduct_notes x where x.note_id = p_note_id and app.department_hr_covers(x.member_id)),
                      'CONDUCT_NOT_AUTHORISED');
  select * into v from public.drive_conduct_notes where note_id = p_note_id for update;
  perform app.require(found, 'CONDUCT_NOTE_NOT_FOUND');
  perform app.require(v.status = 'awaiting_hr', 'CONDUCT_NOT_AWAITING_HR');
  perform app.require(v.member_id <> v_actor, 'CONDUCT_NOT_AUTHORISED');
  perform app.require(p_decision in ('upheld', 'upheld_no_action', 'not_upheld'), 'CONDUCT_DECISION_INVALID');
  v_note := app.clean_text(p_note, 4, 500, 'CONDUCT_DECISION_NOTE_REQUIRED');
  update public.drive_conduct_notes set status = p_decision, decided_by_member_id = v_actor, decided_at = now(), decision_note = v_note
   where note_id = p_note_id;
  if p_decision = 'not_upheld' then perform app.conduct_recount(v.drive_id, v.member_id); end if;
  select title into v_title from public.drives where drive_id = v.drive_id;
  perform app.audit('drives', 'drive.conduct_decided', v.member_id, p_note_id, null, v_note, jsonb_build_object('decision', p_decision));
  perform app.notify(v.member_id, 'drives', 'drive.conduct_decided', 'HR has decided on a conduct note',
                     case p_decision
                       when 'not_upheld' then 'HR did not uphold the note from "' || left(v_title, 80) || '". The drive counts again.'
                       when 'upheld_no_action' then 'HR upheld the note from "' || left(v_title, 80) || '", with no further action. The drive does not count.'
                       else 'HR upheld the note from "' || left(v_title, 80) || '". Open it to read HR''s decision.' end,
                     'conduct', p_note_id);
  return jsonb_build_object('ok', true);
end $$;

-- app.can_see_issue, from 20261203002300_io_director_rung.sql
create or replace function app.can_see_issue(p_issue text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.issues i where i.issue_id = p_issue and (
           i.raised_by_member_id = app.current_member_id()
        or app.is_department_head(i.department_id)
        or app.has_role('integrated_operations') or app.is_io_director()
        or app.is_board()
        or (i.category = 'people' and app.has_role('hr_admin'))
        or (i.category = 'people' and app.has_department_capability('hr.department.members', i.department_id))))
$$;

-- -----------------------------------------------------------------------------
-- New: the HR Lead sets which departments a member is Department HR for (owner decision 3).
-- The list given becomes the whole list: departments added are appointed, departments left out are
-- ended. An empty list ends Department HR. Like a Council appointment, the member becomes an
-- appointed member (tier cleared), and their induction reopens for the changed role; when they hold
-- no appointed role any more they return to the tier given.
-- -----------------------------------------------------------------------------
create or replace function api.hr_set_department_hr(p_member_id text, p_department_ids text[], p_reason text,
                                                    p_return_tier text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_reason text; v_member public.members;
  v_depts text[] := array(select distinct btrim(d) from unnest(coalesce(p_department_ids, '{}')) d where btrim(d) <> '' order by 1);
  v_added text[]; v_removed text[]; v_remaining int;
begin
  perform app.rate_limit('api_write', 300, interval '1 hour');
  perform app.require(app.has_role('hr_admin') and app.has_capability('hr.members.manage'), 'HR_DEPARTMENT_HR_NOT_AUTHORISED');
  perform app.require(p_member_id is distinct from v_actor, 'HR_SELF_APPOINTMENT_BLOCKED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'HR_REASON_REQUIRED');
  perform app.require(p_department_ids is not null and cardinality(v_depts) <= 10, 'HR_DEPARTMENTS_INVALID');
  perform app.require((select count(*) from public.departments where department_id = any (v_depts) and status = 'active')
                      = cardinality(v_depts), 'HR_DEPARTMENT_UNAVAILABLE');
  select * into v_member from public.members where member_id = p_member_id for update;
  perform app.require(found and v_member.status = 'active', 'HR_MEMBER_NOT_FOUND');
  perform app.require(p_return_tier is null or p_return_tier in ('tier_1', 'tier_2', 'tier_3'), 'HR_TIER_INVALID');

  select coalesce(array_agg(d order by d), '{}') into v_added from unnest(v_depts) d
   where not exists (select 1 from public.role_assignments ra where ra.member_id = p_member_id and ra.role_code = 'department_hr'
                        and ra.department_id = d and ra.revoked_at is null);
  select coalesce(array_agg(ra.department_id order by ra.department_id), '{}') into v_removed from public.role_assignments ra
   where ra.member_id = p_member_id and ra.role_code = 'department_hr' and ra.revoked_at is null and not (ra.department_id = any (v_depts));
  perform app.require(cardinality(v_added) + cardinality(v_removed) > 0, 'HR_DEPARTMENT_HR_UNCHANGED');

  insert into public.role_assignments (member_id, role_code, department_id, granted_by_member_id)
  select p_member_id, 'department_hr', d, v_actor from unnest(v_added) d;
  update public.role_assignments set revoked_at = now(), revoked_by_member_id = v_actor, revoke_reason = v_reason
   where member_id = p_member_id and role_code = 'department_hr' and revoked_at is null and department_id = any (v_removed);

  select count(*) into v_remaining
    from public.role_assignments ra join public.role_definitions rd on rd.role_code = ra.role_code
   where ra.member_id = p_member_id and ra.revoked_at is null and rd.member_type = 'appointed_role';
  if v_remaining > 0 and v_member.member_type <> 'appointed_role' then
    update public.members set member_type = 'appointed_role', tier = null, updated_at = now(), row_version = row_version + 1
     where member_id = p_member_id;
  elsif v_remaining = 0 and v_member.member_type = 'appointed_role' then
    perform app.require(p_return_tier is not null, 'HR_RETURN_TIER_REQUIRED');
    update public.members set member_type = 'regular_member', tier = p_return_tier, updated_at = now(), row_version = row_version + 1
     where member_id = p_member_id;
  end if;
  if cardinality(v_added) > 0 then
    perform app.reopen_onboarding(p_member_id, 'Your appointed role changed. Complete the induction for your updated role.');
  end if;

  perform app.audit('hr', 'hr.department_hr_changed', p_member_id, p_member_id, null, v_reason,
                    jsonb_build_object('added', v_added, 'removed', v_removed));
  perform app.notify(p_member_id, 'hr', 'hr.department_hr_changed',
                     case when cardinality(v_depts) = 0 then 'You are no longer Department HR' else 'Your Department HR role changed' end,
                     case when cardinality(v_depts) = 0 then 'HR ended your Department HR role.'
                          else 'You are now HR for ' || (select string_agg(d.name, ', ' order by d.name) from public.departments d
                                                          where d.department_id = any (v_depts)) || '.' end,
                     'profile', p_member_id, 'high');
  return jsonb_build_object('ok', true, 'added', to_jsonb(v_added), 'removed', to_jsonb(v_removed));
end $$;

-- -----------------------------------------------------------------------------
-- New: HR coverage. Every active department with its Department HR, for the HR Lead and the Council
-- (HR Director KPI: every department has an assigned HR member; a gap is filled within 2 weeks).
-- gapSince is when the department last lost its Department HR, or null if it never had one.
-- -----------------------------------------------------------------------------
create or replace function api.hr_coverage()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_member();
  perform app.require(app.has_capability('hr.members.read') or app.has_capability('admin.members.read'), 'HR_NOT_AUTHORISED');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'departmentId', d.department_id, 'name', d.name,
             'hr', coalesce((select jsonb_agg(jsonb_build_object('memberId', m.member_id, 'name', m.display_name, 'since', ra.granted_at)
                                              order by m.display_name)
                               from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
                              where ra.department_id = d.department_id and ra.role_code = 'department_hr' and ra.revoked_at is null), '[]'::jsonb),
             'gapSince', case when not exists (select 1 from public.role_assignments ra join public.members m on m.member_id = ra.member_id
                                                 and m.status = 'active'
                                                where ra.department_id = d.department_id and ra.role_code = 'department_hr' and ra.revoked_at is null)
                              then (select max(ra.revoked_at) from public.role_assignments ra
                                     where ra.department_id = d.department_id and ra.role_code = 'department_hr') end)
           order by dv.sort_order, d.sort_order, d.name)
      from public.departments d join public.divisions dv on dv.division_id = d.division_id
     where d.status = 'active'), '[]'::jsonb);
end $$;

revoke all on function api.hr_set_department_hr(text, text[], text, text), api.hr_coverage() from public, anon;
grant execute on function api.hr_set_department_hr(text, text[], text, text), api.hr_coverage() to authenticated;
