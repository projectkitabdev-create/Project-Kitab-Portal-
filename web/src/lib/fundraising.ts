import { useEffect, useSyncExternalStore } from 'react';
import { rpc } from './data';
import { groupDepartments, inGroup } from './access';
import { useProfile } from './session';

/* Who sees Fundraising (docs/departments/fundraising.md, F1 and F2). Roles are known from the profile;
   people added by name are not, so members of the two departments they can come from are looked up once. */

const DEPARTMENTS = ['fundraising', 'pr_outreach'];
let known: { member: string; allowed: boolean } | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useCanSeeFundraising(): boolean {
  const profile = useProfile();
  const id = profile.member.memberId;
  const byRole = inGroup(profile, 'fundraising_lead') || inGroup(profile, 'fundraising_desk')
    || groupDepartments(profile, 'department_head').some((d) => DEPARTMENTS.includes(d));
  const ask = !byRole && profile.departments.some((d) => DEPARTMENTS.includes(d));
  const found = useSyncExternalStore(subscribe, () => known);
  useEffect(() => {
    if (!ask || known?.member === id) return;
    known = { member: id, allowed: false };
    rpc<{ level: string | null }>('fundraising_me').then((r) => {
      known = { member: id, allowed: !!r?.level };
      listeners.forEach((l) => l());
    }).catch(() => { known = null; });
  }, [ask, id]);
  return byRole || (ask && found?.member === id && found.allowed);
}
