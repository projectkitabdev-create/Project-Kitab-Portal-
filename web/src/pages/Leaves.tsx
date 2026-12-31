import { useState, type FormEvent } from 'react';
import { useCanSeeAllLeaves, useHrDepartments } from '../lib/access';
import { DateSlip } from '../components/DateSlip';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { RecordSheet } from '../components/RecordHistory';

type Kind = 'personal' | 'medical' | 'exams' | 'family' | 'other';
export type Leave = {
  leave_id: string; ref: string; member_id: string; member_name: string; department_id: string | null; kind: Kind;
  starts_on: string; ends_on: string; reason: string; status: 'pending' | 'approved' | 'declined' | 'withdrawn';
  requested_at: string; decided_at: string | null; decided_by_name: string | null; decision_note: string | null;
  mine: boolean; can_decide: boolean;
};

const KIND: Record<Kind, string> = { personal: 'Personal', medical: 'Medical', exams: 'Exams', family: 'Family', other: 'Other' };
/** Today as YYYY-MM-DD in the member's own time zone. */
const today = () => new Date().toLocaleDateString('en-CA');
const days = (l: Leave) => Math.round((Date.parse(l.ends_on) - Date.parse(l.starts_on)) / 86_400_000) + 1;
const span = (l: Leave) => l.starts_on === l.ends_on ? formatDate(l.starts_on) : `${formatDate(l.starts_on)} to ${formatDate(l.ends_on)}`;

/**
 * Leave: any member asks for it; HR approves or declines (never their own); department
 * managers and above see everyone's, so they can plan around who is away.
 */
export function LeavesPage() {
  const everyone = useCanSeeAllLeaves();
  // Department HR sees and decides its own departments' leave (migration 6600); api.leaves() sends only those.
  const hrDepartments = useHrDepartments();
  const hrOnly = !everyone && hrDepartments.length > 0;
  const all = everyone || hrOnly;
  const [asking, setAsking] = useState(() => new URLSearchParams(window.location.search).has('new'));
  const [openRef, setOpenRef] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => rpc<Leave[]>('leaves'), []);
  const action = useAction(reload);

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const list = data ?? [];
  const now = today();
  const mine = list.filter((l) => l.mine);
  const toDecide = list.filter((l) => l.can_decide);
  const away = list.filter((l) => !l.mine && l.status === 'approved' && l.ends_on >= now).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  const waiting = list.filter((l) => !l.mine && l.status === 'pending' && !l.can_decide);
  const card = (l: Leave) => <li key={l.leave_id}><LeaveCard leave={l} action={action} onOpen={() => setOpenRef(l.ref)} /></li>;

  return (
    <div className="page box two-up">
      <PageHeader title="Leave"
        action={!asking ? <button type="button" className="btn btn-primary" onClick={() => setAsking(true)}>Ask for leave</button> : undefined}
        lead={hrOnly ? 'Ask for time away, and see who is away in the departments you are HR for. You approve or decline their requests.'
          : all ? 'Ask for time away, and see who is away across the organisation. HR approves or declines each request.'
          : 'Ask for time away. HR approves or declines it, and you are told here and in your inbox.'} />
      <Notice notice={action.notice} />
      {asking && <AskForm action={action} onDone={() => setAsking(false)} />}

      {loading && !data ? <PageBones label="Loading leave" /> : (
        <>
          {toDecide.length > 0 && (
            <section aria-labelledby="decide-heading">
              <h2 id="decide-heading">Waiting for your decision ({toDecide.length})</h2>
              <ul className="issue-list">{toDecide.map(card)}</ul>
            </section>
          )}
          <section aria-labelledby="mine-heading">
            <h2 id="mine-heading">Your leave</h2>
            {mine.length === 0
              ? <EmptyState title="No leave asked for yet">When you need time away, ask here. Give the dates and a short reason.</EmptyState>
              : <ul className="issue-list">{mine.map(card)}</ul>}
          </section>
          {all && (
            <>
              <section aria-labelledby="away-heading">
                <h2 id="away-heading">Away now and coming up ({away.length})</h2>
                {away.length === 0 ? <p className="muted">No one has approved leave from today onwards.</p>
                  : <ul className="issue-list">{away.map(card)}</ul>}
              </section>
              {waiting.length > 0 && (
                <section aria-labelledby="waiting-heading">
                  <h2 id="waiting-heading">Waiting for HR ({waiting.length})</h2>
                  <ul className="issue-list">{waiting.map(card)}</ul>
                </section>
              )}
            </>
          )}
        </>
      )}

      {openRef && (
        <Drawer beside label={`Record ${openRef}`} onClose={() => setOpenRef(null)}>
          <RecordSheet recordRef={openRef} onClose={() => setOpenRef(null)} />
        </Drawer>
      )}
    </div>
  );
}

