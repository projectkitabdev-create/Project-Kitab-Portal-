import { useState } from 'react';
import { formatDate, rpc, useLoad } from '../lib/data';
import { EmptyState, ErrorState, SkeletonList } from './States';
import { Field } from './Ui';

/** Stats of posts the portal sent (migration 20270130000200), as Buffer read them, at most a day old. */
export type StatPost = {
  sendId: string; postId: string; title: string; pillar: string; accountId: string; account: string; service: string;
  sentAt: string; url: string | null; readAt: string | null; stats: Record<string, number>;
};
const LABELS: Record<string, string> = {
  reach: 'Reach', impressions: 'Impressions', views: 'Views', viewers: 'Viewers', reactions: 'Reactions', comments: 'Comments', shares: 'Shares',
  reposts: 'Reposts', saves: 'Saves', clicks: 'Clicks', follows: 'New followers', engagementRate: 'Engagement'
};
const SERVICES: Record<string, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' };
const show = (metric: string, n: number) => (metric === 'engagementRate' ? `${Math.round(n * 10) / 10}%` : Math.round(n).toLocaleString('en-IN'));

const load = async (days: number) => {
  const r = await rpc<{ posts: StatPost[] }>('content_stats', { p_days: days });
  return Array.isArray(r?.posts) ? r.posts : [];
};

function Numbers({ stats, only }: { stats: Record<string, number>; only?: string[] }) {
  const keys = Object.keys(LABELS).filter((k) => stats[k] !== undefined && (!only || only.includes(k)));
  return <dl className="post-stats">{keys.map((k) => <div key={k}><dt>{LABELS[k]}</dt><dd>{show(k, stats[k])}</dd></div>)}</dl>;
}

export function StatsView({ onOpen, openable }: { onOpen: (postId: string) => void; openable: (postId: string) => boolean }) {
  const [days, setDays] = useState(30);
  const [account, setAccount] = useState('');
  const [order, setOrder] = useState<'new' | 'reach' | 'reactions'>('new');
  const posts = useLoad(() => load(days), [days]);
  if (posts.error && !posts.data) return <ErrorState message={posts.error} onRetry={() => void posts.reload()} />;
  if (!posts.data) return <SkeletonList label="Loading the stats" />;
  const accounts = [...new Map(posts.data.map((p) => [p.accountId, p])).values()];
  const mine = posts.data.filter((p) => !account || p.accountId === account);
  const total = (k: string) => { const with_ = mine.filter((p) => p.stats[k] !== undefined); return with_.length ? with_.reduce((n, p) => n + p.stats[k], 0) : null; };
  const list = order === 'new' ? mine : [...mine].sort((a, b) => (b.stats[order] ?? -1) - (a.stats[order] ?? -1));
  return (
    <div className="stats-view">
      <div className="form-row">
        <Field label="Period">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last year</option>
          </select>
        </Field>
        <Field label="Account">
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">All accounts</option>
            {accounts.map((a) => <option key={a.accountId} value={a.accountId}>{a.account} ({SERVICES[a.service] ?? a.service})</option>)}
          </select>
        </Field>
        <Field label="Order">
          <select value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
            <option value="new">Newest first</option><option value="reach">Most reach</option><option value="reactions">Most reactions</option>
          </select>
        </Field>
      </div>
      {mine.length === 0
        ? <EmptyState title="No stats yet">Posts sent from the portal show here. Their first numbers arrive a day or two after they go out.</EmptyState>
        : (
          <>
            <section className="card stats-card" aria-label="Stats">
            <dl className="post-stats stats-total" aria-label="Totals">
              <div><dt>Sent</dt><dd>{mine.length}</dd></div>
              {['reach', 'reactions', 'comments', 'shares', 'saves'].map((k) => { const n = total(k); return <div key={k}><dt>{LABELS[k]}</dt><dd>{n === null ? '—' : show(k, n)}</dd></div>; })}
            </dl>
            <p className="muted">Reach adds up every post, so one person can count more than once. A network that does not share a number may show 0.</p>
            <ul className="post-sends stats-list" aria-label="Posts">
              {list.map((p) => (
                <li key={p.sendId}>
                  {openable(p.postId)
                    ? <button type="button" className="btn btn-text stats-title" onClick={() => onOpen(p.postId)}>{p.title}</button>
                    : <strong>{p.title}</strong>}
                  <span className="muted">{p.account} · {SERVICES[p.service] ?? p.service} · {formatDate(p.sentAt)}{p.url && <> · <a href={p.url} target="_blank" rel="noreferrer">Open<span className="visually-hidden"> {p.title} on {SERVICES[p.service]}</span></a></>}</span>
                  {p.readAt ? <Numbers stats={p.stats} /> : <span className="muted">No numbers yet.</span>}
                </li>
              ))}
            </ul>
            </section>
          </>
        )}
    </div>
  );
}

/** The same numbers on one published post, account by account. */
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
