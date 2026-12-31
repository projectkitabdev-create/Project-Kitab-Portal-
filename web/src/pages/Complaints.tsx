import { useState, type FormEvent } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';

type Category = 'conduct' | 'harassment' | 'discrimination' | 'safety' | 'misuse' | 'other';
type ComplaintEvent = { at: string; kind: 'filed' | 'review_started' | 'note' | 'closed'; actor: string | null; note: string | null };
type Handled = {
  complaintId: string; ref: string; category: Category; title: string; details: string; status: 'open' | 'in_review' | 'closed';
  filedAt: string; closedAt: string | null; outcome: string | null; filedBy: string; against: string | null; againstHr: boolean;
  events: ComplaintEvent[];
};
type Filed = Pick<Handled, 'complaintId' | 'ref' | 'category' | 'title' | 'status' | 'filedAt' | 'closedAt' | 'outcome'>;
type Complaints = { handles: boolean; handled: Handled[]; filed: Filed[] };
type Person = { member_id: string; display_name: string };

const CATEGORY: Record<Category, { label: string; hint: string }> = {
  conduct: { label: 'Behaviour', hint: 'Rudeness, bullying, or someone not keeping to the code of conduct' },
  harassment: { label: 'Harassment', hint: 'Unwanted contact, comments or attention, online or in person' },
  discrimination: { label: 'Discrimination', hint: 'Being treated unfairly for who you are' },
  safety: { label: 'Safety', hint: 'Something that put you or others at risk' },
  misuse: { label: 'Misuse', hint: 'Misuse of money, materials, data or someone’s personal details' },
  other: { label: 'Something else', hint: 'Anything HR should know about' }
};
const EVENT: Record<ComplaintEvent['kind'], string> = { filed: 'Filed', review_started: 'Review started', note: 'Note', closed: 'Closed' };

/**
 * Complaints (decision R6, 3 Dec 2026): any member files one. Only HR reads it. When it names
 * someone in HR, the Executive Council and the other HR members handle it, and the person
 * named never sees it. The person who filed it sees its status and the outcome, not HR's notes.
 */
export function ComplaintsPage() {
  const [filing, setFiling] = useState(false);
  const { data, error, loading, reload } = useLoad(() => rpc<Complaints>('complaints'), [], { cacheKey: false });  // confidential: never kept offline
  const action = useAction(reload);

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const open = (data?.handled ?? []).filter((c) => c.status !== 'closed');
  const closed = (data?.handled ?? []).filter((c) => c.status === 'closed');

  return (
    <div className="page box two-up">
      <PageHeader title="Complaints"
        action={!filing ? <button type="button" className="btn btn-primary" onClick={() => setFiling(true)}>File a complaint</button> : undefined}
        lead="Only HR reads a complaint. If it is about someone in HR, the Executive Council and the other HR members handle it instead, and the person named never sees it." />
      <Notice notice={action.notice} />
      {filing && <FileForm action={action} onDone={() => setFiling(false)} />}

      {loading && !data ? <PageBones label="Loading complaints" /> : (
        <>
          {data?.handles && (
            <>
              <section aria-labelledby="handle-heading">
                <h2 id="handle-heading">To handle ({open.length})</h2>
                {open.length === 0
                  ? <EmptyState title="No open complaints">New complaints appear here, oldest first. Only the people handling them can read them.</EmptyState>
                  : <ul className="issue-list">{open.map((c) => <li key={c.complaintId}><HandledCard complaint={c} action={action} /></li>)}</ul>}
              </section>
              {closed.length > 0 && (
                <section aria-labelledby="closed-heading">
                  <h2 id="closed-heading">Closed ({closed.length})</h2>
                  <ul className="issue-list">{closed.map((c) => <li key={c.complaintId}><HandledCard complaint={c} action={action} /></li>)}</ul>
                </section>
              )}
            </>
          )}
          <section aria-labelledby="filed-heading">
            <h2 id="filed-heading">Complaints you filed</h2>
            {(data?.filed.length ?? 0) === 0
              ? <EmptyState title="You have not filed a complaint">If something is wrong, tell HR here. You will see when they start looking into it, and the outcome.</EmptyState>
              : (
                <ul className="issue-list">
                  {data!.filed.map((c) => (
                    <li key={c.complaintId}>
                      <article className={`issue${c.status === 'closed' ? ' is-settled' : ''}`} aria-labelledby={`filed-${c.complaintId}`}>
                        <div className="issue-head">
                          <h3 id={`filed-${c.complaintId}`}>{c.title}</h3>
                          <Status value={c.status} />
                        </div>
                        <p className="issue-meta"><span className="ref">{c.ref}</span> · {CATEGORY[c.category].label} · filed {formatDate(c.filedAt)}</p>
                        {c.outcome
                          ? <p className="issue-outcome"><strong>Outcome, {formatDate(c.closedAt)}:</strong> {c.outcome}</p>
                          : <p className="muted">{c.status === 'in_review' ? 'HR is looking into it.' : 'Waiting for HR to start a review.'}</p>}
                      </article>
                    </li>
                  ))}
                </ul>
              )}
          </section>
        </>
      )}
    </div>
  );
}

