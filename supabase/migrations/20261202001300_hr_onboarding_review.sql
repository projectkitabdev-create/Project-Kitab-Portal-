-- =============================================================================
-- Migration 1300: HR review of a member's completed onboarding.
-- Ported from HR.gs apiHRReviewOnboarding (and hasHRCapability_): same rules and codes.
--   * HR or Executive Council (appointed) with hr.onboarding.review; never your own run.
--   * Only when every required step is done and the run is awaiting review.
--   * Approve → run completed/approved. Request changes (10+ character note) →
--     review 'changes_requested'; the member re-ticks a step to resubmit.
--   * A review record, an audit entry and a notification to the member.
-- =============================================================================
create or replace function api.hr_review_onboarding(p_member_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_decision text := lower(coalesce(p_decision, '')); v_note text;
  v_member public.members; v_run public.onboarding_runs; v_counts record; v_approved boolean;
begin
  perform app.require((select member_type = 'appointed_role' from public.members where member_id = v_actor)
                      and (app.has_role('hr_admin') or app.has_role('executive_council'))
                      and app.has_capability('hr.onboarding.review'), 'HR_NOT_AUTHORISED');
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

revoke all on function api.hr_review_onboarding(text, text, text) from public, anon;
grant execute on function api.hr_review_onboarding(text, text, text) to authenticated;
