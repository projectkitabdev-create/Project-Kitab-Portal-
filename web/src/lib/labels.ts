export const ROLE_LABELS: Record<string, string> = {
  executive_council: 'Executive Council',
  managing_trustee: 'Founder / Managing Trustee',
  hr_admin: 'Human Resources',
  integrated_operations: 'Integrated Operations',
  integrated_operations_director: 'Integrated Operations Director',
  campaigns_leadership: 'Campaigns Leadership',
  department_director: 'Department Director',
  department_manager: 'Department Manager',
  acting_manager: 'Acting Manager',
  regular_member: 'Member'
};

export const TIER_LABELS: Record<string, string> = {
  tier_1: 'Tier 1 · Foundation',
  tier_2: 'Tier 2 · Competent',
  tier_3: 'Tier 3 · Advanced'
};

const ROLE_PRIORITY = [
  'managing_trustee', 'executive_council', 'hr_admin', 'integrated_operations_director', 'integrated_operations', 'campaigns_leadership',
  'department_director', 'department_manager', 'acting_manager', 'regular_member'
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