function HandledCard({ complaint: c, action }: { complaint: Handled; action: ReturnType<typeof useAction> }) {
  const [mode, setMode] = useState<null | 'note' | 'close'>(null);
  const [text, setText] = useState('');
  const isOpen = c.status !== 'closed';

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = mode === 'close'
      ? await action.run(() => rpc('close_complaint', { p_complaint_id: c.complaintId, p_outcome: text }), `${c.ref} closed. The person who filed it has been told.`)
      : await action.run(() => rpc('add_complaint_note', { p_complaint_id: c.complaintId, p_note: text }), 'Note added.');
    if (ok) setMode(null);
  }

  return (
    <article className={`issue${isOpen ? '' : ' is-settled'}`} aria-labelledby={`cpl-${c.complaintId}`}>
      <div className="issue-head">
        <h3 id={`cpl-${c.complaintId}`}>{c.title}</h3>
        {c.againstHr && <span className="issue-level">About HR</span>}
        <Status value={c.status} />
      </div>
      <p className="issue-meta">
        <span className="ref">{c.ref}</span> · {CATEGORY[c.category].label} · filed by {c.filedBy} on {formatDate(c.filedAt)}
        {c.against ? ` · about ${c.against}` : ''}
      </p>
      <p className="issue-details">{c.details}</p>
      {c.outcome && <p className="issue-outcome"><strong>Outcome:</strong> {c.outcome}</p>}

      {c.events.length > 0 && (
        <details className="issue-history">
          <summary>Internal record ({c.events.length})</summary>
          <ol>
            {c.events.map((e, n) => (
              <li key={n}><span className="issue-when">{formatDate(e.at)}</span> {EVENT[e.kind]}{e.actor ? `, ${e.actor}` : ''}{e.note && e.kind === 'note' ? `: ${e.note}` : ''}</li>
            ))}
          </ol>
        </details>
      )}

      {isOpen && !mode && (
        <div className="actions">
          {c.status === 'open' && (
            <button type="button" className="btn btn-primary" disabled={action.busy}
              onClick={() => void action.run(() => rpc('start_complaint_review', { p_complaint_id: c.complaintId }), `Review of ${c.ref} started.`)}>Start review</button>
          )}
          <button type="button" className={c.status === 'open' ? 'btn btn-secondary' : 'btn btn-primary'} onClick={() => { setMode('close'); setText(''); }}>Close with an outcome</button>
          <button type="button" className="btn btn-text" onClick={() => { setMode('note'); setText(''); }}>Add a note</button>
        </div>
      )}
      {mode && (
        <form className="form issue-form" onSubmit={(e) => void submit(e)}>
          <Field label={mode === 'close' ? 'Outcome (10+ characters)' : 'Internal note'}
            hint={mode === 'close' ? 'The person who filed it reads this. The person named does not.' : 'Only the people handling this complaint read notes.'}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} minLength={mode === 'close' ? 10 : 2} maxLength={mode === 'close' ? 1500 : 2000} rows={3} required autoFocus />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>{mode === 'close' ? 'Close complaint' : 'Add note'}</button>
            <button type="button" className="btn btn-text" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
    </article>
  );
}

function FileForm({ action, onDone }: { action: ReturnType<typeof useAction>; onDone: () => void }) {
  const { data: people } = useLoad(() => rpc<Person[]>('complaint_people'), [], { cacheKey: false });
  const [category, setCategory] = useState<Category>('conduct');
  const [against, setAgainst] = useState('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('file_complaint', { p_category: category, p_title: title, p_details: details, p_against_member_id: against || null }),
      'Complaint filed. HR has been told.');
    if (ok) onDone();
  }

  return (
    <section className="card" aria-labelledby="file-heading">
      <h2 id="file-heading">File a complaint</h2>
      <p className="muted">Only HR reads it. If it is about someone in HR, the Executive Council and the other HR members read it instead. The person named is not told.</p>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <fieldset className="checkbox-group">
          <legend>What is it about?</legend>
          {(Object.keys(CATEGORY) as Category[]).map((c) => (
            <label key={c} className="check-row issue-category">
              <input type="radio" name="complaint-category" value={c} checked={category === c} onChange={() => setCategory(c)} />
              <span><strong>{CATEGORY[c].label}</strong><span className="muted">{CATEGORY[c].hint}</span></span>
            </label>
          ))}
        </fieldset>
        <Field label="Who is it about? (optional)">
          <select value={against} onChange={(e) => setAgainst(e.target.value)}>
            <option value="">No one in particular</option>
            {(people ?? []).map((p) => <option key={p.member_id} value={p.member_id}>{p.display_name}</option>)}
          </select>
        </Field>
        <Field label="Title (5 to 120 characters)">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={5} maxLength={120} required />
        </Field>
        <Field label="What happened (20+ characters)" hint="When and where, and who saw it, if anyone.">
          <textarea value={details} onChange={(e) => setDetails(e.target.value)} minLength={20} maxLength={3000} rows={5} required />
        </Field>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy}>File complaint</button>
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </section>
  );
}
