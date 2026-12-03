import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile } from '../lib/session';
import { formatDate, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

type Level = 'department' | 'operations' | 'io_director' | 'board';
type Category = 'operations' | 'people' | 'money' | 'legal' | 'reputation_safety';
export type Issue = {
  issue_id: string; department_id: string; category: Category; title: string; details: string; level: Level;
  status: 'open' | 'settled'; raised_by_member_id: string; raised_at: string; went_direct_to_board: boolean;
  level_entered_at: string; first_response_at: string | null; board_tag: 'allowed' | 'unauthorised' | null;
  settled_at: string | null; outcome: string | null;
};
type IssueEvent = { issue_id: string; kind: string; actor_member_id: string; from_level: string | null; to_level: string | null; note: string; created_at: string };
type DigestItem = { issueId: string; title: string; departmentId: string; level?: Level; outcome?: string; overdue?: boolean };
type Digest = { decisionsNeeded: DigestItem[]; settled: DigestItem[]; open: DigestItem[]; unauthorised: number; raised: number; respondedIn24h: number };

const HOUR = 3_600_000;
const LEVELS: Level[] = ['department', 'operations', 'io_director', 'board'];
const LEVEL_NAME: Record<Level, string> = { department: 'Department head', operations: 'IO Manager', io_director: 'IO Director', board: 'The board' };
const NEXT: Record<Level, Level> = { department: 'operations', operations: 'io_director', io_director: 'board', board: 'board' };
const CATEGORY: Record<Category, { label: string; hint: string }> = {
  operations: { label: 'Day-to-day', hint: 'Scheduling, turnout, deadlines, disagreements between teams' },
  people: { label: 'People', hint: 'A conflict, welfare concern or complaint about someone. HR is told too' },
  money: { label: 'Money', hint: 'Any spend, donation or payment. No limit is set yet' },
  legal: { label: 'Legal or registration', hint: 'Legal standing, registration or a signed agreement' },
  reputation_safety: { label: 'Reputation or safety', hint: 'A media issue, a partner complaint that could go public, someone’s safety' }
};
const BOARD_CATEGORIES: Category[] = ['money', 'legal', 'reputation_safety'];
const HEAD_ROLES = ['department_director', 'department_manager', 'acting_manager'];
const ISSUE_COLUMNS = 'issue_id, department_id, category, title, details, level, status, raised_by_member_id, raised_at, went_direct_to_board, level_entered_at, first_response_at, board_tag, settled_at, outcome';

function useIssueRights() {
  const profile = useProfile();
  const { byId } = useDepartments();
  const roles = profile.roles;
  const has = (code: string) => roles.some((r) => r.roleCode === code);
  const heads = [...new Set(roles.filter((r) => HEAD_ROLES.includes(r.roleCode) && r.departmentId).map((r) => r.departmentId!))];
  const io = has('integrated_operations');
  const ioDirector = has('integrated_operations_director');
  const board = has('executive_council') || has('managing_trustee');
  const anyDept = io || board || has('hr_admin');
  const raiseIn = anyDept ? Object.keys(byId).filter((d) => byId[d]?.status !== 'inactive') : heads;
  const handles = (i: Issue) => i.status === 'open' && (i.level === 'department' ? heads.includes(i.department_id) : i.level === 'operations' ? io && !ioDirector : i.level === 'io_director' ? ioDirector : board);
  return { me: profile.member.memberId, raiseIn, handles, board, digest: io || board };
}

/** "in 5 h", "3 h overdue", "in 2 days". */
function due(at: number, now: number): { text: string; late: boolean } {
  const diff = at - now;
  const hours = Math.round(Math.abs(diff) / HOUR);
  const span = hours >= 48 ? `${Math.round(hours / 24)} days` : `${Math.max(hours, 1)} h`;
  return diff >= 0 ? { text: `due in ${span}`, late: false } : { text: `${span} overdue`, late: true };
}

/**
 * Feature E: one place for issues, with the ladder from the Integrated Operations plan.
 * Department head -> IO Manager -> IO Director -> the board (2026-12-03). First response within 24 hours;
 * settled, or sent up with a recommendation, within 48 hours at each level. The board tags
 * what reaches it as allowed or unauthorised and sends unauthorised issues back.
 */
export function IssuesPage() {
  const rights = useIssueRights();
  const [raising, setRaising] = useState(false);
  const { data, error, loading, reload } = useLoad(async () => {
    const since = new Date(Date.now() - 30 * 24 * HOUR).toISOString();
    const [open, settled] = await Promise.all([
      rows<Issue>(supabase.from('issues').select(ISSUE_COLUMNS).eq('status', 'open').order('raised_at').range(0, 199)),
      rows<Issue>(supabase.from('issues').select(ISSUE_COLUMNS).eq('status', 'settled').gte('settled_at', since).order('settled_at', { ascending: false }).range(0, 99))
    ]);
    const ids = [...open, ...settled].map((i) => i.issue_id);
    const events = ids.length ? await rows<IssueEvent>(supabase.from('issue_events')
      .select('issue_id, kind, actor_member_id, from_level, to_level, note, created_at').in('issue_id', ids).order('created_at').range(0, 999)) : [];
    return { open: open.filter((i) => i.status === 'open'), settled: settled.filter((i) => i.status === 'settled'), events };
  }, []);
  const action = useAction(reload);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const now = Date.now();
  const open = [...(data?.open ?? [])].sort((a, b) => a.raised_at.localeCompare(b.raised_at));
  const mine = open.filter(rights.handles);
  const others = open.filter((i) => !rights.handles(i));
  const card = (i: Issue) => (
    <li key={i.issue_id}>
      <IssueCard issue={i} now={now} handles={rights.handles(i)} action={action}
        events={(data?.events ?? []).filter((e) => e.issue_id === i.issue_id)} />
    </li>
  );

  return (
    <div className="page">
      <PageHeader eyebrow="Issues" title="Issues and the escalation ladder"
        action={rights.raiseIn.length > 0 && !raising ? <button type="button" className="btn btn-primary" onClick={() => setRaising(true)}>Raise an issue</button> : undefined}
        lead="Settle issues at the lowest level that can. Reply within 24 hours; settle, or send up with a recommendation, within 48. Only money, legal and safety issues go straight to the board." />
      <Notice notice={action.notice} />
      {rights.raiseIn.length > 0 && raising && <RaiseForm depts={rights.raiseIn} board={rights.board} action={action} onDone={() => setRaising(false)} />}

      <ol className="ladder" aria-label="Open issues at each level of the ladder">
        {LEVELS.map((l) => (
          <li key={l} className="ladder-step">
            <span className="ladder-count">{open.filter((i) => i.level === l).length}</span>
            <span className="ladder-name">{LEVEL_NAME[l]}</span>
          </li>
        ))}
      </ol>

      {loading && !data ? <SkeletonList label="Loading issues" /> : (
        <>
          <section aria-labelledby="mine-heading">
            <h2 id="mine-heading">With you ({mine.length})</h2>
            {mine.length === 0
              ? <EmptyState title="Nothing waiting on you">Issues at your level of the ladder appear here, oldest first.</EmptyState>
              : <ul className="issue-list">{mine.map(card)}</ul>}
          </section>
          {others.length > 0 && (
            <section aria-labelledby="others-heading">
              <h2 id="others-heading">Elsewhere on the ladder ({others.length})</h2>
              <ul className="issue-list">{others.map(card)}</ul>
            </section>
          )}
          {(data?.settled.length ?? 0) > 0 && (
            <section aria-labelledby="settled-heading">
              <h2 id="settled-heading">Settled in the last 30 days</h2>
              <ul className="issue-list">{data!.settled.map(card)}</ul>
            </section>
          )}
          {rights.digest && <FridayDigest />}
        </>
      )}
    </div>
  );
}

function IssueCard({ issue: i, now, handles, action, events }: {
  issue: Issue; now: number; handles: boolean; action: ReturnType<typeof useAction>; events: IssueEvent[];
}) {
  const { byId } = useDepartments();
  const [mode, setMode] = useState<null | 'reply' | 'up' | 'settle' | 'allowed' | 'unauthorised'>(null);
  const [text, setText] = useState('');
  const firstDue = due(new Date(i.raised_at).getTime() + 24 * HOUR, now);
  const settleDue = due(new Date(i.level_entered_at).getTime() + 48 * HOUR, now);
  const untagged = i.level === 'board' && !i.board_tag;
  const open = (m: NonNullable<typeof mode>) => { setMode(m); setText(''); };
  const FORMS = {
    reply: { label: 'Your reply', min: 2, button: 'Send reply', rpc: 'respond_to_issue', key: 'p_note', done: 'Reply sent.' },
    up: { label: 'Your recommendation (10+ characters)', min: 10, button: `Send up to ${NEXT[i.level] === 'board' ? 'the board' : `the ${LEVEL_NAME[NEXT[i.level]]}`}`, rpc: 'escalate_issue', key: 'p_recommendation', done: 'Sent up the ladder.' },
    settle: { label: 'How it was settled (10+ characters)', min: 10, button: 'Mark settled', rpc: 'settle_issue', key: 'p_outcome', done: 'Issue settled.' },
    allowed: { label: 'Note', min: 2, button: 'Tag allowed', rpc: 'tag_board_issue', key: 'p_note', done: 'Tagged allowed.' },
    unauthorised: { label: 'Why it isn’t board business (10+ characters)', min: 10, button: 'Send back to the IO Manager', rpc: 'tag_board_issue', key: 'p_note', done: 'Sent back to the ladder.' }
  } as const;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mode) return;
    const f = FORMS[mode];
    const params: Record<string, unknown> = { p_issue_id: i.issue_id, [f.key]: text };
    if (mode === 'allowed' || mode === 'unauthorised') params.p_tag = mode;
    if (await action.run(() => rpc(f.rpc, params), f.done)) setMode(null);
  }

  return (
    <article className={`issue${i.status === 'settled' ? ' is-settled' : ''}`} aria-labelledby={`issue-${i.issue_id}`}>
      <div className="issue-head">
        <h3 id={`issue-${i.issue_id}`}>{i.title}</h3>
        <span className="issue-level">{i.status === 'settled' ? 'Settled' : LEVEL_NAME[i.level]}</span>
      </div>
      <p className="issue-meta">
        {departmentName(byId, i.department_id)} · {CATEGORY[i.category].label} · raised {formatDate(i.raised_at)}
        {i.went_direct_to_board ? ' · went straight to the board' : ''}
        {i.board_tag ? ` · board: ${i.board_tag}` : ''}
      </p>
      <p className="issue-details">{i.details}</p>
      {i.status === 'open' ? (
        <p className="issue-timers">
          {i.first_response_at ? <span>Answered {formatDate(i.first_response_at)}</span>
            : <span className={firstDue.late ? 'flag-overdue' : undefined}>First response {firstDue.text}</span>}
          <span className={settleDue.late ? 'flag-overdue' : undefined}>Settle or send up: {settleDue.text}</span>
        </p>
      ) : <p className="issue-outcome"><strong>Outcome:</strong> {i.outcome}</p>}

      {events.length > 1 && (
        <details className="issue-history">
          <summary>History ({events.length})</summary>
          <ol>
            {events.map((e, n) => (
              <li key={n}><span className="issue-when">{formatDate(e.created_at)}</span> {eventText(e)}</li>
            ))}
          </ol>
        </details>
      )}

      {handles && !mode && (
        <div className="actions">
          {untagged ? <>
            <button type="button" className="btn btn-primary" onClick={() => open('allowed')}>Board business</button>
            <button type="button" className="btn btn-secondary" onClick={() => open('unauthorised')}>Not board business</button>
          </> : <>
            <button type="button" className="btn btn-primary" onClick={() => open('settle')}>Settle</button>
            {i.level !== 'board' && <button type="button" className="btn btn-secondary" onClick={() => open('up')}>Send up</button>}
            <button type="button" className="btn btn-text" onClick={() => open('reply')}>Reply</button>
          </>}
        </div>
      )}
      {mode && (
        <form className="form issue-form" onSubmit={(e) => void submit(e)}>
          <Field label={FORMS[mode].label}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} minLength={FORMS[mode].min} maxLength={1000} rows={3} required autoFocus />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>{FORMS[mode].button}</button>
            <button type="button" className="btn btn-text" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
    </article>
  );
}

