-- =============================================================================
-- Migration 3800: the Division Director takes part where department heads do (owner, 5 Dec 2026):
-- the issues ladder (department step), request routing, the leave lists and the organisation
-- dashboard. Each function below is its latest definition with division_director added next to
-- department_director; nothing else changes.
-- =============================================================================

-- app.is_department_head, from 20261203002200_issues.sql (1 list changed)
create or replace function app.is_department_head(p_department text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null and ra.department_id = p_department
                    and ra.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager'))
$$;

-- app.issue_handlers, from 20261203002300_io_director_rung.sql (1 list changed)
create or replace function app.issue_handlers(p_level text, p_department text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id
  from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and (
        (p_level = 'department' and ra.department_id = p_department and ra.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager'))
     or (p_level = 'operations' and ra.role_code = 'integrated_operations'
         and not exists (select 1 from public.role_assignments d where d.member_id = ra.member_id and d.revoked_at is null
                          and d.role_code = 'integrated_operations_director'))
     or (p_level = 'io_director' and ra.role_code = 'integrated_operations_director')
     or (p_level = 'board' and ra.role_code in ('executive_council', 'managing_trustee')))
$$;

-- app.department_heads, from 20261203002500_department_requests.sql (1 list changed)
create or replace function app.department_heads(p_department text)
returns setof text language sql stable security definer set search_path = '' as $$
  select distinct ra.member_id from public.role_assignments ra join public.members m on m.member_id = ra.member_id and m.status = 'active'
  where ra.revoked_at is null and ra.department_id = p_department and ra.role_code in ('department_director', 'division_director', 'department_manager', 'acting_manager')
$$;

-- app.can_see_leaves, from 20261203002900_leaves_and_complaints.sql (1 list changed)
create or replace function app.can_see_leaves()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.role_assignments ra
                  where ra.member_id = app.current_member_id() and ra.revoked_at is null
                    and ra.role_code in ('department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
                                         'integrated_operations_director', 'hr_admin', 'executive_council', 'managing_trustee'))
$$;

-- app.can_see_dashboard, from 20261204003400_intro_and_dashboard.sql (1 list changed)
create or replace function app.can_see_dashboard()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
      join public.members m on m.member_id = ra.member_id and m.status = 'active'
     where ra.member_id = app.current_member_id() and ra.revoked_at is null
       and ra.role_code in ('department_manager', 'acting_manager', 'department_director', 'division_director', 'integrated_operations',
                            'integrated_operations_director', 'campaigns_leadership', 'hr_admin',
                            'executive_council', 'managing_trustee'))
$$;
