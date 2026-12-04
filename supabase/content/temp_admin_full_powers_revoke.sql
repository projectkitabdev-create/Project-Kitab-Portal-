-- =============================================================================
-- Undo temp_admin_full_powers.sql: revoke the temporary organisation roles from
-- PK-MBR-3C9CD1538E. Run once the Managing Trustee (and the other role holders)
-- are onboarded. Leaves executive_council and regular_member in place.
--
-- * Only revokes assignments the grant script created (granted by the account to
--   itself and recorded as 'temporary_role_grant' in audit_log), so a role later
--   given through the Council appointment flow is not touched.
-- * Safe to re-run.
--
-- Apply:  npx supabase db query --linked --yes -f supabase/content/temp_admin_full_powers_revoke.sql
-- =============================================================================
begin;

with revoked as (
  update public.role_assignments a
     set revoked_at = now(),
         revoked_by_member_id = 'PK-MBR-3C9CD1538E',
         revoke_reason = 'Temporary powers ended: management onboarded.'
   where a.member_id = 'PK-MBR-3C9CD1538E'
     and a.revoked_at is null
     and exists (
       select 1 from public.audit_log l
       where l.event_type = 'temporary_role_grant' and l.target_id = a.assignment_id::text)
  returning a.assignment_id, a.role_code
)
insert into public.audit_log (module, event_type, actor_member_id, target_member_id, target_id, reason, details)
select 'admin', 'temporary_role_revoke', null, 'PK-MBR-3C9CD1538E', r.assignment_id::text,
       'Temporary powers ended: management onboarded.',
       jsonb_build_object('role_code', r.role_code, 'script', 'temp_admin_full_powers_revoke.sql')
from revoked r;

commit;
