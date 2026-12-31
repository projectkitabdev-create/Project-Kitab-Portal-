import { useState } from 'react';
import { useProfile } from '../lib/session';
import { useDraft } from '../lib/draft';
import { rpc, useAction, useLoad } from '../lib/data';
import { initials } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';

/** Migration 5300: internships and their reports (owner sign-off, 9 Dec 2026). */
type Level = 'needs_work' | 'meets' | 'strong' | 'outstanding';
type Outcome = 'completed' | 'repeat_recommended';
type Report = {
  period_from: string; period_to: string; hours: number; drives: number;
  reliability: Level; reliability_note: string; quality: Level; quality_note: string;
  communication: Level; communication_note: string; teamwork: Level; teamwork_note: string;
  went_well: string; work_on: string; outcome: Outcome; sent_at: string | null;
  reopened_at: string | null; reopen_reason: string | null; writtenByName: string;
};
export type Internship = {
  internshipId: string; memberId: string; name: string; departmentId: string | null; university: string; partnerId: string | null;
  startedOn: string; plannedEndOn: string; dueOn: string; status: 'open' | 'reported' | 'closed'; closedReason: string | null;
  supervisorMemberId: string; supervisorName: string; repeatOf: string | null;
  due: boolean; overdue: boolean; isMine: boolean; isSupervisor: boolean; canWrite: boolean; canManage: boolean;
  outcome: Outcome | null; reported: boolean; numbers: { hours: number; drives: number } | null; report: Report | null;
};
type Person = { memberId: string; name: string };
type Options = { members: Person[]; supervisors: Person[]; colleges: { partnerId: string; name: string; city: string }[] };

const LEVELS: Record<Level, string> = { needs_work: 'Needs work', meets: 'Meets', strong: 'Strong', outstanding: 'Outstanding' };
const AREAS = [
  { key: 'reliability', label: 'Reliability', hint: 'On time, kept commitments, gave 24 hours’ notice' },
  { key: 'quality', label: 'Quality of work', hint: 'What they made or ran, and how well' },
  { key: 'communication', label: 'Communication', hint: 'Updates, questions, replies' },
  { key: 'teamwork', label: 'Teamwork and conduct', hint: 'With the team and the children (Volunteer Guidelines)' }
] as const;
type AreaKey = (typeof AREAS)[number]['key'];
const OUTCOMES: Record<Outcome, string> = { completed: 'Completed', repeat_recommended: 'Repeat recommended' };
const date = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => new Date(new Date(iso).getTime() + n * 86400e3).toISOString().slice(0, 10);

export function InternshipsPage() {
  const { data, error, loading, reload } = useLoad(() => rpc<Internship[]>('internships'), []);
  const action = useAction(reload);
  const [opening, setOpening] = useState<{ memberId?: string; repeatOf?: string } | null>(null);
  const list = data ?? [];
  const hr = list.some((i) => i.canManage);

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  const toWrite = list.filter((i) => i.canWrite);
  const open = list.filter((i) => i.status === 'open' && !i.canWrite);
  const done = list.filter((i) => i.status !== 'open');

  return (
    <div className="page box two-up">
      <PageHeader title="Internships"
        lead="Every intern has a supervisor who writes an honest report after at least a month. The intern reads it as soon as it is sent."
        action={hr && !opening ? <button type="button" className="btn btn-primary" onClick={() => setOpening({})}>Open an internship</button> : undefined} />
      <Notice notice={action.notice} />
      {opening && <OpenForm initial={opening} action={action} onDone={() => setOpening(null)} />}
      {loading && !data ? <PageBones label="Loading internships" /> : list.length === 0 ? (
        <EmptyState title="No internships here">Internships you take part in, supervise or look after appear here. HR opens them.</EmptyState>
      ) : (
        <>
          {toWrite.length > 0 && <Section id="write" title="Reports to write" items={toWrite} action={action} onRepeat={setOpening} />}
          {open.length > 0 && <Section id="open" title="Under way" items={open} action={action} onRepeat={setOpening} />}
          {done.length > 0 && <Section id="done" title="Reported and closed" items={done} action={action} onRepeat={setOpening} />}
        </>
      )}
    </div>
  );
}

