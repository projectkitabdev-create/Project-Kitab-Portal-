-- =============================================================================
-- Appoint members who have been invited but have not signed in yet.
--
-- Before: api.council_request_appointment and app.apply_appointment required the
-- target to be 'active', so the Executive Council could only give someone a role
-- (Department Manager, Department Director, Integrated Operations, ...) after that
-- person had signed in for the first time.
--
-- Now: the Council can raise the same appointment request for a member whose
-- invitation is still open. The approval rules do not change (a different Council
-- voter approves; Trustee sign-off where the policy asks for it). Once applied,
-- the role is on the member's record and takes effect the moment they sign in.
--
--   * Only an OPEN invitation counts (status 'invited' and not expired).
--   * An invited Council appointee does not vote or count toward the Council size
--     until they sign in: app.council_member_ids() and app.is_council_voter() only
--     count 'active' members, unchanged.
--   * api.claim_invitation keeps the appointment: the member signs in as an
--     appointed role (no tier) instead of the invitation's regular-member tier.
--   * Cancelling an invitation now also ends any roles given to that person and
--     withdraws their pending appointment requests, so nothing is left hanging.
-- =============================================================================

-- True when the member has an open (claimable) invitation.
create or replace function app.has_open_invitation(p_member text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_invitations i
                 where i.member_id = p_member and i.status = 'invited' and i.expires_at > now())
