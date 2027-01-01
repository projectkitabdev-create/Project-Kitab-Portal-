import { useProfile } from '../lib/session';
import { groupDepartments } from '../lib/access';
import { departmentName, useDepartments, type Department } from '../lib/useDepartments';
import { tierLabel } from '../lib/labels';
import { useNavItems } from '../components/AppShell';

/* Who Today is laid out for (docs/TAILORED-TODAY.md): one person, one department, one level. */

export type Level = 'tier_1' | 'tier_2' | 'tier_3' | 'member' | 'acting' | 'manager' | 'director' | 'department_hr' | 'division'
  | 'campaigns' | 'hr' | 'io' | 'io_director' | 'council' | 'trustee';
/** What the page is for: own work, a team's work, results, the people, or the whole organisation. */
export type Kind = 'own' | 'team' | 'results' | 'people' | 'organisation';

export type Who = {
  me: string; level: Level; kind: Kind; title: string;
  /** The department this page is about, and every department the person leads or belongs to. */
  dept: string | null; depts: string[]; leads: string[];
  divisionId: string | null;
  /** Pages in this person's menu. A tool shows only when its page is here, so Today never opens more than the menu does. */
  pages: Set<string>;
  byId: Record<string, Department>;
};

// The most senior role wins. Organisation-wide roles carry no department, so they name theirs here.
const ROLES: { role: string; level: Level; kind: Kind; title: string; dept?: string }[] = [
  { role: 'managing_trustee', level: 'trustee', kind: 'organisation', title: 'Managing Trustee', dept: 'executive_council' },
  { role: 'executive_council', level: 'council', kind: 'organisation', title: 'Executive Council', dept: 'executive_council' },
  { role: 'hr_admin', level: 'hr', kind: 'people', title: 'HR Lead', dept: 'human_resources' },
  { role: 'integrated_operations_director', level: 'io_director', kind: 'results', title: 'Director, Integrated Operations', dept: 'integrated_operations' },
  { role: 'integrated_operations', level: 'io', kind: 'team', title: 'Integrated Operations', dept: 'integrated_operations' },
  { role: 'campaigns_leadership', level: 'campaigns', kind: 'team', title: 'Campaigns Leadership', dept: 'campaigns' },
  { role: 'division_director', level: 'division', kind: 'results', title: 'Division Director' },
  { role: 'department_director', level: 'director', kind: 'results', title: 'Director' },
  { role: 'department_manager', level: 'manager', kind: 'team', title: 'Manager' },
  { role: 'acting_manager', level: 'acting', kind: 'team', title: 'Acting Manager' },
  { role: 'department_hr', level: 'department_hr', kind: 'people', title: 'Department HR' }
];
const TIERS = ['tier_1', 'tier_2', 'tier_3'];

export function useWho(): Who {
  const profile = useProfile();
  const { byId } = useDepartments();
  const pages = new Set(useNavItems().filter((i) => i.show).map((i) => i.to));
  const held = ROLES.find((r) => profile.roles.some((x) => x.roleCode === r.role));
  const roleDepts = held ? profile.roles.filter((x) => x.roleCode === held.role && x.departmentId).map((x) => x.departmentId!) : [];
  const leads = groupDepartments(profile, 'department_head');
  const dept = held?.dept ?? roleDepts[0] ?? profile.member.primaryDepartmentId ?? profile.departments[0] ?? null;
  const depts = [...new Set([...(dept ? [dept] : []), ...roleDepts, ...leads, ...profile.departments])];
  const tier = profile.member.tier ?? '';
  const level: Level = held?.level ?? (TIERS.includes(tier) ? tier as Level : 'member');
  const divisionId = (dept && byId[dept]?.division_id) || null;
  const name = departmentName(byId, dept);
  const title = held?.dept ? held.title : `${held ? held.title : TIERS.includes(tier) ? tierLabel(tier) : 'Member'}${dept && level !== 'division' ? `, ${name}` : ''}`;
  return { me: profile.member.memberId, level, kind: held?.kind ?? 'own', title, dept, depts, leads, divisionId, pages, byId };
}
