-- =============================================================================
-- Migration 0900: Integrated Operations snapshot and System Health report.
-- Both are READ-ONLY: they change nothing and return no emails or task text.
--
-- Ported from the Apps Script build (snapshot 2026-12-02):
--   IntegratedOperations.gs  apiGetIntegratedOperations, aggregateIntegratedOperations_,
--                            buildIntegratedOperationsSignals_
--   SystemHealth.gs          apiGetSystemIntegrityReport
--
-- Differences (PARITY.md):
--   * Operations: every assignment is counted (the old 500-record cap and its
--     "truncated" warning are gone). An item's completion time is its approving
--     review; due dates stay due until 23:59:59 IST, as before.
--   * System Health: the old checks compared three Firestore collections (members,
--     memberAccess, uidMappings) that do not exist here. Several of those failures are
--     now impossible by database constraint (one account per member, invited = unlinked,
--     active = linked). The report keeps the same shape and severity scheme and runs the
--     checks that still mean something in this model (listed in app.system_health_issues).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Integrated Operations
-- -----------------------------------------------------------------------------

-- The work items the snapshot counts: every open item, plus items approved inside the
-- window (p_cutoff null = all time). No member IDs or task text leave this function.
create or replace function app.operations_items(p_cutoff timestamptz)
returns table (department_id text, status text, priority text, due_at timestamptz, completed_at timestamptz,
               is_active boolean, completed_in_window boolean, known_department boolean)
language sql stable security definer set search_path = '' as $$
  select * from (
    select a.department_id, a.status, a.priority,
           -- date-only deadlines remain due through the end of that day in India
           case when a.due_date is not null then (a.due_date::text || ' 23:59:59+05:30')::timestamptz end as due_at,
           coalesce((select max(s.reviewed_at) from public.work_submissions s
                      where s.assignment_id = a.assignment_id and s.review_status = 'approved'), a.updated_at) as completed_at,
           a.status in ('assigned', 'in_progress', 'submitted', 'changes_requested') as is_active,
           a.status = 'approved' and (p_cutoff is null
             or coalesce((select max(s.reviewed_at) from public.work_submissions s
                           where s.assignment_id = a.assignment_id and s.review_status = 'approved'), a.updated_at) >= p_cutoff) as completed_in_window,
           exists (select 1 from public.departments d where d.department_id = a.department_id and d.status = 'active') as known_department
    from public.work_assignments a) x
  where x.is_active or x.completed_in_window
$$;
revoke all on function app.operations_items(timestamptz) from public, anon, authenticated;

