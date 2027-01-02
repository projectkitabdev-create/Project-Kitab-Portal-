import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatDate, humanize, rpc, useAction, useLoad } from '../lib/data';
import { PILLARS } from '../lib/pillars';
import { istToday } from '../lib/kpis';
import { Field, Notice, PageHeader, Status, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { DriveLink } from '../components/DriveLink';
import { PostLinks } from '../components/PostLinks';
import { PostNumbers } from '../components/PostStats';
import { type Account, ConnectedAccounts, type Connection, isSending, needsLook, type Picture, type PostSend, SendDetails } from '../components/PostSending';

/**
 * Content calendar (feature H, the "Feature H" section of docs/departments/social-media-marketing.md):
 * a rolling two-week plan of posts. Each post is briefed to Content Writing and Graphic Design
 * through ordinary requests, approved by the SMM Lead, consent-checked when it shows people,
 * scheduled, published, and its results recorded. Campaigns members plan campaign posts here too, and a post
 * can go out from the portal (docs/departments/social-connectors.md). The server enforces every rule; this page shows
 * what each post still needs.
 */

const PLATFORMS: Record<string, string> = { instagram: 'Instagram', linkedin: 'LinkedIn', website: 'Website', other: 'Other' };
const GOALS: Record<string, string> = { recruit: 'Recruit', inform: 'Inform', impact: 'Show impact', thank: 'Thank', announce: 'Announce' };
const SHOWS: Record<string, string> = { none: 'No people', adults: 'Adults only', children: 'Children' };
const STAGES = ['planned', 'approved', 'scheduled', 'published'];
const STAGE_LABELS: Record<string, string> = { planned: 'Planned', approved: 'Approved', scheduled: 'Scheduled', published: 'Published', dropped: 'Dropped' };

type Post = {
  post_id: string; planned_on: string; platform: string; pillar: string; goal: string; title: string; notes: string | null;
  shows_people: string; status: string; owner_member_id: string; owner_name: string; is_mine: boolean; can_edit: boolean;
  copy_request_id: string | null; copy_status: string | null; copy_needed_by: string | null; copy_not_needed: boolean;
  design_request_id: string | null; design_status: string | null; design_needed_by: string | null; design_not_needed: boolean;
  consent_confirmed: boolean; consent_note: string | null; consent_link: string | null; consent_by_name: string | null;
  post_url: string | null; published_at: string | null; dropped_reason: string | null;
  reach: number | null; saves: number | null; shares: number | null; profile_visits: number | null; form_clicks: number | null;
  results_note: string | null; results_recorded_at: string | null; week_locked: boolean; slipped: boolean; results_due: boolean;
  can_approve: boolean; team: string; campaign_id: string | null; campaign_title: string | null; caption: string | null; send_time: string | null;
  sends: PostSend[]; pictures: Picture[];
};
type Linkable = { request_id: string; kind: string; team: string; title: string; status: string; needed_by: string };
type Context = {
  ok: boolean; canPlan: boolean; canLead: boolean; today: string; lockedWeeks: string[];
  owners: { member_id: string; display_name: string }[]; linkable: Linkable[];
  campaignsOnly: boolean; canConnect: boolean; accounts: Account[]; connection: Connection | null; campaigns: { id: string; title: string }[];
};
type Action = ReturnType<typeof useAction>;
type View = 'plan' | 'attention' | 'mine' | 'later';

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekStart = (day: string) => {
  const dow = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;  // Monday 0
  return addDays(day, -dow);
};
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** Working days (Mon to Fri) from a to b, not counting a. */
const workingDays = (a: string, b: string) => {
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); if (w !== 0 && w !== 6) n++; }
  return n;
};
/** What the post still needs before its next step, in words. */
const copyWaits = (p: Post) => !p.copy_not_needed && p.copy_status !== 'delivered';
const designWaits = (p: Post) => !p.design_not_needed && p.design_status !== 'delivered';