type Action = ReturnType<typeof useAction>;

function Section({ id, title, items, action, onRepeat }: {
  id: string; title: string; items: Internship[]; action: Action; onRepeat: (o: { memberId: string; repeatOf: string }) => void;
}) {
  return (
    <section aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>{title}</h2>
      <ul className="register internship-list">{items.map((i) => <Row key={i.internshipId} i={i} action={action} onRepeat={onRepeat} />)}</ul>
    </section>
  );
}

function Row({ i, action, onRepeat }: { i: Internship; action: Action; onRepeat: (o: { memberId: string; repeatOf: string }) => void }) {
  const { byId } = useDepartments();
  const [mode, setMode] = useState<'none' | 'write' | 'read' | 'supervisor' | 'close' | 'reopen'>('none');
  const who = i.isMine ? 'Your internship' : i.name;
  const state = i.status === 'closed' ? 'Closed'
    : i.reported ? `Reported: ${OUTCOMES[i.outcome ?? 'completed']}`
    : i.overdue ? `Report overdue (due ${date(i.dueOn)})`
    : i.due ? `Report due since ${date(i.dueOn)}`
    : `Report due from ${date(i.dueOn)}`;
  const tone = i.status === 'closed' ? 'closed' : i.reported ? 'reported' : i.overdue ? 'overdue' : i.due ? 'due' : 'waiting';

  return (
    <li className={`register-row internship-row is-${tone}`}>
      <div className="register-who has-avatar" data-initials={initials(i.name)}>
        <span className="register-name">{who}</span>
        <span className="register-flags">
          <span className={`internship-state is-${tone}`}>{state}</span>
          {i.departmentId && <span>{departmentName(byId, i.departmentId)}</span>}
          <span>{i.university}</span>
          {i.repeatOf && <span>Repeat</span>}
        </span>
      </div>
      <p className="register-times">
        {date(i.startedOn)} to {date(i.plannedEndOn)} · Supervisor {i.isSupervisor ? 'you' : i.supervisorName}
        {i.numbers && <> · {fmtHours(i.numbers.hours)} counted, {i.numbers.drives} {i.numbers.drives === 1 ? 'drive' : 'drives'}</>}
        {i.closedReason && <> · {i.closedReason}</>}
      </p>
      {mode === 'none' && (
        <div className="actions">
          {i.canWrite && <button type="button" className="btn btn-primary" aria-label={`Write the report: ${i.name}`} onClick={() => setMode('write')}>
            {i.report?.reopened_at ? 'Rewrite the report' : 'Write the report'}</button>}
          {i.report && i.report.sent_at && <button type="button" className="btn btn-secondary" aria-label={`Read the report: ${who}`} onClick={() => setMode('read')}>Read the report</button>}
          {i.canManage && i.status === 'open' && <>
            <button type="button" className="btn btn-text" aria-label={`Change supervisor: ${i.name}`} onClick={() => setMode('supervisor')}>Change supervisor</button>
            <button type="button" className="btn btn-text" aria-label={`Close: ${i.name}`} onClick={() => setMode('close')}>Close</button>
          </>}
          {i.canManage && i.status === 'reported' && <button type="button" className="btn btn-text" aria-label={`Reopen the report: ${i.name}`} onClick={() => setMode('reopen')}>Reopen the report</button>}
          {i.canManage && i.status !== 'open' && <button type="button" className="btn btn-text" aria-label={`Open a repeat: ${i.name}`}
            onClick={() => onRepeat({ memberId: i.memberId, repeatOf: i.internshipId })}>Open a repeat</button>}
        </div>
      )}
      {mode === 'write' && <ReportForm i={i} action={action} onDone={() => setMode('none')} />}
      {mode === 'read' && i.report && <ReportView r={i.report} onClose={() => setMode('none')} />}
      {mode === 'supervisor' && <SupervisorForm i={i} action={action} onDone={() => setMode('none')} />}
      {(mode === 'close' || mode === 'reopen') && (
        <ReasonForm label={mode === 'close' ? `Close the internship: ${i.name}` : `Reopen the report: ${i.name}`}
          hint={mode === 'close' ? 'Why it ends without a report' : 'What needs changing. The sent report is kept in the audit log.'}
          submit={mode === 'close' ? 'Close internship' : 'Reopen report'} action={action} onDone={() => setMode('none')}
          send={(reason) => mode === 'close'
            ? action.run(() => rpc('close_internship', { p_internship_id: i.internshipId, p_reason: reason }), `Internship for ${i.name} closed.`)
            : action.run(() => rpc('reopen_internship_report', { p_internship_id: i.internshipId, p_reason: reason }), `Report for ${i.name} reopened. The supervisor has been told.`)} />
      )}
    </li>
  );
}

