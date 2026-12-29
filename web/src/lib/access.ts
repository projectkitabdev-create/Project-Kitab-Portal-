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

/** HR and Administration share this screen; the Council also covers HR during development.
    Department HR sees it too, with only the members of its own departments (migration 6600). */
/** Who may put up or take down the portal banner (role group banner_poster, migration 7200). */
export function useCanPostBanner(): boolean {
  return inGroup(useProfile(), 'banner_poster');
}

export function useCanSeeMembers(): boolean {
  const { can } = useSession();
  const hrDepartments = useHrDepartments();
  return can('hr.members.read') || can('admin.members.read') || hrDepartments.length > 0;
}

/** Departments this member is Department HR for: HR for those departments' members only (migration 6600).
    Same capability as app.department_hr_covers(). */
export function useHrDepartments(): string[] {
  const profile = useProfile();
  return [...new Set(profile.capabilities.filter((c) => c.code === 'hr.department.members' && c.departmentId).map((c) => c.departmentId!))];
}

export function useCanSeeCouncil(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.roles.some((r) => r.roleCode === 'executive_council' || r.roleCode === 'managing_trustee') && can('admin.members.read');
}

/** Votes on Council resolutions (migration 9000): Council voters and the Managing Trustee. */
export function useCanVoteResolution(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return (profile.roles.some((r) => r.roleCode === 'executive_council') && can('admin.members.manage'))
    || (profile.roles.some((r) => r.roleCode === 'managing_trustee') && can('executive.major_decision.signoff'));
}

/** Votes on governance policy (migrations 8300, 9000): resolution voters and Integrated Operations members. */
export function useCanVotePolicy(): boolean {
  const profile = useProfile();
  const resolutionVoter = useCanVoteResolution();
  return resolutionVoter
    || profile.roles.some((r) => ['integrated_operations', 'integrated_operations_director', 'campaigns_leadership'].includes(r.roleCode));
}

/** Same audience as the old Administration Centre: HR or administration readers. */
export function useCanSeeAdministration(): boolean {
  const { can } = useSession();
  return can('hr.members.read') || can('admin.members.read');
}

/** hasIntegratedOperationsAccess_: appointed Integrated Operations, Council or Managing Trustee (migration 6900), with both analytics capabilities. */
export function useCanSeeOperations(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.member.memberType === 'appointed_role'
    && profile.roles.some((r) => ['integrated_operations', 'campaigns_leadership', 'executive_council', 'managing_trustee'].includes(r.roleCode))
    && can('operations.read.all') && can('operations.analytics.read');
}

/** hasCampaignsRead_: appointed Campaigns Leadership, Executive Council or Managing Trustee (migration 6900) with campaigns.read.all. */
/** Organisation leads read every department's board and records (migration 8400). Same list as app.is_org_lead(). */
export const ORG_LEAD_ROLES = ['executive_council', 'integrated_operations', 'integrated_operations_director', 'campaigns_leadership', 'hr_admin'];
export function useIsOrgLead(): boolean {
  return useProfile().roles.some((r) => ORG_LEAD_ROLES.includes(r.roleCode));
}

export function useCanSeeCampaigns(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.member.memberType === 'appointed_role'
    && profile.roles.some((r) => ['campaigns_leadership', 'executive_council', 'managing_trustee', ...ORG_LEAD_ROLES].includes(r.roleCode))
    && can('campaigns.read.all');
}

/* Role groups (migration 4100). Which roles belong to which group lives in the database
   (public.role_groups); api.my_profile returns the member's groups, so the site keeps no
   role lists of its own. A new role joins a group by a migration that inserts a row. */
