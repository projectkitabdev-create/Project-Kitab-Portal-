/**
 * A person's role in one department (migration 9500). Lead, Co-lead, Volunteer and Intern show on the
 * department's board; Oversight keeps the person's access but hides them from it. A label only: powers
 * still come from appointments. HR, the Executive Council and the Managing Trustee set it.
 */
export type DepartmentRole = 'lead' | 'co_lead' | 'volunteer' | 'intern' | 'oversight';

export const DEPARTMENT_ROLES: { value: DepartmentRole; label: string; hint: string }[] = [
  { value: 'lead', label: 'Lead', hint: 'Shown first on the board' },
  { value: 'co_lead', label: 'Co-lead', hint: 'Shown after the Lead' },
  { value: 'volunteer', label: 'Volunteer', hint: 'Shown on the board' },
  { value: 'intern', label: 'Intern', hint: 'Shown on the board' },
  { value: 'oversight', label: 'Oversight', hint: 'Keeps access, hidden from the board' },
];

export function departmentRoleLabel(role: string | null | undefined): string {
  return DEPARTMENT_ROLES.find((r) => r.value === role)?.label ?? 'Volunteer';
}