create or replace function api.integrated_operations_snapshot(p_window_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := app.require_member();
  v_window int := case when p_window_days in (30, 90, 365, 0) then p_window_days else 30 end;
  v_now timestamptz := now();
  v_cutoff timestamptz := case when v_window > 0 then now() - make_interval(days => v_window) end;  -- 0 = all time
  v_totals record; v_departments jsonb; v_signals jsonb := '[]'::jsonb; v_dept jsonb; v_top jsonb;
begin
  -- hasIntegratedOperationsAccess_: an appointed IO or Council member with BOTH analytics capabilities.
  perform app.require(
    (select member_type = 'appointed_role' from public.members where member_id = v_actor)
    and (app.has_role('integrated_operations') or app.has_role('executive_council'))
    and app.has_capability('operations.read.all') and app.has_capability('operations.analytics.read'),
    'INTEGRATED_OPERATIONS_NOT_AUTHORISED');

  select count(*) filter (where is_active) as active_items,
         count(*) filter (where is_active and status = 'submitted') as awaiting_review,
         count(*) filter (where is_active and due_at < v_now) as overdue,
         count(*) filter (where is_active and priority in ('high', 'urgent')) as high_priority,
         count(*) filter (where completed_in_window) as completed,
         count(*) filter (where completed_in_window and known_department and completed_at <= due_at) as on_time,
         count(*) as tracked,
         count(*) filter (where not known_department) as unassigned
    into v_totals from app.operations_items(v_cutoff);

  -- Per active department, ordered as the old build: overdue, then review queue, then load, then name.
  select coalesce(jsonb_agg(r order by (r ->> 'overdue')::int desc, (r ->> 'awaitingReview')::int desc,
                            (r ->> 'activeItems')::int desc, r ->> 'name'), '[]'::jsonb)
    into v_departments
  from (
    select jsonb_build_object(
      'id', d.department_id, 'name', d.name, 'divisionId', d.division_id,
      'divisionName', coalesce(dv.name, d.division_id),
      'activeItems', count(i.*) filter (where i.is_active),
      'assigned', count(i.*) filter (where i.is_active and i.status = 'assigned'),
      'inProgress', count(i.*) filter (where i.is_active and i.status = 'in_progress'),
      'awaitingReview', count(i.*) filter (where i.is_active and i.status = 'submitted'),
      'changesRequested', count(i.*) filter (where i.is_active and i.status = 'changes_requested'),
      'overdue', count(i.*) filter (where i.is_active and i.due_at < v_now),
      'highPriority', count(i.*) filter (where i.is_active and i.priority in ('high', 'urgent')),
      'completedInWindow', count(i.*) filter (where i.completed_in_window),
      'onTimeCompleted', count(i.*) filter (where i.completed_in_window and i.completed_at <= i.due_at),
      'totalTracked', count(i.*),
      'deliveryRate', case when count(i.*) > 0
                           then round(count(i.*) filter (where i.completed_in_window) * 100.0 / count(i.*))::int else 0 end) r
    from public.departments d
    left join public.divisions dv on dv.division_id = d.division_id
    left join app.operations_items(v_cutoff) i on i.department_id = d.department_id
    where d.status = 'active'
    group by d.department_id, d.name, d.division_id, dv.name) t;

  -- buildIntegratedOperationsSignals_
  if v_totals.overdue > 0 then
    v_signals := v_signals || jsonb_build_object('severity', case when v_totals.overdue >= 6 then 'high' else 'attention' end,
      'title', 'Overdue work needs attention',
      'description', v_totals.overdue || ' open work item(s) are past their recorded deadline. Review department capacity and dependencies.');
  end if;
  for v_dept in select e from jsonb_array_elements(v_departments) e loop
    if (v_dept ->> 'awaitingReview')::int >= 3 then
      v_signals := v_signals || jsonb_build_object('severity', 'attention', 'title', 'Submission review queue',
        'description', (v_dept ->> 'name') || ' has ' || (v_dept ->> 'awaitingReview') || ' submissions waiting for review.');
    end if;
  end loop;
  if v_totals.active_items > 0 then
    select e into v_top from jsonb_array_elements(v_departments) with ordinality as t(e, n)
     order by (e ->> 'activeItems')::int desc, n limit 1;
    if (v_top ->> 'activeItems')::int >= 3 and (v_top ->> 'activeItems')::numeric / v_totals.active_items >= 0.5 then
      v_signals := v_signals || jsonb_build_object('severity', 'info', 'title', 'Workload concentration',
        'description', (v_top ->> 'name') || ' currently holds ' || round((v_top ->> 'activeItems')::numeric / v_totals.active_items * 100)
                       || '% of tracked open work. Check whether cross-department support is appropriate.');
    end if;
  end if;
  if v_totals.tracked = 0 then
    v_signals := v_signals || jsonb_build_object('severity', 'info', 'title', 'No work activity recorded yet',
      'description', 'Operational insights will appear when departments begin using My Work and submitting assignments.');
  end if;
  if jsonb_array_length(v_signals) = 0 then
    v_signals := jsonb_build_array(jsonb_build_object('severity', 'good', 'title', 'No immediate bottleneck detected',
      'description', 'The current work snapshot has no overdue items or large submission review queues.'));
  end if;

  return jsonb_build_object(
    'ok', true,
    'windowDays', v_window,
    'serverTime', v_now,
    'summary', jsonb_build_object(
      'activeItems', v_totals.active_items, 'awaitingReview', v_totals.awaiting_review, 'overdue', v_totals.overdue,
      'highPriority', v_totals.high_priority, 'completedInWindow', v_totals.completed, 'onTimeCompleted', v_totals.on_time,
      'totalTracked', v_totals.tracked,
      'deliveryRate', case when v_totals.tracked > 0 then round(v_totals.completed * 100.0 / v_totals.tracked)::int else 0 end,
      'departmentsWithWork', (select count(*) from jsonb_array_elements(v_departments) e where (e ->> 'totalTracked')::int > 0),
      'unassignedDepartment', v_totals.unassigned),
    'departments', v_departments,
    'signals', (select jsonb_agg(e) from (select e from jsonb_array_elements(v_signals) with ordinality t(e, n) order by n limit 12) s),
    'dataNote', 'This snapshot includes every work assignment. Member identities, private task descriptions and HR records are not exposed here.');
end $$;

-- -----------------------------------------------------------------------------
-- System Health (identity and access integrity)
-- -----------------------------------------------------------------------------
-- One row per problem found: (code, severity, member_id). Diagnostic only.
create or replace function app.system_health_issues()
returns table (code text, severity text, member_id text) language sql stable security definer set search_path = '' as $$
  -- A member who has left "invited" must be linked to a Google account (old: LINKED_MEMBER_MISSING_UID).
  select 'LINKED_MEMBER_MISSING_UID', 'critical', m.member_id from public.members m
   where m.status <> 'invited' and m.auth_user_id is null
  union all
  -- Invited members must not be linked yet (old: INVITED_MEMBER_HAS_UID; also a DB constraint).
  select 'INVITED_MEMBER_HAS_UID', 'warning', m.member_id from public.members m
   where m.status = 'invited' and m.auth_user_id is not null
  union all
  -- The Google account's email must match the member record (old: UID_MAPPING_EMAIL_MISMATCH).
  select 'AUTH_EMAIL_MISMATCH', 'critical', m.member_id from public.members m join auth.users u on u.id = m.auth_user_id
   where lower(coalesce(u.email, '')) <> m.email_lower
  union all
  -- Every linked member needs the base member role (old: MEMBER_ACCESS_MISSING).
  select 'MEMBER_ROLES_MISSING', 'critical', m.member_id from public.members m
   where m.status = 'active' and not exists (select 1 from public.role_assignments ra
                                              where ra.member_id = m.member_id and ra.role_code = 'regular_member' and ra.revoked_at is null)
  union all
  -- member_type must agree with the roles held (old: MEMBER_ACCESS_ACTIVE_MISMATCH, by analogy).
  select 'APPOINTED_MEMBER_WITHOUT_ROLE', 'warning', m.member_id from public.members m
   where m.status = 'active' and m.member_type = 'appointed_role'
     and not exists (select 1 from public.role_assignments ra join public.role_definitions rd on rd.role_code = ra.role_code
                      where ra.member_id = m.member_id and ra.revoked_at is null and rd.member_type = 'appointed_role')
  union all
  select 'REGULAR_MEMBER_HOLDS_APPOINTED_ROLE', 'warning', m.member_id from public.members m
   where m.status = 'active' and m.member_type = 'regular_member'
     and exists (select 1 from public.role_assignments ra join public.role_definitions rd on rd.role_code = ra.role_code
                  where ra.member_id = m.member_id and ra.revoked_at is null and rd.member_type = 'appointed_role')
  union all
  -- Department data that no longer lines up.
  select 'PRIMARY_DEPARTMENT_NOT_ASSIGNED', 'warning', m.member_id from public.members m
   where m.primary_department_id is not null and m.status = 'active'
     and not exists (select 1 from public.member_departments md where md.member_id = m.member_id and md.department_id = m.primary_department_id)
  union all
  select 'REGULAR_MEMBER_WITHOUT_DEPARTMENT', 'warning', m.member_id from public.members m
   where m.status = 'active' and m.member_type = 'regular_member'
     and not exists (select 1 from public.member_departments md where md.member_id = m.member_id)
  union all
  select 'ROLE_ON_INACTIVE_DEPARTMENT', 'warning', ra.member_id from public.role_assignments ra
   join public.departments d on d.department_id = ra.department_id
   where ra.revoked_at is null and d.status <> 'active'
  union all
  -- Invitations past their expiry that were never claimed (housekeeping).
  select 'INVITATION_EXPIRED_UNCLAIMED', 'warning', i.member_id from public.member_invitations i
   where i.status = 'invited' and i.expires_at <= now()
$$;

create or replace function api.system_integrity_report()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_categories jsonb; v_count int; v_critical int;
begin
  -- executiveCouncilRequireRead_: an appointed Council member or Managing Trustee with admin.members.read.
  perform app.require((select member_type = 'appointed_role' from public.members where member_id = v_actor)
                      and app.can_read_council(), 'EXEC_NOT_AUTHORISED');
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'severity', severity, 'count', n, 'sampleMemberIds', samples) order by code), '[]'::jsonb),
         coalesce(sum(n), 0), coalesce(sum(n) filter (where severity = 'critical'), 0)
    into v_categories, v_count, v_critical
  from (select code, min(severity) as severity, count(*)::int as n,
               to_jsonb((array_agg(distinct member_id) filter (where member_id is not null))[1:8]) as samples
          from app.system_health_issues() group by code) c;
  return jsonb_build_object('ok', true, 'report', jsonb_build_object(
    'version', '2.0', 'generatedAt', now(), 'readOnly', true,
    'status', case when v_count > 0 then 'attention_required' else 'healthy' end,
    'scan', jsonb_build_object('complete', true,
      'memberRecords', (select count(*) from public.members),
      'linkedAccounts', (select count(*) from public.members where auth_user_id is not null),
      'roleAssignments', (select count(*) from public.role_assignments where revoked_at is null)),
    'summary', jsonb_build_object('issueCategories', jsonb_array_length(v_categories), 'issueCount', v_count, 'criticalCount', v_critical),
    'issues', v_categories,
    'notes', jsonb_build_array(
      'This report is diagnostic only. It does not change any record.',
      'Invited members without a linked Google account are expected and are not reported as errors.',
      'Every member record is scanned; there is no row limit.')));
end $$;

revoke all on function api.integrated_operations_snapshot(int) from public, anon;
grant execute on function api.integrated_operations_snapshot(int) to authenticated;
revoke all on function api.system_integrity_report() from public, anon;
grant execute on function api.system_integrity_report() to authenticated;
revoke all on function app.system_health_issues() from public, anon, authenticated;