function LeaveCard({ leave: l, action, onOpen }: { leave: Leave; action: ReturnType<typeof useAction>; onOpen: () => void }) {
  const { byId } = useDepartments();
  const [mode, setMode] = useState<null | 'approved' | 'declined'>(null);
  const [note, setNote] = useState('');
  const n = days(l);
  const canWithdraw = l.mine && (l.status === 'pending' || l.status === 'approved') && l.starts_on > today();
  const closed = l.status === 'declined' || l.status === 'withdrawn' || l.ends_on < today();

  async function decide(e: FormEvent) {
    e.preventDefault();
    if (!mode) return;
    if (await action.run(() => rpc('decide_leave', { p_leave_id: l.leave_id, p_decision: mode, p_note: note }),
      mode === 'approved' ? `${l.ref} approved.` : `${l.ref} declined.`)) setMode(null);
  }

  return (
    <article className={`issue leave has-slip${closed ? ' is-settled' : ''}`} aria-labelledby={`leave-${l.leave_id}`}>
      <DateSlip date={l.starts_on} />
      <div className="issue-head">
        <h3 id={`leave-${l.leave_id}`}>{l.mine ? `${KIND[l.kind]} leave` : `${l.member_name}: ${KIND[l.kind].toLowerCase()} leave`}</h3>
        <Status value={l.status} />
      </div>
      <p className="issue-meta">
        <button type="button" className="ref-button" onClick={onOpen}><span className="ref">{l.ref}</span><span className="visually-hidden">: open the history</span></button>
        {' · '}<span className="leave-span">{span(l)}</span> · {n} {n === 1 ? 'day' : 'days'}
        {!l.mine && l.department_id ? ` · ${departmentName(byId, l.department_id)}` : ''}
      </p>
      <p className="issue-details">{l.reason}</p>
      {l.decided_at && (
        <p className="issue-outcome">
          <strong>{l.status === 'declined' ? 'Declined' : 'Approved'}</strong> by {l.decided_by_name ?? 'HR'} on {formatDate(l.decided_at)}
          {l.decision_note ? `: ${l.decision_note}` : '.'}
        </p>
      )}

      {l.can_decide && !mode && (
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => { setMode('approved'); setNote(''); }}>Approve</button>
          <button type="button" className="btn btn-secondary" onClick={() => { setMode('declined'); setNote(''); }}>Decline</button>
        </div>
      )}
      {mode && (
        <form className="form issue-form" onSubmit={(e) => void decide(e)}>
          <Field label={mode === 'declined' ? 'Why it is declined (5+ characters)' : 'Note for the member (optional)'}>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} minLength={mode === 'declined' ? 5 : undefined} maxLength={1000} rows={2}
              required={mode === 'declined'} autoFocus />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>{mode === 'approved' ? 'Approve leave' : 'Decline leave'}</button>
            <button type="button" className="btn btn-text" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
      {canWithdraw && !mode && (
        <div className="actions">
          <button type="button" className="btn btn-text" disabled={action.busy}
            onClick={() => void action.run(() => rpc('withdraw_leave', { p_leave_id: l.leave_id }), `${l.ref} withdrawn.`)}>Withdraw</button>
        </div>
      )}
    </article>
  );
}

function AskForm({ action, onDone }: { action: ReturnType<typeof useAction>; onDone: () => void }) {
  const [kind, setKind] = useState<Kind>('personal');
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [reason, setReason] = useState('');
  const earliest = new Date(Date.now() - 14 * 86_400_000).toLocaleDateString('en-CA');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('request_leave', { p_kind: kind, p_starts_on: from, p_ends_on: to, p_reason: reason }),
      'Leave asked for. HR has been told.');
    if (ok) onDone();
  }

  return (
    <section className="card" aria-labelledby="ask-heading">
      <h2 id="ask-heading">Ask for leave</h2>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Field label="Kind of leave">
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {(Object.keys(KIND) as Kind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}
          </select>
        </Field>
        <div className="form-row">
          <Field label="From">
            <input type="date" value={from} min={earliest} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} required />
          </Field>
          <Field label="To (up to 90 days)">
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
          </Field>
        </div>
        <Field label="Reason (10+ characters)" hint="Managers and above can read it, so keep private details short.">
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={1000} rows={3} required />
        </Field>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Ask for leave</button>
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </section>
  );
}
