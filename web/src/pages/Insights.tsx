import { useState, type FormEvent } from 'react';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { Numbers, SERVICES, type StatPost } from '../components/PostStats';
import { Field, Notice, PageHeader, ViewSwitch } from '../components/Ui';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { PILLARS } from '../lib/pillars';

/**
 * Social insights (docs/departments/social-connectors.md, "Social insights"): how the posts the portal
 * sent are doing, what each day added, what works best, and follower counts. Readers are those of the
 * content calendar plus organisation leads; the database decides (app.content_reader).
 */
type InsightPost = StatPost & { campaign: string | null; day: string };
type Count = { day: string; n: number };
type SocialAccount = { id: string; name: string; service: string; followers: Count[] };
type Gain = { day: string; sendId: string; metric: string; n: number };
type Insights = { from: string; today: string; canRecord: boolean; accounts: SocialAccount[]; posts: InsightPost[]; daily: Gain[] };

const ACTIONS = ['reactions', 'comments', 'shares', 'saves'];
type Measure = 'reach' | 'views' | 'interactions';
const MEASURES: { value: Measure; label: string }[] = [{ value: 'reach', label: 'Reach' }, { value: 'views', label: 'Views' }, { value: 'interactions', label: 'Interactions' }];
const measure = (stats: Record<string, number>, m: Measure): number =>
  (m === 'interactions' ? ACTIONS.reduce((n, k) => n + (stats[k] ?? 0), 0) : stats[m] ?? 0);
const total = (posts: InsightPost[], m: Measure) => posts.reduce((n, p) => n + measure(p.stats, m), 0);
const num = (n: number) => Math.round(n).toLocaleString('en-IN');
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const SHORT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const short = (day: string) => SHORT.format(new Date(`${day}T00:00:00Z`));

/** "12% more than the 30 days before", or nothing to compare with. */
function change(now: number, before: number, days: number): string {
  if (!before) return `Nothing from the ${days} days before to compare`;
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? `Same as the ${days} days before` : `${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'} than the ${days} days before`;
}

export function InsightsPage() {
  const [days, setDays] = useState(30);
  const [account, setAccount] = useState('');
  const data = useLoad(() => rpc<Insights>('social_insights', { p_days: days }), [days]);
  const action = useAction(() => data.reload());
  const d = data.data;
  const accounts = d?.accounts ?? [];
  const mine = (d?.posts ?? []).filter((p) => !account || p.accountId === account);
  const now = mine.filter((p) => d && p.day >= d.from);
  const before = mine.filter((p) => d && p.day < d.from);
  const shownAccounts = accounts.filter((a) => !account || a.id === account);
  const followers = shownAccounts.filter((a) => a.followers.length);
  const latest = followers.reduce((n, a) => n + a.followers.at(-1)!.n, 0);

  return (
    <div className="page page-wide box insights">
      <PageHeader title="Social insights" lead="How the posts sent from the portal are doing on Instagram and LinkedIn. Numbers are read once a day." />
      <Notice notice={action.notice} />
      {data.error && !d ? <ErrorState message={data.error} onRetry={() => void data.reload()} />
        : !d ? <SkeletonList label="Loading the insights" />
        : (
          <>
            <div className="insights-filters">
              <Field label="Period">
                <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                  <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last year</option>
                </select>
              </Field>
              <Field label="Account">
                <select value={account} onChange={(e) => setAccount(e.target.value)}>
                  <option value="">All accounts</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({SERVICES[a.service] ?? a.service})</option>)}
                </select>
              </Field>
            </div>
            <section className="stats" aria-label="Summary">
              <Stat label="Posts sent" n={num(now.length)} hint={change(now.length, before.length, days)} />
              <Stat label="Reach" n={num(total(now, 'reach'))} hint={change(total(now, 'reach'), total(before, 'reach'), days)} />
              <Stat label="Interactions" n={num(total(now, 'interactions'))} hint={change(total(now, 'interactions'), total(before, 'interactions'), days)} />
              <Stat label="Followers" n={followers.length ? num(latest) : '–'} hint={followers.length ? `Last counted ${short(followers.map((a) => a.followers.at(-1)!.day).sort().at(-1)!)}` : 'Not counted yet'} />
            </section>
            <div className="insights-grid">
              <Daily d={d} days={days} sends={new Set(mine.map((p) => p.sendId))} />
              <Works posts={now} />
              <Posts posts={now} />
              <Followers accounts={shownAccounts} canRecord={d.canRecord} action={action} today={d.today} />
            </div>
            <p className="muted">Reach adds up every post, so one person can count more than once. Interactions are reactions, comments, shares and saves. Posts made outside the portal are not included.</p>
          </>
        )}
    </div>
  );
}

