import { useState, type FormEvent } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { Field, Notice } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { SkeletonList } from '../components/Skeleton';
import { reply, type Entry as Known } from '../volunteer/kipoBrain';

type Entry = Known & {
  replacesId: string | null; status: 'draft' | 'approved' | 'retired'; reviewOn: string; writtenBy: string | null; mine: boolean; approvedBy: string | null;
  helpful: number; unhelpful: number; state: 'due' | 'stopped' | null;
};
type Question = { id: string; question: string; askedOn: string };
type Contact = { id: string; city: string | null; name: string; detail: string; phone: string; backup: boolean };
/** totals: the heads of Programs and Education, who may write drafts. */
type Desk = { access: 'manage' | 'read' | 'totals'; entries: Entry[]; questions: Question[] | null; contacts: Contact[] | null };
type Show = 'drafts' | 'live' | 'questions' | 'contacts';
type Editing = { id: string | null; question?: string } | null;

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Kipo, the volunteers' chat helper: what he may say, who he sends people to, and what he could
    not answer. One person writes an answer and a different one approves it (docs/KIPO-CHATBOT.md). */
export function KipoDesk() {
  const load = useLoad(() => rpc<Desk>('kipo_desk'), [], { cacheKey: false });
  const action = useAction(() => load.reload());
  const [show, setShow] = useState<Show>('drafts');
  const [editing, setEditing] = useState<Editing>(null);
  const d = load.data;
  if (load.error && !d) return <ErrorState message={load.error} onRetry={() => void load.reload()} />;
  if (!d) return <SkeletonList label="Loading Kipo" />;
  const drafts = d.entries.filter((e) => e.status === 'draft');
  const live = d.entries.filter((e) => e.status === 'approved');
  const writes = d.access !== 'read';
  const late = live.filter((e) => e.state).length;
  const tabs: [Show, string][] = [['drafts', `To approve (${drafts.length})`], ['live', `In use (${live.length})`],
    ...(d.questions ? [['questions', `Questions sent in (${d.questions.length})`] as [Show, string]] : []), ...(d.contacts ? [['contacts', `Who to call (${d.contacts.length})`] as [Show, string]] : [])];
  const list = show === 'drafts' ? drafts : live;

  return (
    <div className="vol-overview">
      <p>Kipo is the automated helper in the volunteer app. He only gives the answers in use here, word for word. One person writes an answer and a different person approves it.</p>
      {live.length === 0 && <p className="notice notice-info">Kipo has no approved answers yet, so for now volunteers only see who to call and can send you their question.</p>}
      {late > 0 && <p className="notice notice-info">{late === 1 ? '1 answer is' : `${late} answers are`} past the review date. Kipo stops using an answer 30 days after it.</p>}
      <TryKipo live={live} />
      <div className="chips" role="group" aria-label="Show for Kipo">
        {tabs.map(([k, label]) => <button key={k} type="button" className="chip" aria-pressed={show === k} onClick={() => { setShow(k); setEditing(null); }}>{label}</button>)}
      </div>
      <Notice notice={action.notice} />
      {(show === 'drafts' || show === 'live') && (
        <section aria-label={show === 'drafts' ? 'Answers to approve' : 'Answers in use'}>
          {writes && (editing && editing.id === null
            ? <EntryForm start={{ question: editing.question }} busy={action.busy} onCancel={() => setEditing(null)} onSave={(a) => save(null, a)} />
            : <div className="actions"><button type="button" className="btn btn-primary" onClick={() => setEditing({ id: null })}>Write an answer</button></div>)}
          {list.length === 0 && !editing ? <EmptyState title="Nothing here">{show === 'drafts' ? 'No answers are waiting.' : 'Approve an answer and it appears here.'}</EmptyState> : (
            <ul className="sub-list">
              {list.map((e) => (
                <li className="card sub-row" key={e.id}>
                  {editing?.id === e.id
                    ? <EntryForm start={e} busy={action.busy} onCancel={() => setEditing(null)} onSave={(a) => save(e.id, a)} />
                    : <EntryRow e={e} access={d.access} busy={action.busy} changing={drafts.some((x) => x.replacesId === e.id)} onEdit={() => setEditing({ id: e.id })} onDecide={(what) => void decide(e, what)} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {show === 'questions' && d.questions && (
        <section aria-label="Questions sent in">
          <p>Volunteers sent these when Kipo had no answer. They arrive without a name, so you can’t reply to one person: write an answer everyone gets. Each is deleted after 30 days.</p>
          {d.questions.length === 0 ? <EmptyState title="Nothing here">No questions have been sent.</EmptyState> : (
            <ul className="sub-list">{d.questions.map((q) => (
              <li className="card sub-row" key={q.id}>
                <p className="sub-text">{q.question}</p><p className="subtle">{formatDate(q.askedOn)}</p>
                {d.access === 'manage' && <div className="actions">
                  <button type="button" className="btn btn-secondary" onClick={() => { setShow('drafts'); setEditing({ id: null, question: q.question.slice(0, 160) }); }}>Write an answer</button>
                  <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void action.run(() => rpc('kipo_close_question', { p_question_id: q.id }), 'Question removed.')}>Done with it</button>
                </div>}
              </li>
            ))}</ul>
          )}
        </section>
      )}
      {show === 'contacts' && d.contacts && <Contacts list={d.contacts} manage={d.access === 'manage'} action={action} />}
    </div>
  );

  function save(id: string | null, a: Record<string, unknown>) {
    void action.run(() => rpc('kipo_save_entry', { p_entry_id: id, ...a }), 'Saved. Somebody else can approve it now.').then((ok) => { if (ok) { setEditing(null); setShow('drafts'); } });
  }
  function decide(e: Entry, what: 'approve' | 'retire' | 'discard') {
    return action.run(() => rpc('kipo_decide_entry', { p_entry_id: e.id, p_decision: what }), what === 'approve' ? 'Approved. Kipo uses it now.' : what === 'retire' ? 'Kipo has stopped using it.' : 'Draft deleted.');
  }
}

function EntryRow({ e, access, busy, changing, onEdit, onDecide }: { e: Entry; access: Desk['access']; busy: boolean; changing: boolean; onEdit: () => void; onDecide: (what: 'approve' | 'retire' | 'discard') => void }) {
  const [sure, setSure] = useState(false);
  const draft = e.status === 'draft';
  const manage = access === 'manage';
  return (
    <>
      <div className="sub-head">
        <div><h3>{e.question}</h3><p className="subtle">{e.source}. Review by {formatDate(e.reviewOn)}.</p></div>
        <span className={`sub-state${e.state ? ' is-late' : ''}`}>{draft ? (e.replacesId ? 'Change to an answer in use' : e.writtenBy ? 'Ready to approve' : 'Needs checking') : e.state === 'stopped' ? 'Not used: review it' : e.state === 'due' ? 'Review it' : 'In use'}</span>
      </div>
      <p className="sub-text">{e.answer}</p>
      {e.answerHi && <p className="sub-text" lang="hi">{e.answerHi}</p>}
      {e.also && <details><summary>Other ways people ask it</summary><p className="sub-text">{e.also}</p></details>}
      <p className="subtle">{draft ? (e.writtenBy ? `Written by ${e.mine ? 'you' : e.writtenBy}.` : 'First draft, from the Volunteer Guidelines. Check it and save it in your name, then somebody else approves it.')
        : `Written by ${e.writtenBy ?? 'the team'}, approved by ${e.approvedBy ?? 'the team'}. Helped ${e.helpful}, didn’t help ${e.unhelpful}.${changing ? ' A change is waiting for approval.' : ''}`}</p>
      {access !== 'read' && (
        <div className="actions">
          {draft && manage && e.writtenBy && !e.mine && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onDecide('approve')}>Approve</button>}
          {!(changing && !draft) && <button type="button" className="btn btn-secondary" onClick={onEdit}>{draft && !e.writtenBy ? 'Check and save' : 'Change'}</button>}
          {manage && (sure
            ? <><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onDecide(draft ? 'discard' : 'retire')}>{draft ? 'Yes, delete the draft' : 'Yes, stop using it'}</button><button type="button" className="btn btn-secondary" onClick={() => setSure(false)}>Keep it</button></>
            : <button type="button" className="btn btn-secondary" onClick={() => setSure(true)}>{draft ? 'Delete' : 'Stop using it'}</button>)}
        </div>
      )}
      {draft && e.mine && manage && <p className="subtle">You wrote this, so somebody else has to approve it.</p>}
    </>
  );
}

function EntryForm({ start, busy, onSave, onCancel }: { start: Partial<Entry>; busy: boolean; onSave: (a: Record<string, unknown>) => void; onCancel: () => void }) {
  const [f, setF] = useState({ question: start.question ?? '', also: start.also ?? '', answer: start.answer ?? '', answerHi: start.answerHi ?? '', source: start.source ?? '', url: start.sourceUrl ?? '', starter: start.starter ?? false,
    review: start.reviewOn && start.reviewOn > inDays(30) ? start.reviewOn : inDays(180) });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ p_question: f.question, p_also: f.also, p_answer: f.answer, p_answer_hi: f.answerHi, p_source: f.source, p_source_url: f.url, p_starter: f.starter, p_review_on: f.review });
  };
  return (
    <form onSubmit={submit} className="kipo-form">
      <Field label="Question" hint="The way a volunteer would ask it."><input type="text" value={f.question} onChange={set('question')} minLength={5} maxLength={160} required autoFocus /></Field>
      <Field label="Other ways to ask it" hint="One per line. Add Hindi and Hinglish, so Kipo recognises them."><textarea value={f.also} onChange={set('also')} maxLength={1500} rows={4} /></Field>
      <Field label="Answer" hint="Two or three short sentences. No names or phone numbers."><textarea value={f.answer} onChange={set('answer')} minLength={5} maxLength={1200} rows={4} required /></Field>
      <Field label="Answer in Hindi" hint="Shown when somebody asks in Hindi. Without it they get the English answer."><textarea lang="hi" value={f.answerHi} onChange={set('answerHi')} minLength={5} maxLength={1600} rows={4} /></Field>
      <Field label="Where it comes from" hint="Volunteers see this under the answer."><input type="text" value={f.source} onChange={set('source')} minLength={3} maxLength={120} required /></Field>
      <Field label="Link to it, if volunteers can open it"><input type="url" value={f.url} onChange={set('url')} pattern="https://.*" maxLength={500} placeholder="https://" /></Field>
      <Field label="Check it again by"><input type="date" value={f.review} onChange={set('review')} min={inDays(1)} max={inDays(365)} required /></Field>
      <label className="sub-check"><input type="checkbox" checked={f.starter} onChange={(e) => setF({ ...f, starter: e.target.checked })} /> Offer it as a ready question when the chat opens</label>
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={busy}>Save for approval</button><button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function TryKipo({ live }: { live: Entry[] }) {
  const [q, setQ] = useState('');
  const [got, setGot] = useState<ReturnType<typeof reply> | null>(null);
  const usable = live.filter((e) => e.state !== 'stopped');
  return (
    <form onSubmit={(e) => { e.preventDefault(); setGot(q.trim() ? reply(q, { entries: usable, contacts: [] }, { drives: [], hours: 0 }) : null); }}>
      <Field label="Try a question" hint="See what Kipo would say now. Nothing is saved."><input type="text" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} /></Field>
      <div className="actions"><button type="submit" className="btn btn-secondary">Ask Kipo</button></div>
      <div role="status">
        {got && <div className="card sub-row"><p className="sub-text">{got.text}</p>
          {got.contacts && <p>He also shows who to call.</p>}
          {got.options && <p>He offers: {got.options.map((o) => o.question).join(' / ')}</p>}
          {got.entry && <p className="subtle">From {got.entry.source}</p>}</div>}
      </div>
    </form>
  );
}

function Contacts({ list, manage, action }: { list: Contact[]; manage: boolean; action: ReturnType<typeof useAction> }) {
  const [editing, setEditing] = useState<Contact | 'new' | null>(null);
  const [removing, setRemoving] = useState('');
  return (
    <section aria-label="Who to call">
      <p>Approved volunteers see these when something is urgent. Give each city one contact and one backup, and ask each person before adding their number.</p>
      {manage && editing === null && <div className="actions"><button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Add a contact</button></div>}
      {editing === 'new' && <ContactForm start={null} action={action} onDone={() => setEditing(null)} />}
      <ul className="sub-list">{list.map((c) => (
        <li className="card sub-row" key={c.id}>
          {editing !== 'new' && editing?.id === c.id ? <ContactForm start={c} action={action} onDone={() => setEditing(null)} /> : (
            <>
              <div className="sub-head"><div><h3>{c.name}</h3><p><a href={`tel:${c.phone}`}>{c.phone}</a></p>{c.detail && <p className="subtle">{c.detail}</p>}</div><span className="sub-state">{c.city ?? 'Everywhere'}{c.backup ? ', backup' : ''}</span></div>
              {manage && <div className="actions">
                <button type="button" className="btn btn-secondary" onClick={() => setEditing(c)}>Change</button>
                {removing === c.id
                  ? <><button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void action.run(() => rpc('kipo_remove_contact', { p_contact_id: c.id }), 'Contact removed.').then(() => setRemoving(''))}>Yes, remove it</button><button type="button" className="btn btn-secondary" onClick={() => setRemoving('')}>Keep it</button></>
                  : <button type="button" className="btn btn-secondary" onClick={() => setRemoving(c.id)}>Remove</button>}
              </div>}
            </>
          )}
        </li>
      ))}</ul>
    </section>
  );
}

function ContactForm({ start, action, onDone }: { start: Contact | null; action: ReturnType<typeof useAction>; onDone: () => void }) {
  const [f, setF] = useState({ city: start?.city ?? '', name: start?.name ?? '', detail: start?.detail ?? '', phone: start?.phone ?? '', backup: start?.backup ?? false });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="kipo-form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('kipo_save_contact', { p_contact_id: start?.id ?? null, p_city: f.city, p_name: f.name, p_detail: f.detail, p_phone: f.phone, p_backup: f.backup }), 'Contact saved.').then((ok) => { if (ok) onDone(); });
    }}>
      <Field label="Name"><input type="text" value={f.name} onChange={set('name')} minLength={2} maxLength={80} required autoFocus /></Field>
      <Field label="Phone number"><input type="tel" value={f.phone} onChange={set('phone')} maxLength={20} required /></Field>
      <Field label="City" hint="Spelled the way volunteers write it. Leave it empty to show the contact everywhere."><input type="text" value={f.city} onChange={set('city')} maxLength={60} /></Field>
      <Field label="When to call them"><input type="text" value={f.detail} onChange={set('detail')} maxLength={120} /></Field>
      <label className="sub-check"><input type="checkbox" checked={f.backup} onChange={(e) => setF({ ...f, backup: e.target.checked })} /> This is the backup</label>
      <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy}>Save contact</button><button type="button" className="btn btn-secondary" onClick={onDone}>Cancel</button></div>
    </form>
  );
}
