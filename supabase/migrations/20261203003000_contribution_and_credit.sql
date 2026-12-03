-- =============================================================================
-- Migration 3000: contribution and credit (rework Phase 5).
--
--  - Credited approvals: when a reviewer approves work, the member's notice names the
--    reviewer, the task's reference and title, and carries the reviewer's note (an optional
--    thank-you). The review rules are unchanged from migration 0400.
--  - api.my_contribution(): the member's own record, for the My contribution page and the
--    "This month" block on Home. Totals, the last 12 months month by month (approved tasks,
--    approved volunteering hours, drives attended), milestones reached and the next one,
--    certificates, and the last approvals of their work with who approved them.
--    Only ever the caller's own record (decision R5: no ranking, no one else's totals).
-- =============================================================================

create or replace function api.review_work_submission(p_submission_id uuid, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_s public.work_submissions; v_a public.work_assignments;
  v_note text := app.clean_text(p_note, 0, 1000, 'REVIEW_NOTE_TOO_LONG'); v_next text; v_reviewer text;
begin
  perform app.require(p_decision in ('approve', 'request_changes'), 'INVALID_REVIEW_DECISION');
  perform app.require(p_decision = 'approve' or length(v_note) >= 5, 'REVIEW_NOTE_REQUIRED');
  select * into v_s from public.work_submissions where submission_id = p_submission_id for update;
  perform app.require(found, 'WORK_REVIEW_ITEM_NOT_FOUND');
  select * into v_a from public.work_assignments where assignment_id = v_s.assignment_id for update;
  perform app.require(app.has_department_capability('work.review.department', v_a.department_id)
                      or app.has_capability('work.review.all'), 'DEPARTMENT_ACTION_NOT_AUTHORISED');
  perform app.require(v_a.member_id <> v_actor, 'SELF_REVIEW_NOT_ALLOWED');
  perform app.require(v_s.review_status = 'pending_review' and v_a.status = 'submitted', 'WORK_SUBMISSION_NOT_CURRENT');
  v_next := case p_decision when 'approve' then 'approved' else 'changes_requested' end;
  update public.work_submissions set review_status = v_next, reviewed_by_member_id = v_actor, reviewed_at = now(),
         review_note = nullif(v_note, '') where submission_id = p_submission_id;
  update public.work_assignments set status = v_next, updated_at = now() where assignment_id = v_a.assignment_id;
  perform app.audit('work', 'work.' || v_next, v_a.member_id, v_a.assignment_id, v_a.department_id, nullif(v_note, ''));
  select display_name into v_reviewer from public.members where member_id = v_actor;
  if v_next = 'approved' then
    perform app.notify(v_a.member_id, 'work', 'work.approved', v_a.ref || ' approved: ' || v_a.title,
                       v_reviewer || ' approved your work' || case when v_note <> '' then ': “' || v_note || '”' else '.' end,
                       'work', v_a.assignment_id, 'normal');
  else
    perform app.notify(v_a.member_id, 'work', 'work.changes_requested', v_a.ref || ': changes requested',
                       v_reviewer || ' asked for changes. Open My work to see the note.', 'work', v_a.assignment_id, 'high');
  end if;
  return jsonb_build_object('ok', true, 'status', v_next);
end $$;

create or replace function api.my_contribution()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me text := app.require_member();
  v_first date := (date_trunc('month', current_date) - interval '11 months')::date;
  v_months jsonb; v_totals jsonb; v_milestones jsonb; v_next jsonb; v_certs jsonb; v_credits jsonb; v_hours numeric;
begin
  -- Total hours as the volunteering ledger counts them (live plus an approved legacy claim).
  select coalesce(l.total_approved_hours, 0) into v_hours from public.volunteering_ledgers l where l.member_id = v_me;
  v_hours := coalesce(v_hours, 0);

  select jsonb_agg(jsonb_build_object(
           'month', to_char(m, 'YYYY-MM'),
           'tasks', (select count(*) from public.work_submissions s
                      where s.member_id = v_me and s.review_status = 'approved'
                        and s.reviewed_at >= m and s.reviewed_at < m + interval '1 month'),
           'hours', (select coalesce(sum(e.approved_hours), 0) from public.volunteering_entries e
                      where e.member_id = v_me and e.status in ('approved', 'adjusted')
                        and e.activity_date >= m and e.activity_date < m + interval '1 month'),
           'drives', (select count(*) from public.drive_attendance a
                       where a.member_id = v_me and a.outcome = 'counted'
                         and a.arrived_at >= m and a.arrived_at < m + interval '1 month'))
         order by m)
    into v_months
    from generate_series(v_first, date_trunc('month', current_date)::date, interval '1 month') m;

  select jsonb_build_object(
           'tasks', (select count(*) from public.work_submissions s where s.member_id = v_me and s.review_status = 'approved'),
           'hours', v_hours,
           'drives', (select count(*) from public.drive_attendance a where a.member_id = v_me and a.outcome = 'counted'),
           'milestones', (select count(*) from public.volunteering_milestone_events me where me.member_id = v_me),
           'certificates', (select count(*) from public.volunteering_certificate_requests c where c.member_id = v_me and c.status = 'dispatched'))
    into v_totals;

  select coalesce(jsonb_agg(jsonb_build_object('level', ms.level, 'title', ms.title, 'hours', ms.hours, 'reachedAt', me.created_at)
                            order by ms.level), '[]')
    into v_milestones
    from public.volunteering_milestone_events me join public.volunteering_milestones ms on ms.level = me.level
   where me.member_id = v_me;

  select jsonb_build_object('level', ms.level, 'title', ms.title, 'hours', ms.hours) into v_next
    from public.volunteering_milestones ms
   where not exists (select 1 from public.volunteering_milestone_events me where me.member_id = v_me and me.level = ms.level)
   order by ms.level limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('level', c.level, 'title', c.certificate_title, 'status', c.status,
                                               'requestedAt', c.requested_at, 'dispatchedAt', c.dispatched_at)
                            order by c.requested_at desc), '[]')
    into v_certs
    from public.volunteering_certificate_requests c where c.member_id = v_me and c.status <> 'voided';

  select coalesce(jsonb_agg(x.j order by x.at desc), '[]') into v_credits from (
    select s.reviewed_at as at, jsonb_build_object(
             'ref', a.ref, 'assignmentId', a.assignment_id, 'title', a.title, 'departmentId', a.department_id,
             'approvedAt', s.reviewed_at, 'reviewer', r.display_name, 'note', s.review_note) as j
      from public.work_submissions s
      join public.work_assignments a on a.assignment_id = s.assignment_id
      left join public.members r on r.member_id = s.reviewed_by_member_id
     where s.member_id = v_me and s.review_status = 'approved'
     order by s.reviewed_at desc limit 10) x;

  return jsonb_build_object('totals', v_totals, 'months', coalesce(v_months, '[]'), 'milestones', v_milestones,
                            'nextMilestone', v_next, 'certificates', v_certs, 'credits', v_credits);
end $$;

revoke all on function api.my_contribution() from public, anon;
grant execute on function api.my_contribution() to authenticated;
revoke all on function api.review_work_submission(uuid, text, text) from public, anon;
grant execute on function api.review_work_submission(uuid, text, text) to authenticated;
