import { formatDate, rpc, useLoad } from '../lib/data';

/** Stats of posts the portal sent (migrations 20270130000200 and 20270131000100), as Buffer read them, at most a day old. */
export type StatPost = {
  sendId: string; postId: string; title: string; pillar: string; accountId: string; account: string; service: string;
  sentAt: string; url: string | null; readAt: string | null; stats: Record<string, number>;
};
const LABELS: Record<string, string> = {
  reach: 'Reach', impressions: 'Impressions', views: 'Views', viewers: 'Viewers', reactions: 'Reactions', comments: 'Comments', shares: 'Shares',
  reposts: 'Reposts', saves: 'Saves', clicks: 'Clicks', follows: 'New followers', engagementRate: 'Engagement', averageTimeWatched: 'Average watch', totalTimeWatched: 'Total watch'
};
export const SERVICES: Record<string, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' };
// Buffer gives a Reel's average watch time in seconds and its total in minutes.
const UNITS: Record<string, string> = { engagementRate: '%', averageTimeWatched: ' s', totalTimeWatched: ' min' };
const show = (metric: string, n: number) => (UNITS[metric] ? `${Math.round(n * 10) / 10}${UNITS[metric]}` : Math.round(n).toLocaleString('en-IN'));

const load = async (days: number) => {
  const r = await rpc<{ posts: StatPost[] }>('content_stats', { p_days: days });
  return Array.isArray(r?.posts) ? r.posts : [];
};

export function Numbers({ stats, only }: { stats: Record<string, number>; only?: string[] }) {
  const keys = Object.keys(LABELS).filter((k) => stats[k] !== undefined && (!only || only.includes(k)));
  return <dl className="post-stats">{keys.map((k) => <div key={k}><dt>{LABELS[k]}</dt><dd>{show(k, stats[k])}</dd></div>)}</dl>;
}

/** The numbers on one published post, account by account. */
export function PostNumbers({ postId }: { postId: string }) {
  const posts = useLoad(() => load(365), [postId]);
  const mine = (posts.data ?? []).filter((p) => p.postId === postId && p.readAt);
  if (!mine.length) return null;
  return (
    <ul className="post-sends" aria-label="Numbers from each account">
      {mine.map((p) => <li key={p.sendId}><span><strong>{p.account}</strong> <span className="muted">read {formatDate(p.readAt!)}</span></span><Numbers stats={p.stats} /></li>)}
    </ul>
  );
}
