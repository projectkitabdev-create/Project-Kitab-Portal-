import { useProfile, useSession, type Profile } from './session';
import { useDepartments } from './useDepartments';

/* Who may see which page. These rules live here, not in the pages, so the menu can
   decide what to show without loading every page's code (pages load on demand). */

/** True for anyone who may see volunteering entries beyond their own. */
export function useIsVolunteeringReviewer(): boolean {
  const { can } = useSession();
  const profile = useProfile();
  return can('volunteer.hours.review.managers') || can('volunteer.hours.review.executive') || can('hr.volunteering.read')
    || profile.capabilities.some((c) => c.code === 'volunteer.hours.review.department');
}

/** Departments this member leads (department-scoped roles), or all of them with organisation-wide work authority. */
export function useManagedDepartments(): string[] {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  if (can('work.read.all') || can('work.assign.all')) return Object.keys(byId);
  return [...new Set(profile.capabilities.filter((c) => c.code === 'work.read.department' && c.departmentId).map((c) => c.departmentId!))];
}

/** HR and Administration share this screen; the Council also covers HR during development. */
export function useCanSeeMembers(): boolean {
  const { can } = useSession();
  return can('hr.members.read') || can('admin.members.read');
}

export function useCanSeeCouncil(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.roles.some((r) => r.roleCode === 'executive_council' || r.roleCode === 'managing_trustee') && can('admin.members.read');
}

/** Same audience as the old Administration Centre: HR or administration readers. */
export function useCanSeeAdministration(): boolean {
  const { can } = useSession();
  return can('hr.members.read') || can('admin.members.read');
}

/** hasIntegratedOperationsAccess_: appointed Integrated Operations or Council, with both analytics capabilities. */
export function useCanSeeOperations(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.member.memberType === 'appointed_role'
    && profile.roles.some((r) => r.roleCode === 'integrated_operations' || r.roleCode === 'executive_council')
    && can('operations.read.all') && can('operations.analytics.read');
}

/** hasCampaignsRead_: appointed Campaigns Leadership or Executive Council with campaigns.read.all. */
export function useCanSeeCampaigns(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.member.memberType === 'appointed_role'
    && profile.roles.some((r) => r.roleCode === 'campaigns_leadership' || r.roleCode === 'executive_council')
    && can('campaigns.read.all');
}

/** Department managers and everyone above see every member's leave (decision R6, 3 Dec 2026). */
export const LEAVE_VIEWERS = ['department_manager', 'department_director', 'division_director', 'acting_manager', 'integrated_operations',
  'integrated_operations_director', 'hr_admin', 'executive_council', 'managing_trustee'];

export function useCanSeeAllLeaves() {
  const profile = useProfile();
  return profile.roles.some((r) => LEAVE_VIEWERS.includes(r.roleCode));
}

/** Same rule as app.member_onboarding_templates: which templates apply to this member. */
export function applies(t: { scope_type: string; scope_id: string }, p: Profile): boolean {
  switch (t.scope_type) {
    case 'organisation': return true;
    case 'department': return p.departments.includes(t.scope_id);
    case 'tier': return p.member.memberType === 'regular_member' && p.member.tier === t.scope_id;
    case 'role': return t.scope_id !== 'regular_member' && p.roles.some((r) => r.roleCode === t.scope_id);
    default: return false;
  }
}

/** Department managers and everyone above them see the organisation dashboard (owner, 4 Dec 2026).
    Same list as app.can_see_dashboard() in migration 3400. */
export const DASHBOARD_ROLES = ['department_manager', 'acting_manager', 'department_director', 'division_director', 'integrated_operations',
  'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'];

/** Integrated Operations and every role above it can run joint onboarding (owner, 5 Dec 2026).
    Same list as app.can_host_joint_onboarding() in migration 3500. */
export const JOINT_HOST_ROLES = ['integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'];

export function useCanHostJointOnboarding(): boolean {
  const profile = useProfile();
  return profile.roles.some((r) => JOINT_HOST_ROLES.includes(r.roleCode));
}

export function useCanSeeDashboard(): boolean {
  const profile = useProfile();
  return profile.roles.some((r) => DASHBOARD_ROLES.includes(r.roleCode));
}