function Stat({ label, n, hint }: { label: string; n: string; hint: string }) {
  return <div className="stat"><span className="stat-label">{label}</span><span className="stat-n">{n}</span><span className="stat-hint">{hint}</span></div>;
}

const W = 640, H = 190, TOP = 8;

/** What each day (or week, for longer periods) added: one measure at a time, so one colour and no legend. */
function Daily({ d, days, sends }: { d: Insights; days: number; sends: Set<string> }) {
  const [m, setM] = useState<Measure>('reach');
  const [table, setTable] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const span = days > 30 ? 7 : 1;
  const count = Math.ceil(days / span);
  const slots = Array.from({ length: count }, (_, i) => ({ day: addDays(d.today, -(count - i) * span + 1), n: 0 }));
  for (const g of d.daily) {
    if (!sends.has(g.sendId) || !(m === 'interactions' ? ACTIONS.includes(g.metric) : g.metric === m)) continue;
    const i = Math.floor((Date.parse(g.day) - Date.parse(slots[0].day)) / 86400e3 / span);
    if (slots[i]) slots[i].n += g.n;
  }
  const top = Math.max(1, ...slots.map((s) => s.n));
  const sum = slots.reduce((n, s) => n + s.n, 0);
  const name = (day: string) => (span === 7 ? `${short(day)} to ${short(addDays(day, 6))}` : short(day));
  const step = W / count;
  const label = MEASURES.find((x) => x.value === m)!.label;
  const picked = at !== null ? slots[at] : undefined;
  return (
    <section className="card insights-daily" aria-label="New each day">
      <h2>New each {span === 7 ? 'week' : 'day'}</h2>
      <div className="insights-bar">
        <ViewSwitch label="Measure" value={m} onChange={setM} options={MEASURES} />
        <button type="button" className="btn btn-text" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show as a chart' : 'Show as a table'}</button>
      </div>
      {sum === 0
        ? <p className="muted">Nothing to draw yet. The first numbers arrive a day or two after a post goes out, and each day adds to the chart.</p>
        : table
          ? (
            <div className="table-wrap" tabIndex={0} role="region" aria-label={`${label} by ${span === 7 ? 'week' : 'day'}`}>
              <table className="table"><thead><tr><th scope="col">{span === 7 ? 'Week' : 'Day'}</th><th scope="col">{label}</th></tr></thead>
                <tbody>{slots.filter((s) => s.n > 0).map((s) => <tr key={s.day}><th scope="row">{name(s.day)}</th><td>{num(s.n)}</td></tr>)}</tbody></table>
            </div>
          )
          : (
            <figure className="insights-chart">
              <figcaption><strong>{num(picked ? picked.n : sum)}</strong> <span className="muted">{picked ? name(picked.day) : 'in the whole period'}</span></figcaption>
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${num(sum)} in the period, most on ${name(slots.reduce((a, b) => (b.n > a.n ? b : a)).day)}`} onPointerLeave={() => setAt(null)}>
                <line x1={0} x2={W} y1={TOP} y2={TOP} className="insights-line is-faint" />
                <line x1={0} x2={W} y1={H - 1} y2={H - 1} className="insights-line" />
                {slots.map((s, i) => {
                  const h = s.n > 0 ? Math.max(3, (s.n / top) * (H - TOP - 1)) : 0;
                  const w = Math.min(24, step - 2), x = i * step + (step - w) / 2, r = Math.min(4, h, w / 2), y = H - 1 - h;
                  return (
                    <g key={s.day}>
                      {h > 0 && <path className={`insights-col${at === i ? ' is-on' : ''}`} d={`M${x} ${H - 1}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${H - 1}Z`} />}
                      <rect x={i * step} y={0} width={step} height={H} fill="transparent" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} />
                    </g>
                  );
                })}
              </svg>
              <div className="insights-axis" aria-hidden="true"><span>{short(slots[0].day)}</span><span>Highest: {num(top)}</span><span>{short(d.today)}</span></div>
            </figure>
          )}
    </section>
  );
}

type By = 'pillar' | 'campaign' | 'account';

/** Average reach of a post, by theme, campaign or account. */
function Works({ posts }: { posts: InsightPost[] }) {
  const [by, setBy] = useState<By>('pillar');
  const read = posts.filter((p) => p.readAt);
  const groups = new Map<string, InsightPost[]>();
  for (const p of read) {
    const key = by === 'pillar' ? PILLARS[p.pillar] ?? p.pillar : by === 'campaign' ? p.campaign ?? 'No campaign' : p.account;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const rows = [...groups].map(([name, list]) => ({ name, posts: list.length, avg: total(list, 'reach') / list.length, acts: total(list, 'interactions') / list.length })).sort((a, b) => b.avg - a.avg);
  const top = Math.max(1, ...rows.map((r) => r.avg));
  return (
    <section className="card" aria-label="What works">
      <h2>What works</h2>
      <ViewSwitch label="Compare by" value={by} onChange={setBy} options={[{ value: 'pillar', label: 'Theme' }, { value: 'campaign', label: 'Campaign' }, { value: 'account', label: 'Account' }]} />
      {rows.length === 0 ? <p className="muted">No numbers yet in this period.</p> : (
        <ul className="insights-works">
          {rows.map((r) => (
            <li key={r.name}>
              <span><strong>{r.name}</strong> <span className="muted">{r.posts} {r.posts === 1 ? 'post' : 'posts'}</span></span>
              <span className="insights-track" aria-hidden="true"><i style={{ transform: `scaleX(${r.avg / top})` }} /></span>
              <span className="muted">{num(r.avg)} reach and {num(r.acts)} interactions a post</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Posts({ posts }: { posts: InsightPost[] }) {
  const [order, setOrder] = useState<'new' | Measure>('new');
  const list = order === 'new' ? posts : [...posts].sort((a, b) => measure(b.stats, order) - measure(a.stats, order));
  return (
    <section className="card insights-posts" aria-label="Posts">
      <h2>Posts</h2>
      {posts.length === 0
        ? <EmptyState title="No posts in this period">Posts sent from the content calendar show here.</EmptyState>
        : (
          <>
            <Field label="Order">
              <select value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
                <option value="new">Newest first</option><option value="reach">Most reach</option><option value="views">Most views</option><option value="interactions">Most interactions</option>
              </select>
            </Field>
            <ul className="post-sends stats-list" aria-label="All posts">
              {list.map((p) => (
                <li key={p.sendId}>
                  <strong>{p.title}</strong>
                  <span className="muted">{p.account} · {SERVICES[p.service] ?? p.service} · {formatDate(p.sentAt)}{p.campaign && ` · ${p.campaign}`}{p.url && <> · <a href={p.url} target="_blank" rel="noreferrer">Open<span className="visually-hidden"> {p.title} on {SERVICES[p.service]}</span></a></>}</span>
                  {p.readAt ? <Numbers stats={p.stats} /> : <span className="muted">No numbers yet.</span>}
                </li>
              ))}
            </ul>
          </>
        )}
    </section>
  );
}

function Followers({ accounts, canRecord, action, today }: { accounts: SocialAccount[]; canRecord: boolean; action: ReturnType<typeof useAction>; today: string }) {
  const [account, setAccount] = useState('');
  const [count, setCount] = useState('');
  const [day, setDay] = useState(today);
  const chosen = accounts.some((a) => a.id === account) ? account : accounts[0]?.id ?? '';
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await action.run(() => rpc('record_followers', { p_account_id: chosen, p_followers: Number(count), p_counted_on: day }), 'Follower count saved.')) setCount('');
  };
  return (
    <section className="card" aria-label="Followers">
      <h2>Followers</h2>
      {accounts.length === 0 ? <p className="muted">No social account is connected yet.</p> : (
        <ul className="insights-works">
          {accounts.map((a) => {
            const last = a.followers.at(-1), prev = a.followers.at(-2);
            const diff = last && prev ? last.n - prev.n : 0;
            return (
              <li key={a.id}>
                <span><strong>{a.name}</strong> <span className="muted">{SERVICES[a.service] ?? a.service}</span></span>
                <span>{last ? <><b className="insights-count">{num(last.n)}</b> <span className="muted">on {short(last.day)}{prev && `, ${diff === 0 ? 'the same as' : `${num(Math.abs(diff))} ${diff > 0 ? 'more' : 'fewer'} than`} on ${short(prev.day)}`}</span></> : <span className="muted">Not counted yet.</span>}</span>
              </li>
            );
          })}
        </ul>
      )}
      {canRecord && accounts.length > 0 && (
        <form onSubmit={(e) => void save(e)} className="insights-form">
          <Field label="Which account"><select value={chosen} onChange={(e) => setAccount(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({SERVICES[a.service] ?? a.service})</option>)}</select></Field>
          <Field label="Followers now"><input type="number" inputMode="numeric" min={0} max={1000000000} step={1} required value={count} onChange={(e) => setCount(e.target.value)} /></Field>
          <Field label="Counted on"><input type="date" required max={today} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save the count</button>
        </form>
      )}
    </section>
  );
}