function eventText(e: IssueEvent): string {
  const to = e.to_level ? LEVEL_NAME[e.to_level as Level] : '';
  switch (e.kind) {
    case 'raised': return `Raised with ${to.toLowerCase()}.`;
    case 'escalated': return `Sent up to ${to === 'The board' ? 'the board' : `the ${to}`}. Recommendation: ${e.note}`;
    case 'tagged_allowed': return `The board took it as its business. ${e.note}`;
    case 'sent_back': return `The board sent it back to the IO Manager. Cause: ${e.note}`;
    case 'settled': return `Settled: ${e.note}`;
    default: return `Reply: ${e.note}`;
  }
}

function RaiseForm({ depts, board, action, onDone }: { depts: string[]; board: boolean; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const { byId } = useDepartments();
  const [dept, setDept] = useState(depts[0] ?? '');
  const [category, setCategory] = useState<Category>('operations');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [toBoard, setToBoard] = useState(false);
  const boardAllowed = board || BOARD_CATEGORIES.includes(category);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('raise_issue', { p_department_id: dept, p_category: category, p_title: title, p_details: details,
      p_to_board: boardAllowed && toBoard }), boardAllowed && toBoard ? 'Issue sent to the board.' : 'Issue raised with the department head.');
    if (ok) onDone();
  }

  return (
    <section className="card" aria-labelledby="raise-heading">
      <h2 id="raise-heading">Raise an issue</h2>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Field label="Department">
          <select value={dept} onChange={(e) => setDept(e.target.value)} required>
            {depts.map((d) => <option key={d} value={d}>{departmentName(byId, d)}</option>)}
          </select>
        </Field>
        <fieldset className="checkbox-group">
          <legend>What kind of issue?</legend>
          {(Object.keys(CATEGORY) as Category[]).map((c) => (
            <label key={c} className="check-row issue-category">
              <input type="radio" name="issue-category" value={c} checked={category === c} onChange={() => setCategory(c)} />
              <span><strong>{CATEGORY[c].label}</strong><span className="muted">{CATEGORY[c].hint}</span></span>
            </label>
          ))}
        </fieldset>
        <Field label="Title (5 to 120 characters)">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={5} maxLength={120} required />
        </Field>
        <Field label="What happened (10+ characters)">
          <textarea value={details} onChange={(e) => setDetails(e.target.value)} minLength={10} maxLength={2000} rows={4} required />
        </Field>
        {boardAllowed && (
          <label className="check-row">
            <input type="checkbox" checked={toBoard} onChange={(e) => setToBoard(e.target.checked)} />
            <span>{board ? 'Log it at board level (a call or message that came to the board)' : 'Send straight to the board'}</span>
          </label>
        )}
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Raise it</button>
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

function FridayDigest() {
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad(() => rpc<Digest>('issue_digest'), []);
  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (loading && !data) return <SkeletonList count={1} label="Loading the Friday digest" />;
  const d = data!;
  const item = (x: DigestItem) => <li key={x.issueId}><strong>{x.title}</strong> · {departmentName(byId, x.departmentId)}
    {x.outcome ? ` · ${x.outcome}` : ''}{x.level ? ` · ${LEVEL_NAME[x.level]}` : ''}{x.overdue ? <span className="flag-overdue"> · overdue</span> : null}</li>;
  return (
    <section className="card digest" aria-labelledby="digest-heading">
      <h2 id="digest-heading">Friday digest</h2>
      <p className="muted">The last 7 days, for the board by 6 pm Friday. {d.raised} raised, {d.respondedIn24h} answered within 24 hours,
        {' '}{d.unauthorised} unauthorised {d.unauthorised === 1 ? 'escalation' : 'escalations'}.</p>
      <h3>Decisions needed ({d.decisionsNeeded.length})</h3>
      {d.decisionsNeeded.length ? <ul>{d.decisionsNeeded.map(item)}</ul> : <p className="muted">None.</p>}
      <h3>Settled ({d.settled.length})</h3>
      {d.settled.length ? <ul>{d.settled.map(item)}</ul> : <p className="muted">None this week.</p>}
      <h3>Still open ({d.open.length})</h3>
      {d.open.length ? <ul>{d.open.map(item)}</ul> : <p className="muted">None.</p>}
    </section>
  );
}
