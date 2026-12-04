-- =============================================================================
-- Migration 3700: a Division Director role (owner request, 5 Dec 2026).
-- A Division Director leads every department of one division. Like the Department Director it
-- is department-scoped: the Council appoints it to each department in the division, and it
-- carries the Department Director's capabilities in those departments.
-- Live databases already hold their role templates (the seed ran once); new databases get the
-- role from seed.sql, which runs after the migrations.
-- =============================================================================
do $$ begin
  if exists (select 1 from public.role_definitions) then
    insert into public.role_definitions (role_code, name, description, member_type, scope_kind, is_protected, is_council_role)
    values ('division_director', 'Division Director',
            'Appointed leadership across one division. Appoint it to each department in the division.',
            'appointed_role', 'department', true, false)
    on conflict (role_code) do nothing;
    insert into public.role_capabilities (role_code, capability_code)
    select 'division_director', capability_code from public.role_capabilities where role_code = 'department_director'
    on conflict do nothing;
    insert into public.role_allowed_capabilities (role_code, capability_code)
    select 'division_director', capability_code from public.role_allowed_capabilities where role_code = 'department_director'
    on conflict do nothing;
  end if;
end $$;
