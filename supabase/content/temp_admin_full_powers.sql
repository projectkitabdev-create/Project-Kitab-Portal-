-- =============================================================================
-- TEMPORARY: give the Project Kitab admin account every organisation role
-- (content, not schema). Owner decision 4 Dec 2026: until the Managing Trustee and
-- the rest of management are onboarded, account PK-MBR-3C9CD1538E holds every
-- organisation-level role so nothing in the portal is blocked for lack of a holder.
--
-- * Adds: managing_trustee, hr_admin, integrated_operations,
--   integrated_operations_director, campaigns_leadership. The account already
--   holds executive_council (and regular_member); those are left alone.
-- * Safe to re-run: a role the account already holds (unrevoked) is skipped.
-- * Every grant is recorded in audit_log (module 'admin', event 'temporary_role_grant').
-- * Granted directly, outside the Council appointment flow, because the flow needs a
--   second councillor to approve and the Trustee who would sign off does not exist yet.
-- * Undo with supabase/content/temp_admin_full_powers_revoke.sql once the Trustee
--   (and the other role holders) are onboarded.
--
-- Apply:  npx supabase db query --linked --yes -f supabase/content/temp_admin_full_powers.sql
-- =============================================================================
begin;

with wanted(role_code) as (
  values ('managing_trustee'), ('hr_admin'), ('integrated_operations'),
         ('integrated_operations_director'), ('campaigns_leadership')
), granted as (
  insert into public.role_assignments (member_id, role_code, department_id, granted_by_member_id)
  select 'PK-MBR-3C9CD1538E', w.role_code, null, 'PK-MBR-3C9CD1538E'
  from wanted w
  join public.role_definitions d on d.role_code = w.role_code and d.scope_kind = 'organisation'
  where not exists (
    select 1 from public.role_assignments a
    where a.member_id = 'PK-MBR-3C9CD1538E' and a.role_code = w.role_code and a.revoked_at is null)
  returning assignment_id, role_code
)
insert into public.audit_log (module, event_type, actor_member_id, target_member_id, target_id, reason, details)
select 'admin', 'temporary_role_grant', null, 'PK-MBR-3C9CD1538E', g.assignment_id::text,
       'Temporary: every organisation role until the Managing Trustee is onboarded (owner decision 4 Dec 2026).',
       jsonb_build_object('role_code', g.role_code, 'script', 'temp_admin_full_powers.sql')
from granted g;

commit;