export type RoleGroup = 'department_head' | 'board' | 'issue_handler' | 'leave_viewer' | 'dashboard' | 'practice_leader'
  | 'joint_host' | 'workflow_designer' | 'onboarding_template_role' | 'council_reviewed_volunteering' | 'no_show_protected'
  | 'digest_recipient' | 'kpi_holder' | 'kpi_reviewed_by_head' | 'kpi_reviewed_by_director' | 'kpi_director'
  | 'kpi_reviewed_by_io_director' | 'kpi_io_director' | 'kpi_report_reader' | 'partner_register' | 'partner_head' | 'partner_reader'
  | 'places_member' | 'places_head' | 'places_reader' | 'banner_poster' | 'meet_link_setter' | 'meet_link_setter_all'
  | 'fundraising_lead' | 'fundraising_desk';

/** Plain names for the groups, for anywhere the site has to name one. */
export const GROUP_LABELS: Record<RoleGroup, string> = {
  department_head: 'Department head',
  board: 'Board (Executive Council or Managing Trustee)',
  issue_handler: 'Handles issues',
  leave_viewer: 'Sees everyone’s leave',
  dashboard: 'Sees the organisation dashboard',
  practice_leader: 'Leads in the practice area',
  joint_host: 'Hosts joint onboarding',
  workflow_designer: 'Designs or approves workflows',
  onboarding_template_role: 'Can have its own onboarding template',
  council_reviewed_volunteering: 'Volunteering reviewed by the Council',
  no_show_protected: 'No-show entries managed by the Council and the Managing Trustee',
  digest_recipient: 'Gets the Friday issues digest',
  kpi_holder: 'Has monthly KPIs',
  kpi_reviewed_by_head: 'KPIs reviewed by their department head',
  kpi_reviewed_by_director: 'KPIs reviewed by their director',
  kpi_director: 'Reviews managers’ KPIs and reports',
  kpi_reviewed_by_io_director: 'KPIs reviewed by the IO Director',
  kpi_io_director: 'Reviews Integrated Operations KPIs',
  kpi_report_reader: 'Reads every department report',
  partner_register: 'Works in the partner register',
  partner_head: 'Leads the partner register',
  partner_reader: 'Reads every partner and contact',
  places_member: 'Works on the places register',
  places_head: 'Leads the places register',
  places_reader: 'Reads the whole places register',
  banner_poster: 'Puts up the portal banner',
  meet_link_setter: 'Sets the department meeting link',
  meet_link_setter_all: 'Sets any department’s meeting link',
  fundraising_lead: 'Leads fundraising',
  fundraising_desk: 'Sees donors and logs contact'
};

/** Who may set a department's weekly meeting link (migration 8700): its Director or Division
    Director, Integrated Operations, the Executive Council, the Managing Trustee and Campaigns
    leadership (migration 8900). */
export function useCanSetMeetLink(departmentId: string): boolean {
  const profile = useProfile();
  return inGroup(profile, 'meet_link_setter', departmentId) || inGroup(profile, 'meet_link_setter_all');
}

/** Does this member hold a role in the group (in this department, when one is given)? */
export function inGroup(profile: Profile, group: RoleGroup, departmentId?: string): boolean {
  return (profile.groups ?? []).some((g) => g.group === group && (departmentId === undefined || g.departmentId === departmentId));
}

/** Departments where this member holds a role in a department-scoped group such as department_head. */
export function groupDepartments(profile: Profile, group: RoleGroup): string[] {
  return [...new Set((profile.groups ?? []).filter((g) => g.group === group && g.departmentId).map((g) => g.departmentId!))];
}

