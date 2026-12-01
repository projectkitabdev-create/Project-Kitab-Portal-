-- =============================================================================
-- Migration 1100: cancel an unclaimed member invitation.
--
-- Old build: apiAdminCancelMemberInvitation(idToken, memberId, reason), called from the
-- Administration Centre's "Cancel invite" button (Client.html). Its server code is in
-- Administration.gs, which was NOT supplied, so these rules follow the client and the
-- existing tables; PARITY.md marks them for confirmation:
--   * HR (hr.members.manage) cancels by member ID, with a reason of 10+ characters.
--   * Only an unclaimed ('invited') invitation can be cancelled; a linked account cannot.
--   * The member record stays 'invited' and unlinked, so api.admin_create_invitation can
--     reissue it later ("Cancelled/expired invitations can be reissued").
--   * Founding Council invitations belong to the one-time bootstrap and are not cancelled here.
-- =============================================================================
create or replace function api.admin_cancel_member_invitation(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_inv public.member_invitations;
begin
  perform app.require(app.has_capability('hr.members.manage'), 'ADMIN_NOT_AUTHORISED');
  v_reason := app.clean_text(p_reason, 10, 1000, 'ADMIN_REASON_REQUIRED');
  select * into v_inv from public.member_invitations
   where member_id = p_member_id and status = 'invited' order by created_at desc limit 1 for update;
  perform app.require(v_inv.invitation_id is not null, 'ADMIN_INVITATION_NOT_PENDING');
  perform app.require(not v_inv.is_founding, 'ADMIN_FOUNDING_INVITATION_LOCKED');
  update public.member_invitations
     set status = 'cancelled', cancelled_at = now(), cancelled_by_member_id = v_actor, cancellation_reason = v_reason
   where invitation_id = v_inv.invitation_id;
  perform app.audit('administration', 'admin.member_invitation_cancelled', p_member_id, v_inv.invitation_id, null, v_reason,
                    jsonb_build_object('emailDomain', split_part(v_inv.email_lower, '@', 2)));
  return jsonb_build_object('ok', true, 'memberId', p_member_id, 'invitationId', v_inv.invitation_id, 'status', 'cancelled');
end $$;

revoke all on function api.admin_cancel_member_invitation(text, text) from public, anon;
grant execute on function api.admin_cancel_member_invitation(text, text) to authenticated;
