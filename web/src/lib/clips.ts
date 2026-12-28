import { inGroup, type RoleGroup } from './access';
import type { Profile } from './session';

/** Short walkthrough clips (captions only, made-up data). Each shows to the people it is for. */
export type Clip = { n: number; title: string; what: string; secs: number; groups?: RoleGroup[]; roles?: string[] };
const CLIPS: Clip[] = [
  { n: 1, title: 'Everyone', what: 'Home, the left rail, your work, messages and inbox.', secs: 30 },
  { n: 2, title: 'Volunteers and tiers', what: 'Induction, your card, hours, drives, leave and complaints.', secs: 39 },
  { n: 7, title: 'Messages', what: 'Polls, events, Meet links, mentions and channel rules.', secs: 31 },
  { n: 3, title: 'Managers and directors', what: 'Assign and review work, requests, reports and drives.', secs: 33, groups: ['department_head'] },
  { n: 4, title: 'HR', what: 'Members, inductions, conduct, leave and interns.', secs: 29, roles: ['hr_admin', 'department_hr'] },
  { n: 5, title: 'Operations and Campaigns', what: 'Issues, campaigns and partners.', secs: 24, roles: ['integrated_operations', 'integrated_operations_director', 'campaigns_leadership'] },
  { n: 6, title: 'Council and Managing Trustee', what: 'Votes, administration, dashboard and records.', secs: 26, groups: ['board'] }
];

export function clipsFor(profile: Profile): Clip[] {
  const mine = new Set(profile.roles.map((r) => r.roleCode));
  return CLIPS.filter((c) => (!c.roles && !c.groups) || c.roles?.some((r) => mine.has(r)) || c.groups?.some((g) => inGroup(profile, g)));
}
