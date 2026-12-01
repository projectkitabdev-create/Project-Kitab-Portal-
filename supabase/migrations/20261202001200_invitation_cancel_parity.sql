-- =============================================================================
-- Migration 1200: align invitation cancellation with the old build's real code.
--
-- Migration 1100 was written before Administration.gs arrived (rules inferred from
-- Client.html). apiAdminCancelMemberInvitation actually:
--   * sets the member record to 'inactive' (not left 'invited');
--   * raises ADMIN_INVITATION_ALREADY_CLAIMED when the member is no longer invited/unlinked,
--     and ADMIN_INVITATION_NOT_ACTIVE when there is no live invitation;
--   * is allowed for HR (hr_admin + hr.members.manage) or the Council (executive_council +
--     admin.members.manage) — the Council template carries hr.members.manage, so the
--     existing capability check is equivalent.
-- Reissuing still works: api.admin_create_invitation accepts an inactive, never-linked member.
--
-- Knock-on fix (System Health): a cancelled invitation leaves an inactive member who was
-- never linked. The old report counted that as LINKED_MEMBER_MISSING_UID (critical); here the
-- check is limited to members who WERE linked once (linked_at set) and lost the link.
-- =============================================================================
create or replace function api.admin_cancel_member_invitation(p_member_id text, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_actor text := app.require_member(); v_reason text; v_member public.members; v_inv public.member_invitations;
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
  update public.members set status = 'inactive', updated_at = now(), row_version = row_version + 1 where member_id = p_member_id;
  perform app.audit('administration', 'admin.member_invitation_cancelled', p_member_id, v_inv.invitation_id, null, v_reason);
  return jsonb_build_object('ok', true, 'memberId', p_member_id, 'invitationId', v_inv.invitation_id, 'status', 'cancelled');
end $$;

create or replace function app.system_health_issues()
returns table (code text, severity text, member_id text) language sql stable security definer set search_path = '' as $$
  -- A member who was linked once must still be linked (old: LINKED_MEMBER_MISSING_UID).
  select 'LINKED_MEMBER_MISSING_UID', 'critical', m.member_id from public.members m
   where m.status <> 'invited' and m.auth_user_id is null and m.linked_at is not null
  union all
  select 'INVITED_MEMBER_HAS_UID', 'warning', m.member_id from public.members m
   where m.status = 'invited' and m.auth_user_id is not null
  union all
  select 'AUTH_EMAIL_MISMATCH', 'critical', m.member_id from public.members m join auth.users u on u.id = m.auth_user_id
   where lower(coalesce(u.email, '')) <> m.email_lower
  union all
  select 'MEMBER_ROLES_MISSING', 'critical', m.member_id from public.members m
   where m.status = 'active' and not exists (select 1 from public.role_assignments ra
                                              where ra.member_id = m.member_id and ra.role_code = 'regular_member' and ra.revoked_at is null)
  union all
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
  select 'INVITATION_EXPIRED_UNCLAIMED', 'warning', i.member_id from public.member_invitations i
   where i.status = 'invited' and i.expires_at <= now()
$$;
revoke all on function app.system_health_issues() from public, anon, authenticated;
