-- One-off: the owner signs off one Executive Council appointment directly, in place of the
-- Managing Trustee, because no Trustee is appointed yet and the admin account must not hold
-- Trustee access again (owner, 5 Dec 2026).
--
-- Request EAP-50D51C05095A48AEA10073AA: appoint PK-MBR-1ABA6FCC0E to executive_council,
-- raised by PK-MBR-3C9CD1538E, approved by PK-MBR-1D572DC610, awaiting Trustee sign-off.
--
-- It runs the same app.apply_appointment the Trustee's sign-off runs (role, member type,
-- induction reopened, audit, notification), and adds its own audit row saying who signed off.
-- It refuses to do anything unless the request is still exactly as described above.
-- Run once:  npx.cmd supabase db query --linked --yes -f supabase/content/owner_signoff_appointment_EAP-50D51C05.sql
do $$
declare v_r public.appointment_requests;
begin
  select * into v_r from public.appointment_requests where request_id = 'EAP-50D51C05095A48AEA10073AA' for update;
  if not found or v_r.status <> 'awaiting_trustee_signoff' or v_r.action <> 'appoint'
     or v_r.target_member_id <> 'PK-MBR-1ABA6FCC0E' or v_r.role_code <> 'executive_council' then
    raise exception 'Request EAP-50D51C05095A48AEA10073AA is not the pending appointment this script expects; nothing changed.';
  end if;

  update public.appointment_requests
     set decision_note = 'Signed off by the owner in place of the Managing Trustee (no Trustee appointed yet).'
   where request_id = v_r.request_id;
  perform app.apply_appointment(v_r.request_id);

  insert into public.audit_log (module, event_type, actor_member_id, target_member_id, target_id, reason, details)
  values ('executive_council', 'executive.appointment_owner_signoff', null, v_r.target_member_id, v_r.request_id,
          'Owner signed off in place of the Managing Trustee; no Trustee appointed yet, and the admin account is not to hold Trustee access.',
          jsonb_build_object('roleCode', v_r.role_code, 'requestedBy', v_r.requested_by_member_id, 'method', 'database script'));
end $$;

select r.request_id, r.status, r.decided_at,
       exists (select 1 from public.role_assignments ra where ra.member_id = r.target_member_id
                 and ra.role_code = r.role_code and ra.revoked_at is null) as role_active
  from public.appointment_requests r where r.request_id = 'EAP-50D51C05095A48AEA10073AA';
