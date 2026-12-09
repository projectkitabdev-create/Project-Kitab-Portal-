-- =============================================================================
-- Migration 6110: Campaigns leadership can assign work in every department
-- (owner's decision, 9 Dec 2026).
--
-- Migration 4700 gave Campaigns leadership read access to all work. Assigning
-- stayed with the department heads, Integrated Operations and the Council, so
-- Campaigns leadership saw tasks but had no way to create them. They now hold
-- work.assign.all, as Integrated Operations and the Council already do. Reviewing
-- submissions is unchanged: it stays with the department heads.
--
-- Role templates normally change through a Council-approved request (migration
-- 1000). This change was decided by the owner directly, so it is applied here and
-- written to the audit log as a role template change, as migration 4700 was. The
-- grant lives in a function so seed.sql can repeat it on a brand-new project.
-- =============================================================================

create or replace function app.seed_campaigns_assign_work(p_audit boolean default false)
returns void language plpgsql volatile set search_path = '' as $fn$
declare v_added int;
begin
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select d.role_code, 'work.assign.all' from public.role_definitions d where d.role_code = 'campaigns_leadership'
  on conflict do nothing;

  insert into public.role_capabilities (role_code, capability_code)
  select d.role_code, 'work.assign.all' from public.role_definitions d where d.role_code = 'campaigns_leadership'
  on conflict do nothing;
  get diagnostics v_added = row_count;

  if p_audit and v_added > 0 then
    insert into public.audit_log (module, event_type, reason, details)
    values ('administration', 'role_template.changed',
            'Owner decision 9 Dec 2026: Campaigns leadership can assign work in every department.',
            jsonb_build_object('added', 'work.assign.all', 'roles', array['campaigns_leadership'],
                               'source', 'migration 20261210006110'));
  end if;
end $fn$;

select app.seed_campaigns_assign_work(true);
