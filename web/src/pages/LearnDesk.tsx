import { useState, type FormEvent } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { AGES, ageWords, type LearnStep, type LearnVersion } from '../lib/learn';
import { Field, Notice } from '../components/Ui';
import { LearnRead } from '../components/LearnRead';
import { EmptyState, ErrorState } from '../components/States';
import { SkeletonList } from '../components/Skeleton';

type Access = 'approve' | 'write' | 'see' | null;
type Kind = LearnVersion['kind'];
type Open = LearnVersion & { status: 'draft' | 'submitted' | 'returned'; writtenAt: string; writtenBy: string; mine: boolean; note: string; ownWords: boolean };
type Item = {
  itemId: string; kind: Kind; retired: boolean; live: (LearnVersion & { writtenBy: string; approvedBy: string; approvedAt: string }) | null; open: Open | null;
  drives: number; readers: number; worked: { yes: number; partly: number; no: number } | null; hard: string[] | null;
};
type Desk = { modules: Access; instructions: Access; items: Item[] };

const STATE = { draft: 'Draft', submitted: 'Waiting for approval', returned: 'Sent back' };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Teaching modules and pre-drive instructions for volunteers: written by one person, approved by
    another. A change to one in use waits for approval while the old one stays (docs/LEARN.md). */
export function LearnDesk() {
  const load = useLoad(() => rpc<Desk>('learn_desk'), [], { cacheKey: false });
  const action = useAction(() => load.reload());
  const [kind, setKind] = useState<Kind | null>(null);
  /** An item's id, or 'new'. */
  const [editing, setEditing] = useState<string | null>(null);
  const d = load.data;
  if (load.error && !d) return <ErrorState message={load.error} onRetry={() => void load.reload()} />;
  if (!d) return <SkeletonList label="Loading Learn" />;
  const writes = (a: Access) => a === 'approve' || a === 'write';
  const shown: Kind = kind ?? (!writes(d.modules) && writes(d.instructions) ? 'instruction' : 'module');
  const access = shown === 'module' ? d.modules : d.instructions;
  const items = d.items.filter((i) => i.kind === shown);
  const open = items.filter((i) => i.open);
  const live = items.filter((i) => i.live && !i.retired);
  const retired = items.filter((i) => i.live && i.retired);
  const save = (id: string | null, content: Record<string, unknown>, submit: boolean) =>
    void action.run(() => rpc('learn_save', { p_item_id: id, p_kind: shown, p_content: content, p_submit: submit }), submit ? 'Sent for approval. Somebody else can approve it now.' : 'Draft saved.')
      .then((ok) => { if (ok) setEditing(null); });
  const form = (id: string | null, start: Partial<Open>) => <LearnForm kind={shown} start={start} topics={[...new Set(d.items.map((i) => (i.live ?? i.open)!.topic).filter(Boolean))]} busy={action.busy} onCancel={() => setEditing(null)} onSave={(c, s) => save(id, c, s)} />;

  return (
    <div className="vol-overview">
      <p>Volunteers read these in the Learn tab of their app, even with no signal. One person writes and a different person approves.</p>
      <div className="chips" role="group" aria-label="Show in Learn">
        <button type="button" className="chip" aria-pressed={shown === 'module'} onClick={() => { setKind('module'); setEditing(null); }}>Modules</button>
        <button type="button" className="chip" aria-pressed={shown === 'instruction'} onClick={() => { setKind('instruction'); setEditing(null); }}>Instructions</button>
      </div>
      <Notice notice={action.notice} />
      {writes(access) && (editing === 'new' ? form(null, {})
        : <div className="actions"><button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>{shown === 'module' ? 'Write a module' : 'Write instructions'}</button></div>)}
      {open.length > 0 && (
        <section aria-label="Being written">
          <h2>Being written</h2>
          <ul className="sub-list">{open.map((i) => <li className="card sub-row" key={i.itemId}>
            {editing === i.itemId ? form(i.itemId, i.open!) : <OpenRow i={i} o={i.open!} access={access} action={action} onEdit={() => setEditing(i.itemId)} />}
          </li>)}</ul>
        </section>
      )}
      <section aria-label="In use">
        <h2>In use</h2>
        {live.length === 0 ? <EmptyState title="Nothing here yet">{shown === 'module' ? 'Approved modules appear here, and in the volunteers’ app.' : 'Approved instructions appear here, and in the volunteers’ app.'}</EmptyState>
          : <ul className="sub-list">{live.map((i) => <li className="card sub-row" key={i.itemId}>
            {editing === i.itemId && !i.open ? form(i.itemId, i.live!) : <LiveRow i={i} access={access} action={action} onEdit={() => setEditing(i.itemId)} />}
          </li>)}</ul>}
      </section>
      {retired.length > 0 && (
        <section aria-label="Out of use">
          <h2>Out of use</h2>
          <ul className="sub-list">{retired.map((i) => <li className="card sub-row" key={i.itemId}><LiveRow i={i} access={access} action={action} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function OpenRow({ i, o, access, action, onEdit }: { i: Item; o: Open; access: Access; action: ReturnType<typeof useAction>; onEdit: () => void }) {
  const [asking, setAsking] = useState<'return' | 'discard' | null>(null);
  const [note, setNote] = useState('');
  const decide = (what: 'approve' | 'return' | 'discard', done: string) => void action.run(() => rpc('learn_decide', { p_version_id: o.versionId, p_decision: what, p_written_at: o.writtenAt, p_note: what === 'return' ? note : '' }), done).then(() => setAsking(null));
  const canDecide = access === 'approve' && o.status === 'submitted' && !o.mine;
  return (
    <>
      <div className="sub-head">
        <div><h3>{o.title}</h3><p className="subtle">Last written by {o.writtenBy}, {formatDate(o.writtenAt)}.{i.live ? ' A change to one in use, which stays until this is approved.' : ''}</p></div>
        <span className={`sub-state${o.status === 'returned' ? ' is-late' : ''}`}>{STATE[o.status]}</span>
      </div>
      {o.status === 'returned' && o.note && <p className="sub-text"><strong>Why it came back:</strong> {o.note}</p>}
      <details open={canDecide}><summary>Read it</summary><LearnRead v={o} /></details>
      {asking === 'return' ? (
        <form className="kipo-form" onSubmit={(e) => { e.preventDefault(); decide('return', 'Sent back to the writer.'); }}>
          <Field label="What needs to change?"><textarea value={note} onChange={(e) => setNote(e.target.value)} minLength={3} maxLength={500} rows={3} required autoFocus /></Field>
          <div className="actions"><button type="submit" className="btn btn-primary" disabled={action.busy}>Send it back</button><button type="button" className="btn btn-secondary" onClick={() => setAsking(null)}>Cancel</button></div>
        </form>
      ) : asking === 'discard' ? (
        <div className="actions"><button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => decide('discard', 'Deleted.')}>Yes, delete it</button><button type="button" className="btn btn-secondary" onClick={() => setAsking(null)}>Keep it</button></div>
      ) : (
        <div className="actions">
          {canDecide && <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => decide('approve', 'Approved. Volunteers can read it now.')}>Approve</button>}
          {canDecide && <button type="button" className="btn btn-secondary" onClick={() => setAsking('return')}>Send back</button>}
          <button type="button" className="btn btn-secondary" onClick={onEdit}>{o.status === 'submitted' ? 'Change' : 'Carry on writing'}</button>
          {(access === 'approve' || o.mine) && <button type="button" className="btn btn-secondary" onClick={() => setAsking('discard')}>Delete</button>}
        </div>
      )}
      {o.mine && access === 'approve' && o.status === 'submitted' && <p className="subtle">You wrote some of this, so somebody else has to approve it.</p>}
      {!o.mine && canDecide && <p className="subtle">If you change it yourself, somebody else has to approve it.</p>}
    </>
  );
}

function LiveRow({ i, access, action, onEdit }: { i: Item; access: Access; action: ReturnType<typeof useAction>; onEdit?: () => void }) {
  const [sure, setSure] = useState(false);
  const v = i.live!;
  const w = i.worked;
  const answers = w ? w.yes + w.partly + w.no : 0;
  const retire = (out: boolean) => void action.run(() => rpc('learn_retire', { p_item_id: i.itemId, p_retired: out }), out ? 'Out of use. Drives that already have it keep it.' : 'Back in use.').then(() => setSure(false));
  return (
    <>
      <div className="sub-head">
        <div><h3>{v.title}</h3><p className="subtle">{i.kind === 'module' ? `${v.topic}. ${ageWords(v.ageGroup)}. ` : ''}Written by {v.writtenBy}, approved by {v.approvedBy}, {formatDate(v.approvedAt)}.</p></div>
        <span className="sub-state">{i.retired ? 'Out of use' : 'In use'}</span>
      </div>
      <p>{i.kind === 'module' ? `On ${plural(i.drives, 'drive')}. ` : ''}Read by {i.readers === 1 ? '1 person' : `${i.readers} people`}.{answers > 0 ? ` Did it work? Yes ${w!.yes}, partly ${w!.partly}, no ${w!.no}.` : ''}</p>
      {!!i.hard?.length && <details><summary>What volunteers found hard ({i.hard.length})</summary><ul className="learn-hard">{i.hard.map((h, n) => <li key={n} className="sub-text">{h}</li>)}</ul></details>}
      <details><summary>Read it</summary><LearnRead v={v} /></details>
      {(access === 'approve' || access === 'write') && (
        <div className="actions">
          {onEdit && !i.open && <button type="button" className="btn btn-secondary" onClick={onEdit}>Change</button>}
          {access === 'approve' && (i.retired ? <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => retire(false)}>Use it again</button>
            : sure ? <><button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => retire(true)}>Yes, stop using it</button><button type="button" className="btn btn-secondary" onClick={() => setSure(false)}>Keep it</button></>
              : <button type="button" className="btn btn-secondary" onClick={() => setSure(true)}>Stop using it</button>)}
        </div>
      )}
      {i.open && !i.retired && <p className="subtle">A change is being written.</p>}
    </>
  );
}

const PARTS = [['Show', '5', 'What the volunteer does while the children watch.'], ['Try', '10', 'What everyone does together.'], ['Apply', '10', 'What each child does.'], ['Share', '5', 'What to ask at the end.']];

function LearnForm({ kind, start, topics, busy, onSave, onCancel }: {
  kind: Kind; start: Partial<Open>; topics: string[]; busy: boolean; onSave: (content: Record<string, unknown>, submit: boolean) => void; onCancel: () => void;
}) {
  const module = kind === 'module';
  const [f, setF] = useState({ title: start.title ?? '', topic: start.topic ?? '', ageGroup: start.ageGroup ?? '', goal: start.goal ?? '', bring: start.bring ?? '', driveUrl: start.driveUrl ?? '' });
  const [steps, setSteps] = useState<{ name: string; minutes: string; text: string }[]>((start.steps ?? (module ? PARTS.map(([name, minutes]) => ({ name, minutes: Number(minutes), text: '' })) : [{ name: '', minutes: null, text: '' }] as LearnStep[]))
    .map((s) => ({ name: s.name, minutes: s.minutes ? String(s.minutes) : '', text: s.text })));
  const [hi, setHi] = useState(!!start.hindi);
  const [h, setH] = useState({ title: start.hindi?.title ?? '', goal: start.hindi?.goal ?? '', bring: start.hindi?.bring ?? '', steps: start.hindi?.steps ?? [] });
  const [own, setOwn] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const setStep = (i: number, k: 'name' | 'minutes' | 'text', value: string) => setSteps(steps.map((s, n) => (n === i ? { ...s, [k]: value } : s)));
  const setHiStep = (i: number, value: string) => setH({ ...h, steps: steps.map((_, n) => (n === i ? value : h.steps[n] ?? '')) });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const send = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'send';
    onSave({ ...f, steps, ownWords: own, hindi: hi ? { ...h, steps: steps.map((_, n) => h.steps[n] ?? '') } : null }, send);
  };
  return (
    <form className="kipo-form learn-form" onSubmit={submit} aria-label={module ? 'Module' : 'Instructions'}>
      <Field label="Title"><input type="text" value={f.title} onChange={set('title')} minLength={3} maxLength={100} required autoFocus /></Field>
      {module && <Field label="Topic" hint="Choose one already used where you can, so volunteers find them together."><input type="text" list="learn-topics" value={f.topic} onChange={set('topic')} maxLength={40} required /></Field>}
      {module && <datalist id="learn-topics">{topics.map((t) => <option key={t} value={t} />)}</datalist>}
      {module && <Field label="Age group"><select value={f.ageGroup} onChange={set('ageGroup')}><option value="">All ages</option>{AGES.map((a) => <option key={a} value={a}>{ageWords(a)}</option>)}</select></Field>}
      <Field label={module ? 'Goal' : 'What this is for'} hint={module ? 'What the children can do afterwards, in one sentence.' : 'One or two sentences.'}><textarea value={f.goal} onChange={set('goal')} minLength={5} maxLength={400} rows={2} required /></Field>
      <Field label="What to bring"><input type="text" value={f.bring} onChange={set('bring')} maxLength={400} /></Field>
      <p>No names, phone numbers or photos of children, here or in the Drive file.</p>
      {steps.map((s, i) => (
        <fieldset key={i} className="learn-step">
          <legend>{module ? `${i + 1}. ${s.name}` : `Step ${i + 1}`}</legend>
          {!module && <Field label="Heading"><input type="text" value={s.name} onChange={(e) => setStep(i, 'name', e.target.value)} maxLength={60} /></Field>}
          {module && <Field label="Minutes"><input type="number" inputMode="numeric" min={1} max={99} value={s.minutes} onChange={(e) => setStep(i, 'minutes', e.target.value)} required /></Field>}
          <Field label="What to do" hint={module ? PARTS[i]?.[2] : undefined}><textarea value={s.text} onChange={(e) => setStep(i, 'text', e.target.value)} minLength={3} maxLength={800} rows={3} required /></Field>
          {hi && <Field label="What to do, in Hindi"><textarea lang="hi" value={h.steps[i] ?? ''} onChange={(e) => setHiStep(i, e.target.value)} minLength={3} maxLength={1000} rows={3} required /></Field>}
        </fieldset>
      ))}
      {!module && <div className="actions">
        {steps.length < 8 && <button type="button" className="btn btn-secondary" onClick={() => setSteps([...steps, { name: '', minutes: '', text: '' }])}>Add a step</button>}
        {steps.length > 1 && <button type="button" className="btn btn-secondary" onClick={() => { setSteps(steps.slice(0, -1)); setH({ ...h, steps: h.steps.slice(0, steps.length - 1) }); }}>Remove the last step</button>}
      </div>}
      <label className="sub-check"><input type="checkbox" checked={hi} onChange={(e) => setHi(e.target.checked)} /> Add it in Hindi too</label>
      {hi && <>
        <Field label="Title in Hindi"><input type="text" lang="hi" value={h.title} onChange={(e) => setH({ ...h, title: e.target.value })} minLength={3} maxLength={140} required /></Field>
        <Field label={module ? 'Goal in Hindi' : 'What this is for, in Hindi'}><textarea lang="hi" value={h.goal} onChange={(e) => setH({ ...h, goal: e.target.value })} minLength={5} maxLength={500} rows={2} required /></Field>
        <Field label="What to bring, in Hindi"><input type="text" lang="hi" value={h.bring} onChange={(e) => setH({ ...h, bring: e.target.value })} maxLength={500} /></Field>
      </>}
      <Field label="Google Drive link to the full version" hint="In Drive, set sharing to “Anyone with the link” as Viewer. Otherwise volunteers can’t open it."><input type="url" value={f.driveUrl} onChange={set('driveUrl')} pattern="https://(drive|docs)\.google\.com/.*" title="A link that starts with https://drive.google.com or https://docs.google.com" maxLength={500} placeholder="https://drive.google.com/" /></Field>
      <label className="sub-check"><input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Our team wrote this. It was not written by AI.</label>
      <div className="actions">
        <button type="submit" value="send" className="btn btn-primary" disabled={busy || !own}>Send for approval</button>
        <button type="submit" value="draft" className="btn btn-secondary" disabled={busy}>Save draft</button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
      {!own && <p className="field-hint">Tick the box above to send it for approval.</p>}
    </form>
  );
}
