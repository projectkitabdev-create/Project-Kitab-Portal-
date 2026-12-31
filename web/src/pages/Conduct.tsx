import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { initials } from '../lib/labels';
import { rpc, useAction, useLoad } from '../lib/data';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';

/** Migration 5400: conduct on a drive (owner sign-off, 9 Dec 2026). */
type Category = 'abusive_language' | 'discrimination' | 'harassment' | 'substances' | 'unapproved_promise' | 'children_safety' | 'ignoring_poc' | 'other';
type Severity = 'reminder' | 'serious';
type Status = 'noted' | 'awaiting_hr' | 'upheld' | 'upheld_no_action' | 'not_upheld';
export type ConductNote = {
  noteId: string; driveId: string; driveTitle: string; driveStartsAt: string; memberId: string; name: string;
  category: Category; severity: Severity; whatHappened: string; askedToLeave: boolean; holdsCertificates: boolean; status: Status;
  recordedByName: string; recordedAt: string; decideBy: string | null; reply: string | null; repliedAt: string | null;
  decidedByName: string | null; decidedAt: string | null; decisionNote: string | null; canDecide: boolean;
};
export type MyConductNote = {
  noteId: string; driveId: string; driveTitle: string; driveStartsAt: string; category: Category; severity: Severity; status: Status;
  holdsCertificates: boolean; recordedAt: string; reply: string | null; canReply: boolean; decidedAt: string | null; decisionNote: string | null;
};
type DriveOption = { driveId: string; title: string; startsAt: string; people: { memberId: string; name: string }[] };

export const CATEGORIES: Record<Category, string> = {
  abusive_language: 'Abusive or rough language',
  discrimination: 'Discrimination',
  harassment: 'Harassment',
  substances: 'Alcohol, smoking or drugs',
  unapproved_promise: 'A promise, money or media not approved',
  children_safety: 'Children’s safety or photos',
  ignoring_poc: 'Ignoring the POC',
  other: 'Something else'
};
const ALWAYS_SERIOUS: Category[] = ['discrimination', 'harassment', 'substances', 'children_safety'];
const STATUS: Record<Status, string> = {
  noted: 'Reminder', awaiting_hr: 'With HR', upheld: 'Upheld', upheld_no_action: 'Upheld, no further action', not_upheld: 'Not upheld'
};
const DECISIONS = { upheld: 'Upheld', upheld_no_action: 'Upheld, no further action', not_upheld: 'Not upheld' } as const;
type Decision = keyof typeof DECISIONS;
const date = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));

export function ConductPage() {
  const [params] = useSearchParams();
  const { data, error, loading, reload } = useLoad(async () => {
    const [notes, mine, options] = await Promise.all([
      rpc<ConductNote[]>('conduct_notes'), rpc<MyConductNote[]>('my_conduct_notes'), rpc<DriveOption[]>('conduct_options')
    ]);
    return { notes, mine, options };
  }, []);
  const action = useAction(reload);
  const [recording, setRecording] = useState(!!params.get('drive'));

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const notes = data?.notes ?? [];
  const mine = data?.mine ?? [];
  const options = data?.options ?? [];
  const withHr = notes.filter((n) => n.status === 'awaiting_hr');
  const rest = notes.filter((n) => n.status !== 'awaiting_hr');

  return (
    <div className="page box two-up">
      <PageHeader title="Conduct on a drive"
        lead="A short, factual note when someone breaks the Volunteer Guidelines at a drive. Reminders are kept for 12 months; serious notes go to HR, who decide within 7 days. Never name a child."
        action={options.length > 0 && !recording ? <button type="button" className="btn btn-primary" onClick={() => setRecording(true)}>Record a note</button> : undefined} />
      <Notice notice={action.notice} />
      {recording && data && <RecordForm options={options} initialDrive={params.get('drive') ?? ''} action={action} onDone={() => setRecording(false)} />}
      {loading && !data ? <PageBones label="Loading conduct notes" /> : notes.length === 0 && mine.length === 0 ? (
        <EmptyState title="No conduct notes">
          {options.length > 0 ? 'Nothing has been noted. Record a note only when something happened that the Volunteer Guidelines cover.'
            : 'Notes appear here for the drives you run, for HR and Volunteer Management, and about you. The drive’s POC and the people on a shift record them.'}
        </EmptyState>
      ) : (
        <>
          {mine.length > 0 && (
            <section aria-labelledby="mine-heading">
              <h2 id="mine-heading">About you</h2>
              <ul className="register conduct-list">{mine.map((n) => <MyRow key={n.noteId} n={n} action={action} />)}</ul>
            </section>
          )}
          {withHr.length > 0 && <NoteSection id="hr" title="With HR" items={withHr} action={action} />}
          {rest.length > 0 && <NoteSection id="all" title={withHr.length > 0 ? 'Earlier notes' : 'Notes'} items={rest} action={action} />}
        </>
      )}
    </div>
  );
}