/** Department managers and everyone above see every member's leave (decision R6, 3 Dec 2026). */
export function useCanSeeAllLeaves() {
  return inGroup(useProfile(), 'leave_viewer');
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

/** Integrated Operations and every role above it can run joint onboarding (owner, 5 Dec 2026).
    Same group as app.can_host_joint_onboarding(). */
export function useCanHostJointOnboarding(): boolean {
  return inGroup(useProfile(), 'joint_host');
}

/** Department managers and everyone above them see the organisation dashboard (owner, 4 Dec 2026).
    Same group as app.can_see_dashboard(). */
export function useCanSeeDashboard(): boolean {
  return inGroup(useProfile(), 'dashboard');
}

/** On-field volunteers' list. Same rule as app.volunteer_access() (migration 20270105000100). */
export function useCanSeeVolunteers(): boolean {
  const profile = useProfile();
  return inGroup(profile, 'board') || inGroup(profile, 'department_head', 'volunteer_management')
    || profile.roles.some((r) => ['hr_admin', 'integrated_operations', 'integrated_operations_director', 'campaigns_leadership'].includes(r.roleCode));
}

/** The volunteers' numbers: also the director and department heads of Programs and Education.
    Same rule as app.volunteer_overview_access() (migration 20270105000500). */
export function useCanSeeVolunteerOverview(): boolean {
  const profile = useProfile();
  const { byId } = useDepartments();
  const list = useCanSeeVolunteers();
  return list || groupDepartments(profile, 'department_head').some((d) => byId[d]?.division_id === 'programs_education');
}

/** Learn on the Volunteers page: also every member of the two departments that write it.
    Same rule as app.learn_access() (migration 20270121000100). */
export function useCanSeeLearn(): boolean {
  const profile = useProfile();
  const overview = useCanSeeVolunteerOverview();
  return overview || profile.departments.some((d) => d === 'curriculum_development' || d === 'volunteer_management');
}

/** Workflows page: department heads design; HR, Integrated Operations and the board approve. */
export function useCanSeeWorkflows(): boolean {
  const lead = useIsOrgLead();
  return inGroup(useProfile(), 'workflow_designer') || lead;
}

/** Reports page: everyone with a monthly KPI set (every appointed role; migration 4300). */
export function useCanSeeReports(): boolean {
  return inGroup(useProfile(), 'kpi_holder');
}

/** Issues page: every rung of the escalation ladder, plus HR. */
export function useCanSeeIssues(): boolean {
  const lead = useIsOrgLead();
  return inGroup(useProfile(), 'issue_handler') || lead;
}

/** Same lists as app.partner_divisions() and app.partner_capacity_departments() (migration 4400). */
export const PARTNER_DIVISIONS = ['pr_outreach', 'integrated_operations', 'expansions'];
export const PARTNER_CAPACITY_DEPARTMENTS = ['volunteer_management'];

/** Partners page (feature D): members of the PR, IO and Expansions divisions, the IO roles,
    HR and the board, and Volunteer Management heads (who confirm capacity). */
export function useCanSeePartners(): boolean {
  const profile = useProfile();
  const { byId } = useDepartments();
  return inGroup(profile, 'partner_register') || inGroup(profile, 'partner_head') || inGroup(profile, 'partner_reader')
    || profile.departments.some((d) => PARTNER_DIVISIONS.includes(byId[d]?.division_id ?? ''))
    || groupDepartments(profile, 'department_head').some((d) => PARTNER_CAPACITY_DEPARTMENTS.includes(d));
}

/**
 * Who sees the Press page (api.press_access): PR and Outreach, Content Writing and Social Media members,
 * the register's heads, the Executive Council, the Managing Trustee and HR.
 */
export function useCanSeePress(): boolean {
  const profile = useProfile();
  return profile.departments.some((d) => ['pr_outreach', 'content_writing', 'social_media_marketing'].includes(d))
    || inGroup(profile, 'partner_head') || inGroup(profile, 'partner_reader')
    || profile.roles.some((r) => r.roleCode === 'managing_trustee' || r.roleCode === 'executive_council');
}

/** Who sees the Blog page (api.blog_access): Content Writing and its heads, Social Media, and the board. */
export function useCanSeeBlog(): boolean {
  const profile = useProfile();
  return profile.departments.some((d) => ['content_writing', 'social_media_marketing'].includes(d))
    || groupDepartments(profile, 'department_head').includes('content_writing') || inGroup(profile, 'board');
}

/** KPIs page (migration 9300): ordinary members hold a set; department heads and directors, HR and
    the board work with them. The server decides what each one sees (api.member_kpi_board). */
export function useCanSeeMemberKpis(): boolean {
  const profile = useProfile();
  return profile.member.memberType === 'regular_member' || inGroup(profile, 'department_head') || inGroup(profile, 'kpi_director')
    || inGroup(profile, 'board') || profile.roles.some((r) => r.roleCode === 'hr_admin');
}

/** Who may add a partner: the register's members and heads, and the board (api.add_partner). */
export function useCanAddPartners(): boolean {
  const profile = useProfile();
  const { byId } = useDepartments();
  return inGroup(profile, 'partner_register') || inGroup(profile, 'partner_head') || inGroup(profile, 'board')
    || profile.departments.some((d) => PARTNER_DIVISIONS.includes(byId[d]?.division_id ?? ''));
}

/** Same lists as app.content_departments() and app.content_planning_department() (migration 4600). */
export const CONTENT_DEPARTMENTS = ['social_media_marketing', 'content_writing', 'graphic_design'];

/** Content calendar (feature H): members and heads of Social Media Marketing, Content Writing and
    Graphic Design, Campaigns members and leadership, and the board. See app.content_reader(). */
export function useCanSeeCalendar(): boolean {
  const profile = useProfile();
  return inGroup(profile, 'board') || profile.departments.some((d) => d === 'campaigns' || CONTENT_DEPARTMENTS.includes(d))
    || profile.roles.some((r) => r.roleCode === 'campaigns_leadership')
    || groupDepartments(profile, 'department_head').some((d) => CONTENT_DEPARTMENTS.includes(d));
}

/** Social insights: everyone on the content calendar, and organisation leads (Integrated Operations, HR leads). */
export function useCanSeeInsights(): boolean {
  const calendar = useCanSeeCalendar();
  return useIsOrgLead() || calendar;
}

/** Same lists as app.places_divisions() and app.places_expansions_division() (migration 4500). */
export const PLACES_DIVISIONS = ['expansions', 'pr_outreach', 'programs_education', 'integrated_operations'];
export const PLACES_EXPANSIONS_DIVISION = 'expansions';

/** Places (feature G): every member sees the map; these members also see the expansion board,
    paused and closed places and the checklists (app.places_board_member). */
export function useIsPlacesBoard(): boolean {
  const profile = useProfile();
  const { byId } = useDepartments();
  return inGroup(profile, 'places_member') || inGroup(profile, 'places_reader') || inGroup(profile, 'board')
    || profile.departments.some((d) => PLACES_DIVISIONS.includes(byId[d]?.division_id ?? ''));
}

/** Who adds any place (app.places_adder; owner, 23 Dec 2026): heads in Programs and Education, Volunteer
    Management included, Campaigns leadership, Integrated Operations and the Executive Council. */
export function useCanAddPlaces(): boolean {
  const profile = useProfile();
  const { byId } = useDepartments();
  return useIsPlacesHead() || inGroup(profile, 'places_member')
    || groupDepartments(profile, 'department_head').some((d) => d === 'volunteer_management' || byId[d]?.division_id === 'programs_education');
}

/** Who has Places in the menu (owner, 12 Dec 2026): the places register's own people, department
    heads and the leadership. The data's own rules are unchanged; this only hides the page. */
export function useCanSeePlaces(): boolean {
  const profile = useProfile();
  const board = useIsPlacesBoard();
  const head = useIsPlacesHead();
  const managed = useManagedDepartments();
  const operations = useCanSeeOperations();
  return board || head || operations || managed.length > 0 || inGroup(profile, 'department_head');
}

/** Integrated Operations heads and the board (app.places_head): set City and Sector Leads. */
export function useIsPlacesHead(): boolean {
  const profile = useProfile();
  const { byId } = useDepartments();
  return inGroup(profile, 'board') || inGroup(profile, 'places_head')
    || groupDepartments(profile, 'department_head').some((d) => byId[d]?.division_id === 'integrated_operations');
}
