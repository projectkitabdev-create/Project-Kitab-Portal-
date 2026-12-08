-- =============================================================================
-- Migration 4700: leadership work visibility (owner's decision, 8 Dec 2026).
--
-- Who sees whose work:
--   * Department directors and managers (department_director, division_director,
--     department_manager, acting_manager) already see every member's work in the
--     departments they are appointed to, through the department-scoped
--     work.read.department capability. Unchanged.
--   * Integrated Operations and the Executive Council already see all work
--     (work.read.all). Unchanged.
--   * New: HR, Campaigns leadership and the Managing Trustee also see all work.
--     They get read access only; assigning and reviewing work stays with the
--     department heads and the Council.
--
-- work.read.all also opens task records (TSK-), member cards, department
-- requests and the no-show list for these roles, as it already does for
-- Integrated Operations. It does not open complaints, leaves or Council records.
--
-- Role templates normally change through a Council-approved request (migration
-- 1000). This change was decided by the owner directly, so it is applied here
-- and written to the audit log as a role template change.
--
-- Migrations run before seed.sql on a brand-new project, so the grant lives in a
-- function: called here when the roles already exist (the live project) and again
-- at the end of seed.sql (a new project, where the grant is part of the starting
-- catalogue and is not audited). Safe to call repeatedly.
-- =============================================================================

create or replace function app.seed_leadership_work_visibility(p_audit boolean default false)
returns void language plpgsql volatile set search_path = '' as $fn$
declare v_added int;
begin
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select d.role_code, 'work.read.all' from public.role_definitions d
   where d.role_code in ('hr_admin', 'campaigns_leadership', 'managing_trustee')
  on conflict do nothing;

  insert into public.role_capabilities (role_code, capability_code)
  select d.role_code, 'work.read.all' from public.role_definitions d
   where d.role_code in ('hr_admin', 'campaigns_leadership', 'managing_trustee')
  on conflict do nothing;
  get diagnostics v_added = row_count;

  if p_audit and v_added > 0 then
    insert into public.audit_log (module, event_type, reason, details)
    values ('administration', 'role_template.changed',
            'Owner decision 8 Dec 2026: HR, Campaigns leadership and the Managing Trustee can see all work.',
            jsonb_build_object('added', 'work.read.all', 'roles', array['hr_admin', 'campaigns_leadership', 'managing_trustee'],
                               'source', 'migration 20261208004700'));
  end if;
end $fn$;

select app.seed_leadership_work_visibility(true);
