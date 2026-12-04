-- =============================================================================
-- Migration 3700: the Division Director role exists, is appointable per department, and
-- carries the Department Director's capabilities. SYNTHETIC data only.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

select test.ok((select member_type = 'appointed_role' and scope_kind = 'department' and is_protected and not is_council_role
                  from public.role_definitions where role_code = 'division_director'), 'division director: an appointed, department-scoped role');
select test.ok((select array_agg(capability_code order by capability_code) from public.role_capabilities where role_code = 'division_director')
               is not distinct from
               (select array_agg(capability_code order by capability_code) from public.role_capabilities where role_code = 'department_director')
               and exists (select 1 from public.role_capabilities where role_code = 'division_director'),
               'division director: same capabilities as the Department Director');
select test.ok((select array_agg(capability_code order by capability_code) from public.role_allowed_capabilities where role_code = 'division_director')
               is not distinct from
               (select array_agg(capability_code order by capability_code) from public.role_allowed_capabilities where role_code = 'department_director'),
               'division director: same allowed capabilities as the Department Director');