type Action = ReturnType<typeof useAction>;

function NoteSection({ id, title, items, action }: { id: string; title: string; items: ConductNote[]; action: Action }) {
  return (
    <section aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>{title}</h2>
      <ul className="register conduct-list">{items.map((n) => <NoteRow key={n.noteId} n={n} action={action} />)}</ul>
    </section>
  );
}

function NoteRow({ n, action }: { n: ConductNote; action: Action }) {
  const [deciding, setDeciding] = useState(false);
  return (
    <li className={`register-row conduct-row is-${n.severity}`}>
      <div className="register-who has-avatar" data-initials={initials(n.name)}>
        <span className="register-name">{n.name}</span>
        <span className="register-flags">
          <span className={`conduct-state is-${n.status}`}>{STATUS[n.status]}</span>
          <span>{CATEGORIES[n.category]}</span>
          {n.askedToLeave && <span>Asked to leave</span>}
          {n.holdsCertificates && (n.status === 'awaiting_hr' || n.status === 'upheld') && <span>Certificates on hold</span>}
        </span>
      </div>
      <p className="register-times">
        {n.driveTitle}, {date(n.driveStartsAt)} · noted by {n.recordedByName}, {date(n.recordedAt)}
        {n.decideBy && <> · HR decides by {date(n.decideBy)}</>}
      </p>
      <p className="conduct-text">{n.whatHappened}</p>
      {n.reply && <p className="conduct-reply"><strong>Their reply:</strong> {n.reply}</p>}
      {n.decidedAt && <p className="conduct-reply"><strong>HR, {date(n.decidedAt)}{n.decidedByName ? ` (${n.decidedByName})` : ''}:</strong> {n.decisionNote}</p>}
      {n.canDecide && !deciding && (
        <div className="actions"><button type="button" className="btn btn-primary" aria-label={`Decide: ${n.name}`} onClick={() => setDeciding(true)}>Decide</button></div>
      )}
      {deciding && <DecideForm n={n} action={action} onDone={() => setDeciding(false)} />}
    </li>
  );
}

