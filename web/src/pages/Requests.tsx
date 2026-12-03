import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile } from '../lib/session';
import { formatDate, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

type Kind = 'copy' | 'design' | 'volunteers' | 'partner_intro' | 'other';
type Status = 'sent' | 'accepted' | 'returned' | 'delivered' | 'withdrawn';
export type DeptRequest = {
  request_id: string; from_department_id: string; to_department_id: string; kind: Kind; title: string; brief: string;
  needed_by: string; link_url: string | null; status: Status; requested_by_member_id: string; requester_name: string;
  sent_at: string; reply_due_at: string; replied_at: string | null; owner_member_id: string | null; owner_name: string | null;
  return_reason: string | null; delivered_at: string | null; delivery_note: string | null; delivery_url: string | null;
};
type RequestEvent = { request_id: string; kind: string; note: string | null; created_at: string };

const HOUR = 3_600_000;
const HEAD_ROLES = ['department_director', 'department_manager', 'acting_manager'];
const KIND: Record<Kind, { label: string; hint: string }> = {
  copy: { label: 'Copy', hint: 'Captions, carousel text, press-release edits' },
  design: { label: 'Design', hint: 'Posts, posters, decks, certificates' },
  volunteers: { label: 'Volunteers', hint: 'People for a drive or event: date, venue, roles, headcount' },
  partner_intro: { label: 'Partner introduction', hint: 'An introduction to a school, college or partner' },
  other: { label: 'Something else', hint: 'Anything another department can help with' }
};
const STATUS: Record<Status, string> = { sent: 'Waiting for a reply', accepted: 'Accepted', returned: 'Sent back', delivered: 'Delivered', withdrawn: 'Withdrawn' };
const EVENT: Record<string, string> = { sent: 'Sent', returned: 'Sent back', resent: 'Sent again', accepted: 'Accepted', delivered: 'Delivered', withdrawn: 'Withdrawn' };

function useRequestRights() {
  const profile = useProfile();
  const mine = profile.departments;
  const heads = [...new Set(profile.roles.filter((r) => HEAD_ROLES.includes(r.roleCode) && r.departmentId).map((r) => r.departmentId!))];
  const sendFrom = [...new Set([...mine, ...heads])];
  return { me: profile.member.memberId, mine: sendFrom, heads };
}

function dueText(at: string, now: number): { text: string; late: boolean } {
  const diff = new Date(at).getTime() - now;
  const hours = Math.round(Math.abs(diff) / HOUR);
  const span = hours >= 48 ? `${Math.round(hours / 24)} days` : `${Math.max(hours, 1)} h`;
  return diff >= 0 ? { text: `Reply due in ${span}`, late: false } : { text: `Reply ${span} overdue`, late: true };
}

/**
 * Feature B: requests between departments (copy, design, volunteers, a partner introduction).
 * The receiving department's heads accept, naming an owner, or send it back within 1 working day.
 */
export function RequestsPage() {
  const rights = useRequestRights();
  const [sending, setSending] = useState(false);
  const { data, error, loading, reload } = useLoad(async () => {
    const list = await rpc<DeptRequest[]>('my_department_requests');
    const ids = (list ?? []).map((r) => r.request_id);
    const events = ids.length ? await rows<RequestEvent>(supabase.from('department_request_events')
      .select('request_id, kind, note, created_at').in('request_id', ids).order('created_at').range(0, 999)) : [];
    return { list: list ?? [], events };
  }, []);
  const action = useAction(reload);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const now = Date.now();
  const all = data?.list ?? [];
  const open = (r: DeptRequest) => r.status === 'sent' || r.status === 'accepted' || r.status === 'returned';
  // What you sent yourself is always "sent"; otherwise a request to one of your departments is incoming.
  const outgoing = all.filter((r) => open(r) && (r.requested_by_member_id === rights.me || (rights.mine.includes(r.from_department_id) && !rights.mine.includes(r.to_department_id))));
  const incoming = all.filter((r) => open(r) && !outgoing.includes(r) && rights.mine.includes(r.to_department_id));
  const others = all.filter((r) => open(r) && !incoming.includes(r) && !outgoing.includes(r));
  const closed = all.filter((r) => !open(r));
  const card = (r: DeptRequest) => (
    <li key={r.request_id}>
      <RequestCard r={r} now={now} rights={rights} action={action} events={(data?.events ?? []).filter((e) => e.request_id === r.request_id)} />
    </li>
  );
  const list = (id: string, title: string, items: DeptRequest[], empty?: string) => (
    <section aria-labelledby={id}>
      <h2 id={id}>{title} ({items.length})</h2>
      {items.length === 0 ? (empty ? <EmptyState title="Nothing here">{empty}</EmptyState> : null) : <ul className="issue-list">{items.map(card)}</ul>}
    </section>
  );

  return (
    <div className="page">
      <PageHeader eyebrow="Requests" title="Requests between departments"
        lead="Ask another department for copy, design, volunteers or a partner introduction here, not in a private message, so every request has an owner, a date and a record. The receiving department replies within 1 working day." />
      <Notice notice={action.notice} />
      {rights.mine.length > 0 && (sending
        ? <SendForm from={rights.mine} action={action} onDone={() => setSending(false)} />
        : <div className="actions"><button type="button" className="btn btn-primary" onClick={() => setSending(true)}>New request</button></div>)}
      {loading && !data ? <SkeletonList label="Loading requests" /> : (
        <>
          {list('incoming-heading', 'For your department', incoming, 'Requests other departments send to yours appear here.')}
          {list('outgoing-heading', 'Sent by your department', outgoing, 'Requests your department sends appear here until they’re delivered.')}
          {others.length > 0 && list('others-heading', 'Between other departments', others)}
          {closed.length > 0 && list('closed-heading', 'Delivered or withdrawn in the last 30 days', closed)}
        </>
      )}
    </div>
  );
}

type Mode = 'accept' | 'return' | 'resend' | 'deliver' | 'withdraw';

function RequestCard({ r, now, rights, action, events }: {
  r: DeptRequest; now: number; rights: ReturnType<typeof useRequestRights>; action: ReturnType<typeof useAction>; events: RequestEvent[];
}) {
  const { byId } = useDepartments();
  const [mode, setMode] = useState<Mode | null>(null);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [date, setDate] = useState(r.needed_by);
  const [owner, setOwner] = useState('');
  const [owners, setOwners] = useState<{ member_id: string; display_name: string }[] | null>(null);
  const receivingHead = rights.heads.includes(r.to_department_id);
  const sendingHead = rights.heads.includes(r.from_department_id);
  const isRequester = r.requested_by_member_id === rights.me;
  const isOwner = r.owner_member_id === rights.me;
  const reply = r.status === 'sent' ? dueText(r.reply_due_at, now) : null;

  async function open(m: Mode) {
    setMode(m); setText(''); setLink(m === 'resend' ? r.link_url ?? '' : ''); setDate(r.needed_by);
    if (m === 'resend') setText(r.brief);
    if (m === 'accept' && !owners) {
      try {
        const list = await rpc<{ member_id: string; display_name: string }[]>('request_owner_options', { p_request_id: r.request_id });
        setOwners(list ?? []);
        setOwner(list?.some((o) => o.member_id === rights.me) ? rights.me : list?.[0]?.member_id ?? '');
      } catch { setOwners([]); }
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mode) return;
    const id = { p_request_id: r.request_id };
    const calls: Record<Mode, [string, Record<string, unknown>, string]> = {
      accept: ['accept_department_request', { ...id, p_owner_member_id: owner, p_note: text || null }, 'Request accepted.'],
      return: ['return_department_request', { ...id, p_reason: text }, 'Request sent back.'],
      resend: ['resend_department_request', { ...id, p_brief: text, p_needed_by: date, p_link_url: link || null }, 'Request sent again.'],
      deliver: ['deliver_department_request', { ...id, p_note: text, p_delivery_url: link || null }, 'Marked delivered.'],
      withdraw: ['withdraw_department_request', { ...id, p_reason: text }, 'Request withdrawn.']
    };
    const [name, params, done] = calls[mode];
    if (await action.run(() => rpc(name, params), done)) setMode(null);
  }

  const labels: Record<Mode, { field: string; min: number; button: string }> = {
    accept: { field: 'Note for the requester (optional)', min: 0, button: 'Accept' },
    return: { field: 'What’s missing (10+ characters)', min: 10, button: 'Send back' },
    resend: { field: 'Brief (20+ characters)', min: 20, button: 'Send again' },
    deliver: { field: 'What you delivered (5+ characters)', min: 5, button: 'Mark delivered' },
    withdraw: { field: 'Why you’re withdrawing it (5+ characters)', min: 5, button: 'Withdraw' }
  };

  return (
    <article className={`issue${r.status === 'delivered' || r.status === 'withdrawn' ? ' is-settled' : ''}`} aria-labelledby={`req-${r.request_id}`}>
      <div className="issue-head">
        <h3 id={`req-${r.request_id}`}>{r.title}</h3>
        <span className="issue-level">{STATUS[r.status]}</span>
      </div>
      <p className="issue-meta">
        {KIND[r.kind].label} · {departmentName(byId, r.from_department_id)} to {departmentName(byId, r.to_department_id)} · from {r.requester_name}
        {r.owner_name ? ` · owner ${r.owner_name}` : ''}
      </p>
      <p className="issue-details">{r.brief}</p>
      <p className="issue-timers">
        <span>Needed by {formatDate(r.needed_by)}</span>
        {reply && <span className={reply.late ? 'flag-overdue' : undefined}>{reply.text}</span>}
        {r.link_url && <a href={r.link_url} target="_blank" rel="noreferrer">Brief folder</a>}
      </p>
      {r.status === 'returned' && r.return_reason && <p className="issue-outcome"><strong>Sent back:</strong> {r.return_reason}</p>}
      {r.status === 'delivered' && (
        <p className="issue-outcome"><strong>Delivered:</strong> {r.delivery_note}
          {r.delivery_url && <> · <a href={r.delivery_url} target="_blank" rel="noreferrer">Open the files</a></>}</p>
      )}
      {events.length > 1 && (
        <details className="issue-history">
          <summary>History ({events.length})</summary>
          <ol>{events.map((e, n) => <li key={n}><span className="issue-when">{formatDate(e.created_at)}</span> {EVENT[e.kind] ?? e.kind}{e.note ? `: ${e.note}` : ''}</li>)}</ol>
        </details>
      )}

      {!mode && (
        <div className="actions">
          {r.status === 'sent' && receivingHead && <>
            <button type="button" className="btn btn-primary" onClick={() => void open('accept')}>Accept</button>
            <button type="button" className="btn btn-secondary" onClick={() => void open('return')}>Send back</button>
          </>}
          {r.status === 'returned' && isRequester && <button type="button" className="btn btn-primary" onClick={() => void open('resend')}>Fix and send again</button>}
          {r.status === 'accepted' && (isOwner || receivingHead) && <button type="button" className="btn btn-primary" onClick={() => void open('deliver')}>Mark delivered</button>}
          {['sent', 'accepted', 'returned'].includes(r.status) && (isRequester || sendingHead) &&
            <button type="button" className="btn btn-text" onClick={() => void open('withdraw')}>Withdraw</button>}
        </div>
      )}
      {mode && (
        <form className="form issue-form" onSubmit={(e) => void submit(e)}>
          {mode === 'accept' && (
            <Field label="Owner">
              <select value={owner} onChange={(e) => setOwner(e.target.value)} required>
                {(owners ?? []).map((o) => <option key={o.member_id} value={o.member_id}>{o.member_id === rights.me ? `${o.display_name} (you)` : o.display_name}</option>)}
              </select>
            </Field>
          )}
          <Field label={labels[mode].field}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} minLength={labels[mode].min || undefined} maxLength={mode === 'resend' ? 2000 : 1000}
              rows={mode === 'resend' ? 5 : 3} required={labels[mode].min > 0} autoFocus />
          </Field>
          {mode === 'resend' && (
            <Field label="Needed by"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
          )}
          {(mode === 'resend' || mode === 'deliver') && (
            <Field label={mode === 'deliver' ? 'Link to the files (optional, https://)' : 'Link to the brief folder (optional, https://)'}>
              <input type="url" value={link} onChange={(e) => setLink(e.target.value)} pattern="https://.+" />
            </Field>
          )}
          <div className="actions">
            <button type="submit" className={`btn ${mode === 'withdraw' ? 'btn-danger' : 'btn-primary'}`} disabled={action.busy}>{labels[mode].button}</button>
            <button type="button" className="btn btn-text" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}
    </article>
  );
}

function SendForm({ from, action, onDone }: { from: string[]; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const { byId } = useDepartments();
  const [source, setSource] = useState(from[0] ?? '');
  const targets = Object.keys(byId).filter((d) => d !== source && byId[d]?.status !== 'inactive')
    .sort((a, b) => departmentName(byId, a).localeCompare(departmentName(byId, b)));
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<Kind>('design');
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [needed, setNeeded] = useState('');
  const [link, setLink] = useState('');
  const today = new Date().toISOString().slice(0, 10);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('send_department_request', { p_from_department_id: source, p_to_department_id: target || targets[0],
      p_kind: kind, p_title: title, p_brief: brief, p_needed_by: needed, p_link_url: link || null }), 'Request sent. Its department replies within 1 working day.');
    if (ok) onDone();
  }

  return (
    <section className="card" aria-labelledby="send-heading">
      <h2 id="send-heading">New request</h2>
      <form className="form" onSubmit={(e) => void submit(e)}>
        {from.length > 1 && (
          <Field label="From">
            <select value={source} onChange={(e) => setSource(e.target.value)}>
              {from.map((d) => <option key={d} value={d}>{departmentName(byId, d)}</option>)}
            </select>
          </Field>
        )}
        <Field label="To">
          <select value={target || targets[0] || ''} onChange={(e) => setTarget(e.target.value)} required>
            {targets.map((d) => <option key={d} value={d}>{departmentName(byId, d)}</option>)}
          </select>
        </Field>
        <fieldset className="checkbox-group">
          <legend>What do you need?</legend>
          {(Object.keys(KIND) as Kind[]).map((k) => (
            <label key={k} className="check-row issue-category">
              <input type="radio" name="request-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
              <span><strong>{KIND[k].label}</strong><span className="muted">{KIND[k].hint}</span></span>
            </label>
          ))}
        </fieldset>
        <Field label="Title (5 to 120 characters)">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={5} maxLength={120} required />
        </Field>
        <Field label="Brief (20+ characters)" hint={kind === 'design'
          ? 'Purpose, audience, platform and size, final copy and alt text, references. Graphic Design asks for 5 working days before the publish date (proposed).'
          : 'Everything they need to start without asking you again.'}>
          <textarea value={brief} onChange={(e) => setBrief(e.target.value)} minLength={20} maxLength={2000} rows={5} required />
        </Field>
        <Field label="Needed by">
          <input type="date" value={needed} min={today} onChange={(e) => setNeeded(e.target.value)} required />
        </Field>
        <Field label="Link to a folder or references (optional, https://)">
          <input type="url" value={link} onChange={(e) => setLink(e.target.value)} pattern="https://.+" />
        </Field>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Send request</button>
          <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </section>
  );
}