$$;
revoke all on function app.has_open_invitation(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Request: same as before, except an invited member with an open invitation
-- is a valid target.
-- ---------------------------------------------------------------------------
create or replace function api.council_request_appointment(
  p_action text, p_target text, p_role_code text, p_department_ids text[], p_reason text, p_return_tier text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor text := app.require_member(); v_policy public.governance_policies; v_reason text;
  v_scope text; v_is_council_role boolean; v_required int; v_id text; v_target public.members;
begin
  perform app.require(app.can_read_council() and app.has_capability('admin.members.manage'), 'EXEC_MANAGE_NOT_AUTHORISED');
  perform app.require(p_action in ('appoint', 'revoke'), 'EXEC_ACTION_INVALID');
  perform app.require(p_target <> v_actor, 'EXEC_SELF_APPOINTMENT_BLOCKED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'EXEC_REASON_REQUIRED');
  v_policy := app.current_policy();
  perform app.require(v_policy.version is not null, 'EXEC_POLICY_NOT_CONFIGURED');
  select scope_kind, is_council_role into v_scope, v_is_council_role
    from public.role_definitions where role_code = p_role_code and member_type = 'appointed_role';
  perform app.require(v_scope is not null, 'EXEC_ROLE_INVALID');
  select * into v_target from public.members where member_id = p_target;
  perform app.require(found and (v_target.status = 'active'
                                 or (v_target.status = 'invited' and v_target.auth_user_id is null and app.has_open_invitation(p_target))),
                      'EXEC_TARGET_MEMBER_UNAVAILABLE');
  -- Appointing a department role needs 1-10 departments; a revocation with no list ends ALL departments.
  perform app.require(v_scope = 'organisation' or p_action = 'revoke'
                      or cardinality(coalesce(p_department_ids, '{}')) between 1 and 10, 'EXEC_DEPARTMENT_SCOPE_REQUIRED');
  perform app.require(cardinality(coalesce(p_department_ids, '{}')) <= 10, 'EXEC_DEPARTMENTS_INVALID');
  perform app.require((select count(*) from public.departments where department_id = any (coalesce(p_department_ids, '{}')) and status = 'active')
                      = cardinality(coalesce(p_department_ids, '{}')), 'EXEC_DEPARTMENT_UNAVAILABLE');
  if p_action = 'revoke' then
    perform app.require(exists (select 1 from public.role_assignments where member_id = p_target and role_code = p_role_code and revoked_at is null),
                        'EXEC_ROLE_NOT_ASSIGNED');
  end if;
  v_required := case when v_is_council_role then v_policy.council_appointment_approvals_required else v_policy.appointment_approvals_required end;

  insert into public.appointment_requests (action, target_member_id, role_code, department_ids, return_tier, policy_version,
                                           required_approvals, trustee_signoff_required, requested_by_member_id, reason)
  values (p_action, p_target, p_role_code, coalesce(p_department_ids, '{}'), p_return_tier, v_policy.version, v_required,
          p_role_code = 'executive_council' and v_policy.founder_signoff_council_appointments, v_actor, v_reason)
  returning request_id into v_id;
  perform app.audit('executive_council', 'executive.appointment_' || p_action || '_requested', p_target, v_id, null, v_reason,
                    jsonb_build_object('roleCode', p_role_code, 'targetInvited', v_target.status = 'invited'));
  perform app.notify(c, 'executive', 'executive.appointment_pending', 'Appointment request requires Council review',
                     'A role ' || p_action || ' request is awaiting Council review.', 'executive', v_id, 'high')
  from app.council_member_ids() c where c <> v_actor;
  return jsonb_build_object('ok', true, 'requestId', v_id, 'requiredApprovals', v_required);
end $$;

-- ---------------------------------------------------------------------------
-- Apply: same as before, except an invited member with an open invitation can
-- receive (or lose) the role. Their onboarding run does not exist yet, so the
-- reopen is a no-op for them; the notification waits in their inbox.
-- ---------------------------------------------------------------------------
create or replace function app.apply_appointment(p_request text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_r public.appointment_requests; v_member public.members; v_scope text; v_remaining int;
begin
  select * into v_r from public.appointment_requests where request_id = p_request for update;
  select * into v_member from public.members where member_id = v_r.target_member_id for update;
  perform app.require(v_member.status = 'active'
                      or (v_member.status = 'invited' and v_member.auth_user_id is null and app.has_open_invitation(v_member.member_id)),
                      'EXEC_TARGET_MEMBER_CHANGED');
  select scope_kind into v_scope from public.role_definitions where role_code = v_r.role_code;

  if v_r.action = 'appoint' then
    if v_scope = 'department' then
      insert into public.role_assignments (member_id, role_code, department_id, granted_by_member_id, source_request_id)
      select v_r.target_member_id, v_r.role_code, d, app.current_member_id(), v_r.request_id
      from unnest(v_r.department_ids) d
      on conflict do nothing;
    else
      insert into public.role_assignments (member_id, role_code, granted_by_member_id, source_request_id)
      values (v_r.target_member_id, v_r.role_code, app.current_member_id(), v_r.request_id)
      on conflict do nothing;
    end if;
    -- regular_member role is KEPT so self-service capabilities continue (D4).
    update public.members set member_type = 'appointed_role', tier = null, updated_at = now(), row_version = row_version + 1
     where member_id = v_r.target_member_id;
  else
    update public.role_assignments
       set revoked_at = now(), revoked_by_member_id = app.current_member_id(), revoke_reason = v_r.reason
     where member_id = v_r.target_member_id and role_code = v_r.role_code and revoked_at is null
       and (cardinality(v_r.department_ids) = 0 or department_id = any (v_r.department_ids));
    select count(*) into v_remaining
      from public.role_assignments ra join public.role_definitions rd on rd.role_code = ra.role_code
     where ra.member_id = v_r.target_member_id and ra.revoked_at is null and rd.member_type = 'appointed_role';
    if v_remaining = 0 then
      perform app.require(v_r.return_tier is not null, 'EXEC_RETURN_TIER_REQUIRED');
      update public.members set member_type = 'regular_member', tier = v_r.return_tier, updated_at = now(),
             row_version = row_version + 1 where member_id = v_r.target_member_id;
    end if;
  end if;
  perform app.reopen_onboarding(v_r.target_member_id, 'Your appointed role changed. Complete the induction for your updated role.');
  update public.appointment_requests set status = 'applied', decided_by_member_id = app.current_member_id(), decided_at = now(),
         updated_at = now() where request_id = p_request;
  perform app.audit('executive_council', 'executive.appointment_' || v_r.action || '_applied', v_r.target_member_id, p_request, null,
                    v_r.reason, jsonb_build_object('roleCode', v_r.role_code, 'departmentIds', v_r.department_ids,
                                                   'targetInvited', v_member.status = 'invited'));
  perform app.notify(v_r.target_member_id, 'executive', 'executive.appointment_applied',
                     case when v_r.action = 'appoint' then 'Organisational appointment completed' else 'An appointed role was ended' end,
                     'Your appointed-role access was updated after Executive Council approval.', 'profile', p_request, 'high');
end $$;
revoke execute on function app.apply_appointment(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- First sign-in: unchanged, except a member the Council appointed while invited
-- signs in as an appointed role and keeps those roles.
-- ---------------------------------------------------------------------------
create or replace function api.claim_invitation()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_user record;
  v_inv public.member_invitations;
  v_member public.members;
  v_appointed boolean;
begin
  perform app.require(v_uid is not null, 'NOT_SIGNED_IN');
  select * into v_member from public.members where auth_user_id = v_uid;
  if found then
    return jsonb_build_object('ok', true, 'linked', false, 'status', v_member.status);
  end if;

  select u.email, u.email_confirmed_at, coalesce(u.raw_app_meta_data ->> 'provider', '') as provider
    into v_user from auth.users u where u.id = v_uid;
  perform app.require(v_user.email_confirmed_at is not null and v_user.provider = 'google', 'GOOGLE_VERIFIED_EMAIL_REQUIRED');

  select * into v_inv from public.member_invitations
   where email_lower = lower(v_user.email) and status = 'invited'
   for update;
  if not found or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'NOT_PROVISIONED');
  end if;

  select * into v_member from public.members where member_id = v_inv.member_id for update;
  -- Roles the Council gave while the invitation was open.
  v_appointed := exists (select 1 from public.role_assignments ra join public.role_definitions rd on rd.role_code = ra.role_code
                         where ra.member_id = v_member.member_id and ra.revoked_at is null and rd.member_type = 'appointed_role');
  perform app.require(v_member.status = 'invited' and v_member.auth_user_id is null
                      and v_member.email_lower = v_inv.email_lower
                      and (v_member.member_type = v_inv.member_type or v_appointed or v_member.member_type = 'regular_member'),
                      'INVITATION_PROFILE_INVALID');
  perform app.require(not exists (
    select 1 from public.departments d where d.department_id = any (v_inv.department_ids) and d.status <> 'active'),
    'INVITATION_DEPARTMENT_UNAVAILABLE');

  update public.members
     set auth_user_id = v_uid, status = 'active',
         member_type = case when v_appointed then 'appointed_role' else v_inv.member_type end,
         -- A tier chosen by the Council when it ended an appointment wins over the invitation's.
         tier = case when v_appointed then null else coalesce(v_member.tier, v_inv.tier) end,
         primary_department_id = v_inv.primary_department_id,
         linked_at = now(), updated_at = now(), row_version = row_version + 1
   where member_id = v_member.member_id;
  insert into public.member_departments (member_id, department_id, assigned_by_member_id)
  select v_member.member_id, unnest(v_inv.department_ids), v_inv.created_by_member_id
  on conflict do nothing;
  insert into public.role_assignments (member_id, role_code, granted_by_member_id, source_request_id)
  select v_member.member_id, r, v_inv.created_by_member_id, v_inv.invitation_id
  from unnest(v_inv.role_codes) r
  on conflict do nothing;
  update public.member_invitations set status = 'linked', linked_at = now() where invitation_id = v_inv.invitation_id;
  insert into public.onboarding_runs (member_id) values (v_member.member_id) on conflict do nothing;

  perform app.audit('administration',
                    case when v_inv.is_founding then 'system.founding_council_linked' else 'admin.member_invitation_linked' end,
                    v_member.member_id, v_inv.invitation_id, null, 'Verified Google account linked on first sign-in.',
                    jsonb_build_object('roles', v_inv.role_codes, 'appointedWhileInvited', v_appointed));
  perform app.notify(v_member.member_id, 'administration', 'admin.member_welcome', 'Welcome to Project Kitab',
                     'Your Google account is now linked. Open Onboarding to begin your Project Kitab induction.', 'onboarding');
  return jsonb_build_object('ok', true, 'linked', true, 'memberId', v_member.member_id, 'roles', to_jsonb(v_inv.role_codes));
end $$;
revoke all on function api.claim_invitation() from public, anon;
grant execute on function api.claim_invitation() to authenticated;

-- ---------------------------------------------------------------------------
-- Cancel an invitation: as before, and also end any roles given while it was
-- open and withdraw pending appointment requests for that person.
-- ---------------------------------------------------------------------------
create or replace function api.admin_cancel_member_invitation(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_member public.members; v_inv public.member_invitations;
        v_ended int; v_withdrawn int;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  select * into v_member from public.members where member_id = p_member_id for update;
  perform app.require(v_member.member_id is not null and v_member.status = 'invited' and v_member.auth_user_id is null,
                      'ADMIN_INVITATION_ALREADY_CLAIMED');
  select * into v_inv from public.member_invitations
   where member_id = p_member_id and status = 'invited' order by created_at desc limit 1 for update;
  perform app.require(v_inv.invitation_id is not null, 'ADMIN_INVITATION_NOT_ACTIVE');
  -- New build only: founding Council invitations belong to the one-time bootstrap.
  perform app.require(not v_inv.is_founding, 'ADMIN_FOUNDING_INVITATION_LOCKED');
  update public.member_invitations
     set status = 'cancelled', cancelled_at = now(), cancelled_by_member_id = v_actor, cancellation_reason = v_reason
   where invitation_id = v_inv.invitation_id;

  update public.role_assignments ra
     set revoked_at = now(), revoked_by_member_id = v_actor, revoke_reason = 'Invitation cancelled: ' || v_reason
   where ra.member_id = p_member_id and ra.revoked_at is null
     and ra.role_code in (select role_code from public.role_definitions where member_type = 'appointed_role');
  get diagnostics v_ended = row_count;
  update public.appointment_requests
     set status = 'withdrawn', decided_by_member_id = v_actor, decided_at = now(),
         decision_note = 'Invitation cancelled before the person signed in.', updated_at = now()
   where target_member_id = p_member_id and status in ('pending_approval', 'awaiting_trustee_signoff');
  get diagnostics v_withdrawn = row_count;

  update public.members set status = 'inactive', member_type = 'regular_member', tier = null,
         updated_at = now(), row_version = row_version + 1
   where member_id = p_member_id;
  perform app.audit('administration', 'admin.member_invitation_cancelled', p_member_id, v_inv.invitation_id, null, v_reason,
                    jsonb_build_object('rolesEnded', v_ended, 'appointmentRequestsWithdrawn', v_withdrawn));
  return jsonb_build_object('ok', true, 'memberId', p_member_id, 'invitationId', v_inv.invitation_id, 'status', 'cancelled');
end $$;
revoke all on function api.admin_cancel_member_invitation(text, text) from public, anon;
grant execute on function api.admin_cancel_member_invitation(text, text) to authenticated;
