-- Joint onboarding hosts: Campaigns leadership sits at the same level as Integrated
-- Operations (owner, 5 Dec 2026), so it can host a joint onboarding session too.
-- Replaces the role list from migration 20261205003500; nothing else changes.
create or replace function app.can_host_joint_onboarding()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
      join public.members m on m.member_id = ra.member_id and m.status = 'active'
     where ra.member_id = app.current_member_id() and ra.revoked_at is null
       and ra.role_code in ('integrated_operations', 'integrated_operations_director', 'campaigns_leadership',
                            'hr_admin', 'executive_council', 'managing_trustee'))
$$;
revoke all on function app.can_host_joint_onboarding() from public, anon;
grant execute on function app.can_host_joint_onboarding() to authenticated;