function MyRow({ n, action }: { n: MyConductNote; action: Action }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState('');
  const effect = n.status === 'awaiting_hr'
    ? `This drive does not count while HR looks at it${n.holdsCertificates ? ', and your certificates are on hold' : ''}.`
    : n.status === 'not_upheld' ? 'The drive counts.'
    : n.status === 'noted' ? 'A reminder only. Nothing else changes.'
    : `The drive does not count${n.status === 'upheld' && n.holdsCertificates ? ', and your certificates stay on hold' : ''}.`;
  return (
    <li className={`register-row conduct-row is-${n.severity}`}>
      <div className="register-who">
        <span className="register-name">{n.driveTitle}</span>
        <span className="register-flags">
          <span className={`conduct-state is-${n.status}`}>{STATUS[n.status]}</span>
          <span>{CATEGORIES[n.category]}</span>
        </span>
      </div>
      <p className="register-times">{date(n.driveStartsAt)} · noted {date(n.recordedAt)} · {effect}</p>
      {n.reply && <p className="conduct-reply"><strong>Your reply:</strong> {n.reply}</p>}
      {n.decidedAt && <p className="conduct-reply"><strong>HR, {date(n.decidedAt)}:</strong> {n.decisionNote}</p>}
      {n.canReply && !replying && (
        <div className="actions"><button type="button" className="btn btn-secondary" onClick={() => setReplying(true)}>Reply to HR</button></div>
      )}
      {replying && (
        <form className="register-edit" aria-label={`Reply about ${n.driveTitle}`} onSubmit={(e) => {
          e.preventDefault();
          void action.run(() => rpc('reply_to_conduct_note', { p_note_id: n.noteId, p_reply: text }), 'Reply sent to HR.').then((ok) => ok && setReplying(false));
        }}>
          <Field label="Your reply" hint="You can reply once. HR reads it before deciding.">
            <textarea required minLength={10} maxLength={1000} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={action.busy}>Send reply</button>
            <button type="button" className="btn btn-text" onClick={() => setReplying(false)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}

function DecideForm({ n, action, onDone }: { n: ConductNote; action: Action; onDone: () => void }) {
  const [decision, setDecision] = useState<Decision | ''>('');
  const [note, setNote] = useState('');
  return (
    <form className="register-edit" aria-label={`Decide on the note about ${n.name}`} onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('decide_conduct_note', { p_note_id: n.noteId, p_decision: decision, p_note: note }),
        `Decision recorded. ${n.name} has been told.`).then((ok) => ok && onDone());
    }}>
      <Field label="Decision" hint="Not upheld puts the drive back on their count and lifts any hold">
        <select required value={decision} onChange={(e) => setDecision(e.target.value as Decision)}>
          <option value="" disabled>Choose a decision</option>
          {(Object.keys(DECISIONS) as Decision[]).map((d) => <option key={d} value={d}>{DECISIONS[d]}</option>)}
        </select>
      </Field>
      <Field label="What HR decided and why" hint="The volunteer reads this">
        <textarea required minLength={4} maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Record decision</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function RecordForm({ options, initialDrive, action, onDone }: { options: DriveOption[]; initialDrive: string; action: Action; onDone: () => void }) {
  const [drive, setDrive] = useState(options.some((o) => o.driveId === initialDrive) ? initialDrive : options.length === 1 ? options[0].driveId : '');
  const [member, setMember] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const [severity, setSeverity] = useState<Severity>('reminder');
  const [what, setWhat] = useState('');
  const [left, setLeft] = useState(false);
  const people = options.find((o) => o.driveId === drive)?.people ?? [];
  const forced = category !== '' && ALWAYS_SERIOUS.includes(category);
  const serious = forced || severity === 'serious';

  if (options.length === 0) return <p className="field-hint">You can record a note from 2 hours before a drive you run or have a shift at, until 48 hours after it ends.</p>;
  return (
    <form className="register-edit conduct-form" aria-label="Record a conduct note" onSubmit={(e) => {
      e.preventDefault();
      const name = people.find((p) => p.memberId === member)?.name ?? member;
      void action.run(() => rpc('record_conduct_note', {
        p_drive_id: drive, p_member_id: member, p_category: category, p_severity: serious ? 'serious' : 'reminder',
        p_what_happened: what, p_asked_to_leave: left
      }), serious ? `Serious note recorded. ${name} and HR have been told.` : `Reminder noted. ${name} has been told.`).then((ok) => ok && onDone());
    }}>
      <Field label="Drive">
        <select required value={drive} onChange={(e) => { setDrive(e.target.value); setMember(''); }}>
          <option value="" disabled>Choose a drive</option>
          {options.map((o) => <option key={o.driveId} value={o.driveId}>{o.title}, {date(o.startsAt)}</option>)}
        </select>
      </Field>
      <Field label="Volunteer">
        <select required value={member} onChange={(e) => setMember(e.target.value)} disabled={!drive}>
          <option value="" disabled>{drive ? 'Choose who' : 'Choose the drive first'}</option>
          {people.map((p) => <option key={p.memberId} value={p.memberId}>{p.name} ({p.memberId})</option>)}
        </select>
      </Field>
      <Field label="What it was about">
        <select required value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          <option value="" disabled>Choose one</option>
          {(Object.keys(CATEGORIES) as Category[]).map((c) => <option key={c} value={c}>{CATEGORIES[c]}</option>)}
        </select>
      </Field>
      <fieldset className="conduct-severity">
        <legend>How serious</legend>
        <label><input type="radio" name="severity" checked={!serious} disabled={forced} onChange={() => setSeverity('reminder')} /> A reminder</label>
        <label><input type="radio" name="severity" checked={serious} onChange={() => setSeverity('serious')} /> Serious: goes to HR</label>
        <p className="field-hint">{forced ? 'Always serious. Their certificates and letters are held until HR decides.'
          : serious ? 'The drive will not count for them while HR looks at it.' : 'They are told; nothing else changes.'}</p>
      </fieldset>
      <Field label="What happened" hint="Facts only: what you saw or heard, and when. Do not name any child.">
        <textarea required minLength={10} maxLength={1000} rows={4} value={what} onChange={(e) => setWhat(e.target.value)} />
      </Field>
      <label className="check"><input type="checkbox" checked={left} onChange={(e) => setLeft(e.target.checked)} /> They were asked to leave the drive</label>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{serious ? 'Send to HR' : 'Record reminder'}</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