function needs(p: Post): string[] {
  const out: string[] = [];
  if (p.status === 'planned') {
    if (copyWaits(p)) out.push(p.copy_request_id ? 'Copy from Content Writing' : 'A copy brief');
    if (designWaits(p)) out.push(p.design_request_id ? 'Design from Graphic Design' : 'A design brief');
    if (out.length === 0) out.push(p.pillar === 'campaigns' ? 'Approval from Campaigns leadership or the SMM Lead' : 'The SMM Lead’s approval');
  }
  if ((p.status === 'planned' || p.status === 'approved') && p.shows_people !== 'none' && !p.consent_confirmed) {
    out.push(p.shows_people === 'children' ? 'Consent, confirmed by the SMM Lead' : 'Consent');
  }
  if (p.status === 'approved' && out.length === 0) out.push('Scheduling');
  if (p.status === 'scheduled') {
    if (p.sends.some(needsLook)) out.push('A look: it did not go out everywhere');
    else if (!p.sends.some(isSending)) out.push('The post link once it is live');
  }
  if (p.status === 'published' && !p.results_recorded_at) out.push('Results at 7 days');
  return out;
}

export function CalendarPage() {
  const [view, setView] = useState<View>('plan');
  const [planning, setPlanning] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const posts = useLoad(async () => { const r = await rpc<Post[]>('content_calendar'); return Array.isArray(r) ? r : []; }, []);
  const ctx = useLoad(() => rpc<Context>('content_calendar_context'), []);
  const action = useAction(async () => { await Promise.all([posts.reload(), ctx.reload()]); });
  const c = ctx.data && Array.isArray(ctx.data.lockedWeeks) ? ctx.data : null;
  const today = c?.today ?? istToday();
  const list = posts.data ?? [];
  const live = list.filter((p) => p.status !== 'dropped');
  const end = addDays(today, 13);
  const fortnight = live.filter((p) => p.planned_on >= today && p.planned_on <= end);
  const attention = live.filter((p) => p.slipped || p.results_due || (p.status === 'scheduled' && p.sends.some(needsLook)) || (p.status !== 'published' && p.shows_people !== 'none' && !p.consent_confirmed));
  const mine = live.filter((p) => p.is_mine && p.status !== 'published');
  const later = list.filter((p) => p.planned_on > end || p.status === 'dropped' || (p.status === 'published' && p.planned_on < today));
  const thisWeek = weekStart(today);
  const locked = (c?.lockedWeeks ?? []).includes(thisWeek) && (c?.lockedWeeks ?? []).includes(addDays(thisWeek, 7));
  const nextLockable = [thisWeek, addDays(thisWeek, 7)].find((w) => !(c?.lockedWeeks ?? []).includes(w) || !(c?.lockedWeeks ?? []).includes(addDays(w, 7)));
  const open = openId ? list.find((p) => p.post_id === openId) ?? null : null;

  const views: { value: View; label: string }[] = [
    { value: 'plan', label: 'Next two weeks' },
    { value: 'attention', label: `Needs attention${attention.length ? ` (${attention.length})` : ''}` },
    { value: 'mine', label: `Mine${mine.length ? ` (${mine.length})` : ''}` },
    { value: 'later', label: 'Later and past' }
  ];

  return (
    <div className="page page-wide box calendar">
      <PageHeader title="Content calendar"
        action={c?.canPlan ? <button type="button" className="btn btn-primary" onClick={() => setPlanning(today)}>Plan a post</button> : undefined}
        lead="The next two weeks of posts: each with its job, its copy and design requests, a consent check when it shows people, and its results." />
      {!planning && !openId && !connecting && <Notice notice={action.notice} />}
      {connecting && c && (
        <Drawer label="Connected accounts" onClose={() => setConnecting(false)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setConnecting(false)}>Close<span className="visually-hidden"> connected accounts</span></button>
          <Notice notice={action.notice} />
          <ConnectedAccounts accounts={c.accounts} connection={c.connection} action={action} reload={() => ctx.reload()} />
        </Drawer>
      )}

      {planning && c && (
        <Drawer label="Plan a post" onClose={() => setPlanning(null)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setPlanning(null)}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          <PostForm ctx={c} day={planning} action={action} onDone={(id) => { setPlanning(null); setOpenId(id); }} />
        </Drawer>
      )}
      {open && c && (
        <Drawer beside label="Post" onClose={() => setOpenId(null)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setOpenId(null)}>Close<span className="visually-hidden"> the post</span></button>
          <Notice notice={action.notice} />
          <PostRecord p={open} ctx={c} action={action} />
        </Drawer>
      )}

      {(posts.error && !posts.data) || (ctx.error && !ctx.data)
        ? <ErrorState message={posts.error ?? ctx.error ?? ''} onRetry={() => { void posts.reload(); void ctx.reload(); }} />
        : !posts.data || !ctx.data ? <PageBones label="Loading the calendar" />
        : (
          <div className="cal-wrap">
            {/* The side panel (Geometry Box D): the fortnight's numbers and the lock, beside the plan on a laptop. */}
            <aside className="cal-side" aria-label="This fortnight">
            <section className="stats" aria-label="Summary">
              <Stat label="Next two weeks" n={fortnight.length} hint={`${formatDate(today)} to ${formatDate(end)}`} />
              <Stat label="Ready to go" n={fortnight.filter((p) => p.status === 'scheduled').length} hint="Scheduled" />
              <Stat label="Slipped" n={live.filter((p) => p.slipped).length} hint="Date passed, not published" alert />
              <Stat label="Consent to confirm" n={live.filter((p) => p.status !== 'published' && p.shows_people !== 'none' && !p.consent_confirmed).length}
                hint="Shows people" alert />
            </section>
            <div className="calendar-lock">
              {locked
                ? <p className="muted"><strong>Locked</strong> for this week and next. {c?.canLead ? 'You can still change it.' : 'Only the SMM Lead adds, moves or drops posts.'}</p>
                : <p className="muted">This fortnight is not locked yet. The SMM Lead locks it every Monday.</p>}
              {c?.canLead && nextLockable && (
                <button type="button" className="btn btn-secondary" disabled={action.busy}
                  onClick={() => void action.run(() => rpc('lock_content_weeks', { p_week_start: nextLockable }),
                    `Locked the weeks of ${formatDate(nextLockable)} and ${formatDate(addDays(nextLockable, 7))}.`)}>
                  Lock the weeks of {formatDate(nextLockable)}
                </button>
              )}
            </div>
            <div className="calendar-lock">
              <p className="muted">{c?.accounts.some((a) => a.on) ? <><strong>Posts go out to</strong> {c.accounts.filter((a) => a.on).map((a) => a.name).join(', ')}.</> : 'No social account is connected yet.'}</p>
              {c?.canConnect && <button type="button" className="btn btn-secondary" onClick={() => setConnecting(true)}>Connected accounts</button>}
              <Link className="btn btn-text" to="/insights">Social insights</Link>
            </div>
            </aside>
            <div className="cal-main">
            <ViewSwitch label="Show" value={view} onChange={setView} options={views} />
            {view === 'plan'
              ? <ol className="cal-days" aria-label="The next two weeks">
                  {Array.from({ length: 14 }, (_, i) => addDays(today, i)).map((day) => {
                    const at = fortnight.filter((p) => p.planned_on === day);
                    return (
                      <li key={day} className={`cal-day${at.length === 0 ? ' is-empty' : ''}${day === today ? ' is-today' : ''}`} aria-label={`${dayLabel(day)}: ${at.length} ${at.length === 1 ? 'post' : 'posts'}`}>
                        <h2 className="cal-date"><b>{Number(day.slice(8, 10))}</b> <span>{weekdayOf(day)}</span><span className="visually-hidden"> {dayLabel(day)}</span></h2>
                        {at.length > 0 && <ul className="partner-list">{at.map((p) => <PostRow key={p.post_id} p={p} onOpen={setOpenId} />)}</ul>}
                        {c?.canPlan && (
                          <button type="button" className="btn btn-text cal-add" onClick={() => setPlanning(day)}>
                            Add<span className="visually-hidden"> a post on {dayLabel(day)}</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              : (() => {
                  const shown = view === 'attention' ? attention : view === 'mine' ? mine : later;
                  return shown.length === 0
                    ? <EmptyState title={view === 'attention' ? 'Nothing needs attention' : view === 'mine' ? 'No posts of yours' : 'Nothing here'}>
                        {view === 'attention' ? 'Slipped posts, consent to confirm and results due show here.'
                          : view === 'mine' ? 'Posts you own show here until they are published.' : 'Posts more than two weeks out, and past or dropped posts.'}
                      </EmptyState>
                    : <ul className="partner-list">{shown.map((p) => <PostRow key={p.post_id} p={p} onOpen={setOpenId} showDate />)}</ul>;
                })()}
            </div>
          </div>
        )}
    </div>
  );
}

function Stat({ label, n, hint, alert }: { label: string; n: number; hint: string; alert?: boolean }) {
  return (
    <div className={`stat${alert && n > 0 ? ' is-alert' : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-n">{n}</span>
      <span className="stat-hint">{hint}</span>
    </div>
  );
}

function PostRow({ p, onOpen, showDate }: { p: Post; onOpen: (id: string) => void; showDate?: boolean }) {
  const due = p.slipped || p.results_due;
  const n = needs(p);
  return (
    <li>
      <button type="button" className={`partner-row post-${p.status}${due ? ' is-due' : ''}`} onClick={() => onOpen(p.post_id)}>
        <span className="partner-name">{p.title}</span>
        <span className="subtle">{showDate ? `${formatDate(p.planned_on)} · ` : ''}{PLATFORMS[p.platform] ?? p.platform} · {GOALS[p.goal] ?? p.goal} · {STAGE_LABELS[p.status] ?? p.status}</span>
        <span className="partner-owner">{p.owner_name}{p.is_mine ? ' (you)' : ''}</span>
        {n.length > 0 && p.status !== 'dropped' && <span className="partner-next">Needs: {n.join(', ')}</span>}
        <span className="partner-flags">
          {p.slipped && <span className="badge-soft is-alert">Slipped</span>}
          {p.results_due && <span className="badge-soft is-alert">Results due</span>}
          {p.status === 'scheduled' && p.sends.some(needsLook) && <span className="badge-soft is-alert">Not sent</span>}
          {p.shows_people === 'children' && <span className="badge-soft">Shows children</span>}
          {p.shows_people !== 'none' && p.consent_confirmed && <span className="badge-soft">Consent confirmed</span>}
        </span>
      </button>
    </li>
  );
}

function PostForm({ ctx, day, action, onDone, post }: { ctx: Context; day: string; action: Action; onDone: (id: string) => void; post?: Post }) {
  const today = ctx.today ?? istToday();
  const [on, setOn] = useState(post?.planned_on ?? (day < today ? today : day));
  const [platform, setPlatform] = useState(post?.platform ?? 'instagram');
  const [pillar, setPillar] = useState(post?.pillar ?? (ctx.campaignsOnly ? 'campaigns' : 'impact'));
  const [campaign, setCampaign] = useState(post?.campaign_id ?? '');
  const campaignPost = ctx.campaignsOnly || post?.team === 'campaigns';
  const [goal, setGoal] = useState(post?.goal ?? 'recruit');
  const [title, setTitle] = useState(post?.title ?? '');
  const [notes, setNotes] = useState(post?.notes ?? '');
  const [shows, setShows] = useState(post?.shows_people ?? '');
  const [owner, setOwner] = useState('');
  const lockedDay = ctx.lockedWeeks.includes(weekStart(on)) && !ctx.canLead;
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      let id = post?.post_id ?? '';
      const ok = await action.run(async () => {
        if (post) {
          await rpc('update_content_post', {
            p_post_id: post.post_id, p_planned_on: on, p_platform: platform, p_pillar: pillar, p_goal: goal, p_title: title,
            p_shows_people: shows, p_notes: notes || null, p_campaign_id: pillar === 'campaigns' ? campaign || null : null
          });
        } else {
          const r = await rpc<{ postId: string }>('plan_content_post', {
            p_planned_on: on, p_platform: platform, p_pillar: pillar, p_goal: goal, p_title: title, p_shows_people: shows,
            p_notes: notes || null, p_owner_member_id: owner || null, p_campaign_id: pillar === 'campaigns' ? campaign || null : null
          });
          id = r.postId;
        }
      }, post ? 'Post saved.' : 'Post planned. Brief Content Writing and Graphic Design next.');
      if (ok) onDone(id);
    }}>
      <h2>{post ? 'Edit the post' : 'Plan a post'}</h2>
      <Field label="Title" hint="What the post is, in a few words.">
        <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={120} required />
      </Field>
      <div className="form-row">
        <Field label="Date" hint={lockedDay ? 'This week is locked: only the SMM Lead can add posts to it.' : 'Up to 8 weeks out.'}>
          <input type="date" value={on} min={today} max={addDays(today, 56)} onChange={(e) => setOn(e.target.value)} required />
        </Field>
        <Field label="Platform">
          <select value={platform} onChange={(e) => setPlatform(e.target.value)}>
            {Object.entries(PLATFORMS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Pillar">
          <select value={pillar} onChange={(e) => setPillar(e.target.value)}>
            {Object.entries(PILLARS).filter(([k]) => !campaignPost || k === 'campaigns').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Its job" hint="Every post has one.">
          <select value={goal} onChange={(e) => setGoal(e.target.value)}>
            {Object.entries(GOALS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
      </div>
      {pillar === 'campaigns' && (ctx.campaigns.length > 0 || post?.campaign_id) && (
        <Field label="Campaign" hint="Optional.">
          <select value={campaign} onChange={(e) => setCampaign(e.target.value)}>
            <option value="">No campaign</option>
            {post?.campaign_id && !ctx.campaigns.some((x) => x.id === post.campaign_id) && <option value={post.campaign_id}>{post.campaign_title}</option>}
            {ctx.campaigns.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </Field>
      )}
      <fieldset className="cal-shows">
        <legend>Who it shows</legend>
        <p className="field-hint">A post showing people needs consent before it can be scheduled. Never a child’s name, school or exact location.</p>
        {Object.entries(SHOWS).map(([k, l]) => (
          <label key={k} className="check"><input type="radio" name="shows" value={k} checked={shows === k} onChange={() => setShows(k)} required /> {l}</label>
        ))}
      </fieldset>
      <Field label="Notes" hint="Optional: the idea, references, the drive it comes from.">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={1000} />
      </Field>
      {!post && ctx.owners.length > 0 && (
        <Field label="Owner" hint="Leave as you to own it yourself.">
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Me</option>
            {ctx.owners.map((o) => <option key={o.member_id} value={o.member_id}>{o.display_name}</option>)}
          </select>
        </Field>
      )}
      <button type="submit" className="btn btn-primary" disabled={action.busy || !shows || lockedDay}>{post ? 'Save the post' : 'Plan the post'}</button>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="partner-section" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function PostRecord({ p, ctx, action }: { p: Post; ctx: Context; action: Action }) {
  const [editing, setEditing] = useState(false);
  const edit = p.can_edit;
  const closed = p.status === 'published' || p.status === 'dropped';
  const n = needs(p);
  const blocked = p.shows_people !== 'none' && !p.consent_confirmed;
  return (
    <article className="partner-record" aria-labelledby="post-title">
      <header className="partner-head">
        <h2 id="post-title">{p.title}</h2>
        <p className="subtle">{formatDate(p.planned_on)} · {PLATFORMS[p.platform]} · {PILLARS[p.pillar]} · {GOALS[p.goal]} {p.campaign_title ? ` · ${p.campaign_title}` : ''} · owner {p.owner_name}</p>
        {p.status !== 'dropped' && (
          <ol className="stage-track cal-track" aria-label={`Stage: ${STAGE_LABELS[p.status]}`}>
            {STAGES.map((s, i) => {
              const at = STAGES.indexOf(p.status);
              return (
                <li key={s} className={i < at ? 'is-past' : i === at ? 'is-now' : ''} aria-current={i === at ? 'step' : undefined}>
                  <span className="stage-label">{STAGE_LABELS[s]}</span>
                </li>
              );
            })}
          </ol>
        )}
        {p.status === 'dropped' && <p className="notice">Dropped: {p.dropped_reason}</p>}
        {!closed && n.length > 0 && <p className="muted"><strong>Still needs:</strong> {n.join(', ')}.</p>}
        {p.week_locked && !closed && <p className="muted">This week is locked{ctx.canLead ? '.' : ': only the SMM Lead moves or drops it.'}</p>}
        <p className="muted">Shows: {SHOWS[p.shows_people]}</p>
        {p.notes && <p className="muted">{p.notes}</p>}
      </header>

      {edit && p.status === 'planned' && (
        editing
          ? <PostForm ctx={ctx} day={p.planned_on} post={p} action={action} onDone={() => setEditing(false)} />
          : <div className="actions"><button type="button" className="btn btn-text" onClick={() => setEditing(true)}>Edit the post</button></div>
      )}

      <Section title="Copy and design">
        <Brief p={p} kind="copy" edit={edit && p.status === 'planned'} ctx={ctx} action={action} />
        <Brief p={p} kind="design" edit={edit && p.status === 'planned'} ctx={ctx} action={action} />
      </Section>

      <Section title="What goes out">
        <SendDetails key={p.post_id} p={p} accounts={ctx.accounts} edit={edit && p.status === 'planned'} action={action} />
      </Section>

      {p.status !== 'dropped' && (
        <Section title="Links that count">
          <PostLinks key={p.post_id} postId={p.post_id} platform={p.platform} edit={edit} action={action} />
        </Section>
      )}

      {p.shows_people !== 'none' && <Consent p={p} ctx={ctx} edit={edit} action={action} />}

      {edit && !closed && (
        <Section title="Next step">
          <div className="actions">
            {p.status === 'planned' && p.can_approve && (
              <button type="button" className="btn btn-primary" disabled={action.busy || copyWaits(p) || designWaits(p)}
                onClick={() => void action.run(() => rpc('approve_content_post', { p_post_id: p.post_id, p_note: null }), p.sends.length ? 'Post approved. The portal sends it at the planned time.' : 'Post approved.')}>Approve</button>
            )}
            {p.status === 'approved' && (
              <button type="button" className="btn btn-primary" disabled={action.busy || blocked}
                onClick={() => void action.run(() => rpc('schedule_content_post', { p_post_id: p.post_id }), p.sends.length ? 'The portal sends it at the planned time.' : 'Marked as scheduled.')}>
                {p.sends.length ? 'Send it at the planned time' : 'Mark as scheduled'}
              </button>
            )}
          </div>
          {p.status === 'approved' && blocked && <p className="muted">Confirm consent first: this post shows people.</p>}
          {p.status === 'planned' && !p.can_approve && <p className="muted">{p.pillar === 'campaigns' ? 'Campaigns leadership or the SMM Lead approves' : 'The SMM Lead approves'} once copy and design are delivered.</p>}
          {p.status === 'scheduled' && (p.sends.some(isSending)
            ? <p className="muted">Nothing to do: the portal sends it and adds the link itself.</p>
            : <Publish p={p} action={action} />)}
          {p.can_approve && (p.status === 'approved' || (p.status === 'scheduled' && !p.sends.some((s) => ['handing', 'handed', 'sent', 'unsure'].includes(s.status)))) && <SendBack p={p} action={action} />}
          {(!p.week_locked || ctx.canLead) && !p.sends.some((s) => ['handing', 'handed', 'sent', 'unsure'].includes(s.status)) && <DropPost p={p} action={action} />}
        </Section>
      )}

      {p.status === 'published' && <Results p={p} edit={edit} action={action} />}
    </article>
  );
}

function Brief({ p, kind, edit, ctx, action }: { p: Post; kind: 'copy' | 'design'; edit: boolean; ctx: Context; action: Action }) {
  const [mode, setMode] = useState<'' | 'send' | 'link'>('');
  const [brief, setBrief] = useState('');
  const [needed, setNeeded] = useState('');
  const [link, setLink] = useState('');
  const [existing, setExisting] = useState('');
  const who = kind === 'copy' ? 'Content Writing' : 'Graphic Design';
  const id = kind === 'copy' ? p.copy_request_id : p.design_request_id;
  const status = kind === 'copy' ? p.copy_status : p.design_status;
  const neededBy = kind === 'copy' ? p.copy_needed_by : p.design_needed_by;
  const notNeeded = kind === 'copy' ? p.copy_not_needed : p.design_not_needed;
  const today = ctx.today ?? istToday();
  const short = kind === 'design' && needed && workingDays(today, p.planned_on) < 5;
  const options = ctx.linkable.filter((r) => r.kind === kind && r.team === p.team);
  return (
    <div className="cal-brief">
      <p>
        <strong>{kind === 'copy' ? 'Copy' : 'Design'}:</strong>{' '}
        {notNeeded ? 'not needed' : id ? <>request {id}, needed by {formatDate(neededBy)} <Status value={status} /></> : `not briefed to ${who} yet`}
      </p>
      {edit && (
        <div className="actions">
          <button type="button" className="btn btn-text" onClick={() => setMode(mode === 'send' ? '' : 'send')}>{id ? 'Send a new brief' : `Brief ${who}`}</button>
          {options.length > 0 && <button type="button" className="btn btn-text" onClick={() => setMode(mode === 'link' ? '' : 'link')}>Link a request already sent</button>}
          {!notNeeded
            ? <button type="button" className="btn btn-text" disabled={action.busy}
                onClick={() => void action.run(() => rpc('link_content_request', { p_post_id: p.post_id, p_kind: kind, p_request_id: null, p_not_needed: true }),
                  `${kind === 'copy' ? 'Copy' : 'Design'} marked as not needed.`)}>Not needed</button>
            : <button type="button" className="btn btn-text" disabled={action.busy}
                onClick={() => void action.run(() => rpc('link_content_request', { p_post_id: p.post_id, p_kind: kind, p_request_id: null, p_not_needed: false }),
                  `${kind === 'copy' ? 'Copy' : 'Design'} is needed again.`)}>It is needed</button>}
        </div>
      )}
      {edit && mode === 'send' && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('brief_content_post', { p_post_id: p.post_id, p_kind: kind, p_brief: brief, p_needed_by: needed, p_link_url: link || null }),
            `Brief sent to ${who}.`)) { setMode(''); setBrief(''); }
        }}>
          <Field label={`Brief for ${who}`} hint={kind === 'copy' ? 'Purpose, platform, tone, the call to action. Ask for alt text if there are images.'
            : 'Purpose, size, the final copy and alt text, references. Photos only with consent.'}>
            <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={4} minLength={20} maxLength={2000} required />
          </Field>
          <div className="form-row">
            <Field label="Needed by"><input type="date" value={needed} min={today} max={p.planned_on} onChange={(e) => setNeeded(e.target.value)} required /></Field>
            <Field label="Link" hint="Optional: the shared folder."><input type="url" value={link} onChange={(e) => setLink(e.target.value)} pattern="https://.*" /></Field>
          </div>
          {short && <p className="notice">Graphic Design asks for at least 5 working days before the post date. This post is sooner.</p>}
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Send the brief</button>
        </form>
      )}
      {edit && mode === 'link' && (
        <form className="form form-row" onSubmit={async (e) => {
          e.preventDefault();
          if (await action.run(() => rpc('link_content_request', { p_post_id: p.post_id, p_kind: kind, p_request_id: existing, p_not_needed: false }),
            'Request linked.')) setMode('');
        }}>
          <Field label="Request">
            <select value={existing} onChange={(e) => setExisting(e.target.value)} required>
              <option value="">Choose a request</option>
              {options.map((r) => <option key={r.request_id} value={r.request_id}>{r.request_id}: {r.title} ({humanize(r.status)})</option>)}
            </select>
          </Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy || !existing}>Link it</button>
        </form>
      )}
    </div>
  );
}

function Consent({ p, ctx, edit, action }: { p: Post; ctx: Context; edit: boolean; action: Action }) {
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [noDetails, setNoDetails] = useState(false);
  const children = p.shows_people === 'children';
  const canConfirm = edit && (p.status === 'planned' || p.status === 'approved') && (!children || ctx.canLead);
  return (
    <Section title="Consent check">
      {p.consent_confirmed
        ? <p>Confirmed by {p.consent_by_name}: {p.consent_note}{p.consent_link && <> · <DriveLink url={p.consent_link} label="where it is kept" /></>}</p>
        : <p className="muted">{children ? 'This post shows children. Only the SMM Lead or the board confirms consent, and that no child’s name, school or exact location shows.'
            : 'This post shows people. Confirm where their consent is kept before scheduling.'}</p>}
      {canConfirm && !p.consent_confirmed && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          await action.run(() => rpc('confirm_content_consent', { p_post_id: p.post_id, p_note: note, p_link: link || null, p_no_child_details: noDetails }),
            'Consent confirmed.');
        }}>
          <Field label="Where the consent is kept" hint="For example: guardian forms in the drive’s folder.">
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required />
          </Field>
          <Field label="Link" hint="Optional."><input type="url" value={link} onChange={(e) => setLink(e.target.value)} pattern="https://.*" /></Field>
          {children && (
            <label className="check"><input type="checkbox" checked={noDetails} onChange={(e) => setNoDetails(e.target.checked)} required />
              No child’s name, school name or exact location shows in the post</label>
          )}
          <button type="submit" className="btn btn-secondary" disabled={action.busy || (children && !noDetails)}>Confirm consent</button>
        </form>
      )}
    </Section>
  );
}

function Publish({ p, action }: { p: Post; action: Action }) {
  const [url, setUrl] = useState('');
  return (
    <form className="form form-row" onSubmit={async (e) => {
      e.preventDefault();
      await action.run(() => rpc('publish_content_post', { p_post_id: p.post_id, p_post_url: url }), 'Published. Record the results at 7 days.');
    }}>
      <Field label="Link to the live post"><input type="url" value={url} onChange={(e) => setUrl(e.target.value)} pattern="https://.*" required /></Field>
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Mark as published</button>
    </form>
  );
}

function SendBack({ p, action }: { p: Post; action: Action }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  return open ? (
    <form className="form form-row" onSubmit={async (e) => {
      e.preventDefault();
      if (await action.run(() => rpc('send_back_content_post', { p_post_id: p.post_id, p_note: note }), 'Sent back to Planned.')) setOpen(false);
    }}>
      <Field label="What needs to change"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={300} required /></Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy}>Send back</button>
    </form>
  ) : <div className="actions"><button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Send back to Planned</button></div>;
}

function DropPost({ p, action }: { p: Post; action: Action }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return open ? (
    <form className="form form-row" onSubmit={async (e) => {
      e.preventDefault();
      if (await action.run(() => rpc('drop_content_post', { p_post_id: p.post_id, p_reason: reason }), 'Post dropped.')) setOpen(false);
    }}>
      <Field label="Why it is dropped"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={4} maxLength={300} required /></Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy}>Drop the post</button>
    </form>
  ) : <div className="actions"><button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Drop this post</button></div>;
}

const RESULT_FIELDS: { key: 'reach' | 'saves' | 'shares' | 'profile_visits' | 'form_clicks'; label: string }[] = [
  { key: 'reach', label: 'Reach' }, { key: 'saves', label: 'Saves' }, { key: 'shares', label: 'Shares' },
  { key: 'profile_visits', label: 'Profile visits' }, { key: 'form_clicks', label: 'Volunteer form clicks' }
];

function Results({ p, edit, action }: { p: Post; edit: boolean; action: Action }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(RESULT_FIELDS.map((f) => [f.key, p[f.key] === null ? '' : String(p[f.key])])));
  const [note, setNote] = useState(p.results_note ?? '');
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  return (
    <Section title="Results">
      {p.post_url && <p><DriveLink url={p.post_url} label="The live post" />, published {formatDate(p.published_at)}</p>}
      {p.sends.some((s) => s.status === 'sent') && <PostNumbers postId={p.post_id} />}
      {p.results_recorded_at
        ? <dl className="partner-facts">{RESULT_FIELDS.map((f) => <div key={f.key} className="cal-fact"><dt>{f.label}</dt><dd>{p[f.key] ?? '—'}</dd></div>)}</dl>
        : <p className="muted">{p.results_due ? 'Seven days have passed: record the results now.' : p.sends.some((s) => s.status === 'sent') ? 'Reach, saves and shares fill in by themselves after 7 days. You can also type them.' : 'Record the results 7 days after posting.'}</p>}
      {edit && (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          await action.run(() => rpc('record_content_results', {
            p_post_id: p.post_id, p_reach: num(values.reach), p_saves: num(values.saves), p_shares: num(values.shares),
            p_profile_visits: num(values.profile_visits), p_form_clicks: num(values.form_clicks), p_note: note || null
          }), 'Results saved.');
        }}>
          <div className="cal-results">
            {RESULT_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <input type="number" inputMode="numeric" min={0} step={1} value={values[f.key]} required={f.key === 'reach'}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
              </Field>
            ))}
          </div>
          <Field label="What worked" hint="Optional."><input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>{p.results_recorded_at ? 'Update the results' : 'Save the results'}</button>
        </form>
      )}
    </Section>
  );
}