const fmtHours = (h: number) => `${Number(h).toLocaleString('en-IN', { maximumFractionDigits: 1 })} h`;

function ReportView({ r, onClose }: { r: Report; onClose: () => void }) {
  return (
    <article className="internship-report" aria-label="Internship report">
      <p className="internship-report-meta">
        {date(r.period_from)} to {date(r.period_to)} · {fmtHours(r.hours)} counted, {r.drives} {r.drives === 1 ? 'drive' : 'drives'} · by {r.writtenByName}
        {r.sent_at && <>, sent {date(r.sent_at)}</>}
      </p>
      <p className="internship-outcome"><strong>{OUTCOMES[r.outcome]}</strong></p>
      <dl className="internship-areas">
        {AREAS.map((a) => (
          <div key={a.key}>
            <dt>{a.label}</dt>
            <dd><Stars level={r[a.key]} /> <strong>{LEVELS[r[a.key]]}</strong> · {r[`${a.key}_note` as const]}</dd>
          </div>
        ))}
      </dl>
      <h3>What went well</h3>
      <p>{r.went_well}</p>
      <h3>What to work on</h3>
      <p>{r.work_on}</p>
      <div className="actions"><button type="button" className="btn btn-text" onClick={onClose}>Close the report</button></div>
    </article>
  );
}

