-- =============================================================================
-- Migration 0600: small-Council appointment rule (owner decision D8 = option b)
--
-- Problem: the policy requires at least 2 approvals for Council appointments,
-- and neither the requester nor the target may approve. With only 2 councillors
-- a 3rd could therefore never be appointed.
--
-- Rule: while the Council has FEWER THAN 3 active voting members, APPOINTING a
-- Council-level role (executive_council / managing_trustee) needs 1 approval
-- from a councillor other than the requester. As soon as the Council has 3 or
-- more voters, the policy's normal threshold applies again automatically. The
-- size is measured when each approval is recorded, so a request raised while
-- the Council was small follows the normal threshold if the Council has grown.
--
-- Unchanged: the policy table still stores a minimum of 2; trustee sign-off
-- (if the policy requires it) still applies; revocations use the normal threshold.
-- =============================================================================
create or replace function api.council_review_appointment(p_request_id text, p_decision text, p_note text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_r public.appointment_requests; v_note text; v_valid int;
  v_council_size int; v_is_council_role boolean; v_required int; v_small_council boolean;
begin
  perform app.require(app.is_council_voter(), 'EXEC_COUNCIL_VOTE_NOT_AUTHORISED');
  perform app.require(p_decision in ('approve', 'reject'), 'EXEC_DECISION_INVALID');
  v_note := app.clean_text(p_note, 10, 1000, 'EXEC_REVIEW_NOTE_REQUIRED');
  select * into v_r from public.appointment_requests where request_id = p_request_id for update;
  perform app.require(found and v_r.status = 'pending_approval', 'EXEC_APPOINTMENT_NOT_PENDING');
  perform app.require(v_actor not in (v_r.requested_by_member_id, v_r.target_member_id), 'EXEC_SELF_REVIEW_BLOCKED');

  if p_decision = 'reject' then
    update public.appointment_requests set status = 'rejected', decided_by_member_id = v_actor, decided_at = now(),
           decision_note = v_note, updated_at = now() where request_id = p_request_id;
    perform app.audit('executive_council', 'executive.appointment_rejected', v_r.target_member_id, p_request_id, null, v_note);
    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;

  -- Effective threshold (D8 option b).
  select count(*) into v_council_size from app.council_member_ids();
  select is_council_role into v_is_council_role from public.role_definitions where role_code = v_r.role_code;
  v_small_council := v_r.action = 'appoint' and coalesce(v_is_council_role, false) and v_council_size < 3;
  v_required := case when v_small_council then 1 else v_r.required_approvals end;

  insert into public.appointment_approvals (request_id, member_id, note) values (p_request_id, v_actor, v_note);  -- PK blocks duplicates
  select count(*) into v_valid from public.appointment_approvals a
   where a.request_id = p_request_id and a.member_id in (select app.council_member_ids());
  perform app.audit('executive_council', 'executive.appointment_approval_recorded', v_r.target_member_id, p_request_id, null, v_note,
                    jsonb_build_object('approvals', v_valid, 'policyRequired', v_r.required_approvals, 'effectiveRequired', v_required,
                                       'councilSize', v_council_size, 'smallCouncilRule', v_small_council));
  if v_valid >= v_required then
    if v_r.trustee_signoff_required then
      update public.appointment_requests set status = 'awaiting_trustee_signoff', updated_at = now() where request_id = p_request_id;
      return jsonb_build_object('ok', true, 'status', 'awaiting_trustee_signoff');
    end if;
    perform app.apply_appointment(p_request_id);
    return jsonb_build_object('ok', true, 'status', 'applied', 'smallCouncilRule', v_small_council);
  end if;
  return jsonb_build_object('ok', true, 'status', 'pending_approval', 'approvals', v_valid, 'required', v_required);
end $$;

revoke all on function api.council_review_appointment(text, text, text) from public, anon;
grant execute on function api.council_review_appointment(text, text, text) to authenticated;
