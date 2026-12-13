export const ROLE_LABELS: Record<string, string> = {
  executive_council: 'Executive Council',
  managing_trustee: 'Founder / Managing Trustee',
  hr_admin: 'HR Lead (organisation-wide)',
  integrated_operations: 'Integrated Operations',
  integrated_operations_director: 'Integrated Operations Director',
  campaigns_leadership: 'Campaigns Leadership',
  department_director: 'Department Director',
  division_director: 'Division Director',
  department_manager: 'Department Manager',
  acting_manager: 'Acting Manager',
  department_hr: 'Department HR',
  regular_member: 'Member'
};

/* How a department role reads with its department: "Director of Graphic Design",
   "HR for Graphic Design and Content Writing" (migration 6600: every role names its department). */
const ROLE_WITH_DEPARTMENT: Record<string, string> = {
  department_director: 'Director of',
  division_director: 'Division Director of',
  department_manager: 'Manager of',
  acting_manager: 'Acting Manager of',
  department_hr: 'HR for'
};

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * A member's appointed roles in words, each with the departments it is for, e.g.
 * ["Director of Graphic Design", "HR for Content Writing and Social Media Marketing", "HR Lead (organisation-wide)"].
 * The plain member role is left out.
 */
export function describeRoles(roles: { roleCode: string; departmentId: string | null }[], deptName: (id: string) => string): string[] {
  const byRole = new Map<string, string[]>();
  for (const r of roles) {
    if (r.roleCode === 'regular_member') continue;
    const list = byRole.get(r.roleCode) ?? [];
    if (r.departmentId) list.push(deptName(r.departmentId));
    byRole.set(r.roleCode, list);
  }
  return [...byRole].map(([code, depts]) => {
    const names = [...new Set(depts)].sort((a, b) => a.localeCompare(b));
    if (!names.length) return roleLabel(code);
    const lead = ROLE_WITH_DEPARTMENT[code];
    return lead ? `${lead} ${joinNames(names)}` : `${roleLabel(code)} (${joinNames(names)})`;
  });
}

export const TIER_LABELS: Record<string, string> = {
  tier_1: 'Tier 1 · Foundation',
  tier_2: 'Tier 2 · Competent',
  tier_3: 'Tier 3 · Advanced'
};

/**
 * Plain words for any stored code (snake_case or dotted). Only the last resort when a label is
 * missing, so nobody in the portal ever sees a raw code such as "department_manager".
 */
export function plainWords(code: string | null | undefined): string {
  if (!code) return '';
  const s = (code.split('.').pop() ?? code).replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A role's name, never its code. */
export function roleLabel(code: string | null | undefined): string {
  return code ? ROLE_LABELS[code] ?? plainWords(code) : '';
}

/** A tier's name, never its code. */
export function tierLabel(code: string | null | undefined): string {
  return code ? TIER_LABELS[code] ?? plainWords(code) : '';
}

const EVENT_LABELS: Record<string, string> = {
  'admin.department_created': 'Department created',
  'admin.department_updated': 'Department changed',
  'admin.division_created': 'Division created',
  'admin.division_updated': 'Division changed',
  'admin.member_invited': 'Member invited',
  'admin.member_invitation_reissued': 'Invitation sent again',
  'admin.members_bulk_invited': 'Several members invited',
  'admin.member_invitation_cancelled': 'Invitation cancelled',
  'admin.invite_email_requested': 'Invite email requested again',
  'admin.invite_emails_paused': 'Invite emails stopped',
  'admin.invite_emails_resumed': 'Invite emails restarted',
  'admin.member_invitation_linked': 'Invited member signed in',
  'admin.onboarding_template_published': 'Onboarding checklist published',
  'admin.role_template_change_requested': 'Role permissions change requested',
  'admin.role_template_change_approved': 'Role permissions change approved',
  'admin.role_template_change_rejected': 'Role permissions change declined',
  'admin.volunteering_programme_initialised': 'Volunteering programme set up',
  'executive.appointment_appoint_requested': 'Appointment requested',
  'executive.appointment_revoke_requested': 'Role removal requested',
  'executive.appointment_appoint_applied': 'Appointment made',
  'executive.appointment_revoke_applied': 'Role removed',
  'executive.appointment_approval_recorded': 'Appointment approval given',
  'executive.appointment_rejected': 'Appointment declined',
  'executive.appointment_trustee_declined': 'Appointment declined by the Trustee',
  'executive.governance_policy_proposed': 'Council rules change proposed',
  'executive.governance_policy_approved': 'Council rules change approved',
  'executive.governance_policy_rejected': 'Council rules change declined',
  'executive.major_decision_approved': 'Major decision approved',
  'executive.major_decision_declined': 'Major decision declined',
  'executive.major_decision_trustee_signed': 'Major decision signed off by the Trustee',
  'executive.major_decision_trustee_declined': 'Major decision declined by the Trustee',
  'executive.resolution_created': 'Resolution drafted',
  'executive.resolution_opened': 'Resolution opened for voting',
  'executive.resolution_vote_recorded': 'Vote recorded',
  'hr.member_departments_updated': 'Departments changed',
  'hr.departments_changed': 'Departments changed',
  'hr.member_status_changed': 'Membership status changed',
  'hr.member_tier_changed': 'Tier changed',
  'hr.tier_changed': 'Tier changed',
  'hr.membership_reactivated': 'Membership restored',
  'hr.onboarding_approved': 'Onboarding approved',
  'hr.onboarding_changes_requested': 'Onboarding changes asked for',
  'system.founding_council_linked': 'Founding Council member signed in'
};

/** What an audit-trail entry means, in words. */
export function eventLabel(code: string | null | undefined): string {
  return code ? EVENT_LABELS[code] ?? plainWords(code) : '';
}

const ROLE_PRIORITY = [
  'managing_trustee', 'executive_council', 'hr_admin', 'integrated_operations_director', 'integrated_operations', 'campaigns_leadership',
  'division_director', 'department_director', 'department_manager', 'department_hr', 'acting_manager', 'regular_member'
];

/** The single most senior role, for compact display. */
export function primaryRoleLabel(roleCodes: string[]): string {
  const top = ROLE_PRIORITY.find((r) => roleCodes.includes(r));
  return top ? ROLE_LABELS[top] : 'Member';
}

export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || 'there';
}

export function initials(displayName: string): string {
  return displayName.trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('') || 'PK';
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
