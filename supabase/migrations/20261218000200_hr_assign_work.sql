-- =============================================================================
-- Migration 20261218000200: the HR Lead (organisation-wide) can assign work in every department
-- (owner request, 18 Dec 2026).
--
-- Migration 4700 gave HR read access to all work, and assigning stayed with the department heads,
-- Integrated Operations, Campaigns leadership and the Council. HR now holds work.assign.all too.
-- Reviewing submissions is unchanged. As in migration 6110, the owner decided this directly, so it
-- is applied here, audited as a role template change, and kept in a function seed.sql can repeat.
-- =============================================================================
create or replace function app.seed_hr_assign_work(p_audit boolean default false)
returns void language plpgsql volatile set search_path = '' as $fn$
declare v_added int;
begin
  insert into public.role_allowed_capabilities (role_code, capability_code)
  select d.role_code, 'work.assign.all' from public.role_definitions d where d.role_code = 'hr_admin'
  on conflict do nothing;

  insert into public.role_capabilities (role_code, capability_code)
  select d.role_code, 'work.assign.all' from public.role_definitions d where d.role_code = 'hr_admin'
  on conflict do nothing;
  get diagnostics v_added = row_count;

  if p_audit and v_added > 0 then
    insert into public.audit_log (module, event_type, reason, details)
    values ('administration', 'role_template.changed',
            'Owner decision 18 Dec 2026: the HR Lead can assign work in every department.',
            jsonb_build_object('added', 'work.assign.all', 'roles', array['hr_admin'], 'source', 'migration 20261218000200'));
  end if;
end $fn$;
revoke all on function app.seed_hr_assign_work(boolean) from public, anon, authenticated;

select app.seed_hr_assign_work(true);