function ReportForm({ i, action, onDone }: { i: Internship; action: Action; onDone: () => void }) {
  const prior = i.report;
  const [levels, setLevels] = useState<Record<AreaKey, Level | ''>>({
    reliability: prior?.reliability ?? '', quality: prior?.quality ?? '', communication: prior?.communication ?? '', teamwork: prior?.teamwork ?? ''
  });
  const [notes, setNotes] = useState<Record<AreaKey, string>>({
    reliability: prior?.reliability_note ?? '', quality: prior?.quality_note ?? '',
    communication: prior?.communication_note ?? '', teamwork: prior?.teamwork_note ?? ''
  });
  const me = useProfile().member.memberId;
  const [wentWell, setWentWell, clearWell] = useDraft(`${me}.intern.${i.internshipId}.well`, prior?.went_well ?? '');
  const [workOn, setWorkOn, clearWork] = useDraft(`${me}.intern.${i.internshipId}.work`, prior?.work_on ?? '');
  const [outcome, setOutcome] = useState<Outcome | ''>(prior?.outcome ?? '');

  return (
    <form className="register-edit internship-form" aria-label={`Internship report: ${i.name}`} onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('send_internship_report', {
        p_internship_id: i.internshipId,
        p_reliability: levels.reliability, p_reliability_note: notes.reliability, p_quality: levels.quality, p_quality_note: notes.quality,
        p_communication: levels.communication, p_communication_note: notes.communication, p_teamwork: levels.teamwork, p_teamwork_note: notes.teamwork,
        p_went_well: wentWell, p_work_on: workOn, p_outcome: outcome
      }), `Report sent to ${i.name}.`).then((ok) => { if (ok) { clearWell(); clearWork(); onDone(); } });
    }}>
      {i.numbers && <p className="internship-report-meta">The portal adds their counted hours and drives since {date(i.startedOn)}: {fmtHours(i.numbers.hours)}, {i.numbers.drives} {i.numbers.drives === 1 ? 'drive' : 'drives'} so far.</p>}
      {prior?.reopen_reason && <p className="internship-report-meta">HR reopened it: {prior.reopen_reason}</p>}
      {AREAS.map((a) => (
        <fieldset key={a.key} className="internship-area">
          <legend>{a.label}</legend>
          <p className="field-hint">{a.hint}</p>
          <StarPick name={`rate-${a.key}`} label={`${a.label}: rating`} value={levels[a.key]}
            onChange={(l) => setLevels({ ...levels, [a.key]: l })} />
          <Field label={`${a.label}: one-line reason`}>
            <input type="text" required minLength={4} maxLength={300} value={notes[a.key]} onChange={(e) => setNotes({ ...notes, [a.key]: e.target.value })} />
          </Field>
        </fieldset>
      ))}
      <Field label="What went well" hint="At least a sentence">
        <textarea required minLength={10} maxLength={1000} rows={3} value={wentWell} onChange={(e) => setWentWell(e.target.value)} />
      </Field>
      <Field label="What to work on" hint="At least a sentence. Honest, no grace marks.">
        <textarea required minLength={10} maxLength={1000} rows={3} value={workOn} onChange={(e) => setWorkOn(e.target.value)} />
      </Field>
      <Field label="Outcome">
        <select required value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
          <option value="" disabled>Choose an outcome</option>
          <option value="completed">Completed</option>
          <option value="repeat_recommended">Repeat recommended</option>
        </select>
      </Field>
      <p className="field-hint">Once sent, the report is locked and {i.name} reads it straight away. Only HR can reopen it.</p>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Send the report</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function ReasonForm({ label, hint, submit, action, send, onDone }: {
  label: string; hint: string; submit: string; action: Action; send: (reason: string) => Promise<boolean>; onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <form className="register-edit" aria-label={label} onSubmit={(e) => { e.preventDefault(); void send(reason).then((ok) => ok && onDone()); }}>
      <Field label="Reason" hint={hint}>
        <input type="text" required minLength={4} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{submit}</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function SupervisorForm({ i, action, onDone }: { i: Internship; action: Action; onDone: () => void }) {
  const { data } = useLoad(() => rpc<Options>('internship_options', { p_member_id: i.memberId }), [i.memberId]);
  const [who, setWho] = useState('');
  const [note, setNote] = useState('');
  const choices = (data?.supervisors ?? []).filter((p) => p.memberId !== i.supervisorMemberId);
  return (
    <form className="register-edit" aria-label={`Supervisor for ${i.name}`} onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('change_internship_supervisor', { p_internship_id: i.internshipId, p_supervisor_member_id: who, p_note: note }),
        `Supervisor changed for ${i.name}.`).then((ok) => ok && onDone());
    }}>
      <Field label="New supervisor" hint="A director, manager or acting manager of the intern’s department">
        <select required value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="" disabled>{data ? (choices.length ? 'Choose a supervisor' : 'No one else can supervise') : 'Loading…'}</option>
          {choices.map((p) => <option key={p.memberId} value={p.memberId}>{p.name} ({p.memberId})</option>)}
        </select>
      </Field>
      <Field label="Why">
        <input type="text" required minLength={4} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Manager on leave" />
      </Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Change supervisor</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function OpenForm({ initial, action, onDone }: { initial: { memberId?: string; repeatOf?: string }; action: Action; onDone: () => void }) {
  const [member, setMember] = useState(initial.memberId ?? '');
  const { data } = useLoad(() => rpc<Options>('internship_options', { p_member_id: member || null }), [member]);
  const [supervisor, setSupervisor] = useState('');
  const [college, setCollege] = useState('');
  const [typed, setTyped] = useState('');
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState(addDays(today(), 60));
  const members = data?.members ?? [];
  const repeatName = initial.memberId && !members.some((m) => m.memberId === initial.memberId) ? initial.memberId : null;

  return (
    <form className="register-edit internship-form" aria-label={initial.repeatOf ? 'Open a repeat internship' : 'Open an internship'} onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('open_internship', {
        p_member_id: member, p_started_on: start, p_planned_end_on: end, p_supervisor_member_id: supervisor,
        p_partner_id: college && college !== 'other' ? college : null, p_university: college === 'other' ? typed : null,
        p_repeat_of: initial.repeatOf ?? null
      }), 'Internship opened. The intern and the supervisor have been told.').then((ok) => ok && onDone());
    }}>
      <Field label="Intern">
        <select required value={member} onChange={(e) => { setMember(e.target.value); setSupervisor(''); }} disabled={!!initial.memberId}>
          <option value="" disabled>{data ? 'Choose a member' : 'Loading…'}</option>
          {repeatName && <option value={repeatName}>{repeatName}</option>}
          {members.map((m) => <option key={m.memberId} value={m.memberId}>{m.name} ({m.memberId})</option>)}
        </select>
      </Field>
      <Field label="Supervisor" hint="A director, manager or acting manager of the intern’s department">
        <select required value={supervisor} onChange={(e) => setSupervisor(e.target.value)} disabled={!member}>
          <option value="" disabled>{!member ? 'Choose the intern first' : (data?.supervisors.length ? 'Choose a supervisor' : 'No supervisor in their department')}</option>
          {(data?.supervisors ?? []).map((p) => <option key={p.memberId} value={p.memberId}>{p.name} ({p.memberId})</option>)}
        </select>
      </Field>
      <Field label="University">
        <select required value={college} onChange={(e) => setCollege(e.target.value)}>
          <option value="" disabled>Choose a college</option>
          {(data?.colleges ?? []).map((c) => <option key={c.partnerId} value={c.partnerId}>{c.name}, {c.city}</option>)}
          <option value="other">Not a partner: type it in</option>
        </select>
      </Field>
      {college === 'other' && (
        <Field label="University name">
          <input type="text" required minLength={2} maxLength={160} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
      )}
      <Field label="Start date"><input type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      <Field label="Planned end" hint="At least 30 days after the start"><input type="date" required min={addDays(start, 30)} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Open internship</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

