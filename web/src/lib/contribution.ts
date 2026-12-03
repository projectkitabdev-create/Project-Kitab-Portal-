import { rpc } from './data';

/** One month of the member's own approved work, oldest first; the last entry is this month. */
export type ContributionMonth = { month: string; tasks: number; hours: number; drives: number };
export type Credit = {
  ref: string; assignmentId: string; title: string; departmentId: string;
  approvedAt: string; reviewer: string | null; note: string | null;
};
export type MilestoneReached = { level: number; title: string; hours: number; reachedAt: string };
export type Contribution = {
  totals: { tasks: number; hours: number; drives: number; milestones: number; certificates: number };
  months: ContributionMonth[];
  milestones: MilestoneReached[];
  nextMilestone: { level: number; title: string; hours: number } | null;
  certificates: { level: number; title: string; status: string; requestedAt: string; dispatchedAt: string | null }[];
  credits: Credit[];
};

/** The member's own record (api.my_contribution): never anyone else's, and no ranking (decision R5). */
export const loadContribution = () => rpc<Contribution>('my_contribution');

export const hoursText = (n: number) => `${Number(Number(n).toFixed(2))} h`;
export const monthLabel = (ym: string, style: 'long' | 'short' = 'long') =>
  new Intl.DateTimeFormat('en-IN', { month: style, ...(style === 'long' ? { year: 'numeric' } : {}), timeZone: 'UTC' })
    .format(new Date(ym + '-01T00:00:00Z'));

/** A milestone reached in the last fortnight that the member has not yet closed. */
const seenKey = (member: string, level: number) => `pk-milestone-seen:${member}:${level}`;
export function freshMilestone(member: string, list: MilestoneReached[]) {
  const recent = list.filter((m) => Date.now() - Date.parse(m.reachedAt) < 14 * 86_400_000);
  const last = recent.sort((a, b) => b.level - a.level)[0];
  if (!last) return null;
  try { if (localStorage.getItem(seenKey(member, last.level))) return null; } catch { /* storage closed: still show it */ }
  return last;
}
export function markMilestoneSeen(member: string, level: number) {
  try { localStorage.setItem(seenKey(member, level), '1'); } catch { /* nothing to keep */ }
}
