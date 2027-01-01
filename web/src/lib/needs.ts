import { useEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { rpc, SAVED_EVENT } from './data';
import { useSession } from './session';

/** One kind of thing waiting on the member (migration 6200, api.my_needs). */
export type NeedRow = { key: string; count: number; oldestAt: string | null };
export type Need = NeedRow & { to: string; label: string; icon: string; reason: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Where each need leads, and how it reads. Unknown keys from a newer database are skipped. */
const NEEDS: Record<string, { to: string; label: string; icon: string; reason: (n: number) => string }> = {
  reviews: { to: '/workspace?view=review', label: 'Reviews', icon: 'submissions', reason: (n) => `${plural(n, 'submission', 'submissions')} to review` },
  volunteering: { to: '/volunteering', label: 'Volunteering hours', icon: 'volunteering', reason: (n) => `${plural(n, 'entry', 'entries')} to review` },
  requests: { to: '/requests', label: 'Requests', icon: 'requests', reason: (n) => `${plural(n, 'request', 'requests')} to accept` },
  issues: { to: '/issues', label: 'Issues', icon: 'issues', reason: (n) => `${plural(n, 'issue', 'issues')} at your level` },
  leave: { to: '/leaves', label: 'Leave', icon: 'leaves', reason: (n) => `${plural(n, 'leave request', 'leave requests')} to decide` },
  council: { to: '/council', label: 'Council', icon: 'council', reason: (n) => `${plural(n, 'item', 'items')} waiting for you` },
  members: { to: '/members', label: 'Members', icon: 'members', reason: (n) => `${plural(n, 'onboarding', 'onboardings')} to sign off` },
  recruitment: { to: '/applicants', label: 'Applicants', icon: 'applicants', reason: (n) => `${plural(n, 'applicant', 'applicants')} waiting over 5 days for an answer` },
  conduct: { to: '/conduct', label: 'Conduct notes', icon: 'conduct', reason: (n) => `${plural(n, 'note', 'notes')} for HR to decide` },
  reports: { to: '/reports', label: 'Reports', icon: 'reports', reason: (n) => `${plural(n, 'report or KPI', 'reports and KPIs')} to review` },
  workflows: { to: '/workflows', label: 'Workflows', icon: 'workflows', reason: (n) => `${plural(n, 'workflow', 'workflows')} to approve` },
  internships: { to: '/internships', label: 'Internships', icon: 'internships', reason: (n) => `${plural(n, 'report', 'reports')} due from you` },
  drives: { to: '/drives', label: 'Drives', icon: 'drives', reason: (n) => `${plural(n, 'drive needs', 'drives need')} a briefing` },
  events: { to: '/drives', label: 'Events', icon: 'drives', reason: (n) => `${plural(n, 'event step', 'event steps')} due or late` },
  welcome: { to: '/drives?view=pipeline', label: 'New volunteers', icon: 'drives', reason: (n) => `${plural(n, 'volunteer', 'volunteers')} to welcome` }
};

// One shared copy for the rail, the tab bar and Today, so the page loads it once.
let current: Need[] = [];
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let inflight = 0;

function refresh(delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const ticket = ++inflight;
    rpc<NeedRow[]>('my_needs').then((rows) => {
      if (ticket !== inflight || !Array.isArray(rows)) return;
      current = rows.filter((r) => NEEDS[r.key] && r.count > 0).map((r) => {
        const n = NEEDS[r.key];
        return { ...r, to: n.to, label: n.label, icon: n.icon, reason: n.reason(r.count) };
      });
      listeners.forEach((l) => l());
    }, () => undefined);
  }, delay);
}

function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
const snapshot = () => current;

/**
 * What is waiting on the signed-in member, in the order the database returns it. Refreshes on every page change, after any save, and when the window regains focus.
 * Mount useNeedsRefresh once (the shell); read with useNeeds anywhere.
 */
export function useNeeds(): Need[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useNeedsRefresh(): void {
  const { state } = useSession();
  const memberId = state.status === 'ready' ? state.profile.member.memberId : null;
  const { pathname } = useLocation();
  useEffect(() => { if (memberId) refresh(pathname === '/' ? 0 : 400); }, [memberId, pathname]);
  useEffect(() => {
    if (!memberId) return;
    const soon = () => refresh(300);
    window.addEventListener(SAVED_EVENT, soon);
    window.addEventListener('focus', soon);
    return () => { window.removeEventListener(SAVED_EVENT, soon); window.removeEventListener('focus', soon); current = []; };
  }, [memberId]);
}

export const needsTotal = (needs: Need[]) => needs.reduce((s, n) => s + n.count, 0);