const ORDER: Level[] = ['needs_work', 'meets', 'strong', 'outstanding'];
const STAR = 'M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z';

/** A rating shown as one to four stars; the words sit beside it. */
function Stars({ level }: { level: Level }) {
  const n = ORDER.indexOf(level) + 1;
  return (
    <span className="stars" aria-hidden="true">
      {ORDER.map((l, i) => <svg key={l} viewBox="0 0 24 24" className={i < n ? 'is-on' : undefined}><path d={STAR} /></svg>)}
    </span>
  );
}

/** The rating picker: four stars, each a radio button named with its level. */
function StarPick({ name, label, value, onChange }: { name: string; label: string; value: Level | ''; onChange: (l: Level) => void }) {
  const n = value ? ORDER.indexOf(value) + 1 : 0;
  return (
    <div className="field">
      <span className="field-label" id={`${name}-label`}>{label}</span>
      <div className="star-pick" role="radiogroup" aria-labelledby={`${name}-label`}>
        {ORDER.map((l, i) => (
          <label key={l} className={i < n ? 'is-on' : undefined}>
            <input type="radio" name={name} value={l} required checked={value === l} onChange={() => onChange(l)} className="visually-hidden" />
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={STAR} /></svg>
            <span className="visually-hidden">{LEVELS[l]}</span>
          </label>
        ))}
        <span className="star-word">{value ? LEVELS[value] : 'Choose a rating'}</span>
      </div>
    </div>
  );
}
