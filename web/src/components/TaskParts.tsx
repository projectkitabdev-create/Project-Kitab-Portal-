import { useState } from 'react';
import { formatDate, humanize, rpc, useAction, useLoad } from '../lib/data';
import { useProfile } from '../lib/session';
import { Field, Notice } from './Ui';
import '../styles/task-parts.css';

/* Tasks in parts (docs/TASK-PARTS.md): one task, 2 to 10 parts, a different person on each.
   The whole completes by itself when every part has been approved. */

type SplitPart = { assignmentId: string; part: number; title: string; memberId: string; who: string; status: string; due: string | null };
type SplitTask = { splitRef: string; title: string; description: string; due: string | null; state: 'open' | 'complete' | 'cancelled'; parts: SplitPart[] };

const PART_STATUS: Record<string, string> = {
  assigned: 'Not started', in_progress: 'In progress', submitted: 'With the reviewer', changes_requested: 'Changes requested', approved: 'Approved', cancelled: 'Cancelled'
};

function Progress({ task }: { task: SplitTask }) {
  const me = useProfile().member.memberId;
  const done = task.parts.filter((p) => p.status === 'approved').length;
  const n = task.parts.length;
  return (
    <>
      <p className="muted">
        {task.state === 'complete' ? `Complete. All ${n} parts are approved.`
          : task.state === 'cancelled' ? 'This task was cancelled.'
          : `${done} of ${n} parts approved. The task is complete when all ${n} are.`}
      </p>
      <span className={`split-bar${task.state === 'complete' ? ' is-complete' : ''}`} aria-hidden="true"><i style={{ transform: `scaleX(${done / n})` }} /></span>
      <ol className="split-parts">
        {task.parts.map((p) => (
          <li key={p.assignmentId} className={`is-${p.status}`}>
            <span className="split-num" aria-hidden="true">{p.status === 'approved' ? '✓' : p.part}</span>
            <span><b>{p.title}</b><br />
              <span className="muted">{p.memberId === me ? 'You' : p.who} · {PART_STATUS[p.status] ?? humanize(p.status)}{p.due && p.status !== 'approved' ? ` · due ${formatDate(p.due)}` : ''}</span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** On a part's own page: the whole task, and how far everyone else is. */
export function PartOf({ assignmentId, status, own }: { assignmentId: string; status: string; own: string }) {
  const { data } = useLoad(() => rpc<SplitTask | null>('split_task', { p_assignment_id: assignmentId }), [assignmentId, status], { cacheKey: false });
  if (!data?.parts) return null;
  const mine = data.parts.find((p) => p.assignmentId === assignmentId);
  return (
    <section className="task-shared" aria-label="The whole task">
      <h2 className="task-form-title">{mine ? `Part ${mine.part} of ${data.parts.length}` : 'Part'} of “{data.title}”</h2>
      {data.description !== own && <p>{data.description}</p>}
      <Progress task={data} />
    </section>
  );
}

/** On the Board, for those who see the department's work. Hidden when there are none. */
export function SplitTasks({ dept, canAssign, version, onChange }: { dept: string; canAssign: boolean; version: string; onChange: () => void }) {
  const list = useLoad(() => rpc<SplitTask[]>('department_split_tasks', { p_department_id: dept }), [dept, version], { cacheKey: false });
  const action = useAction(async () => { await list.reload(); onChange(); });
  const tasks = Array.isArray(list.data) ? list.data : [];
  if (tasks.length === 0) return <Notice notice={action.notice} />;
  return (
    <section className="card" aria-labelledby={`split-${dept}`}>
      <h2 id={`split-${dept}`}>Tasks in parts</h2>
      <Notice notice={action.notice} />
      <ul className="plain-list split-tasks">
        {tasks.map((t) => (
          <li key={t.splitRef}>
            <p><strong>{t.title}</strong>{t.due && <span className="muted"> · due {formatDate(t.due)}</span>}</p>
            <Progress task={t} />
            {canAssign && t.state === 'open' && <CancelWhole t={t} action={action} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CancelWhole({ t, action }: { t: SplitTask; action: ReturnType<typeof useAction> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Cancel the whole task<span className="visually-hidden">: {t.title}</span></button>;
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('cancel_split_task', { p_split_ref: t.splitRef, p_reason: reason }), 'Task cancelled. Approved parts keep their approval.'); }}>
      <Field label="Reason (10+ characters)"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={1000} required /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-danger" disabled={action.busy}>Cancel all open parts</button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Keep it</button>
      </div>
    </form>
  );
}

export type PartDraft = { key: number; assignee: string; title: string; description: string; dueDate: string; hours: string };
let nextKey = 0;
export const blankPart = (): PartDraft => ({ key: nextKey++, assignee: '', title: '', description: '', dueDate: '', hours: '' });

/** The assign form's part rows. A person already chosen for one part is not offered for another. */
export function PartRows({ parts, setParts, people, due }: {
  parts: PartDraft[]; setParts: (p: PartDraft[]) => void; people: { member_id: string; label: string }[]; due: string;
}) {
  const set = (key: number, change: Partial<PartDraft>) => setParts(parts.map((p) => (p.key === key ? { ...p, ...change } : p)));
  return (
    <div className="part-rows" role="group" aria-label="Parts">
      {parts.map((p, i) => (
        <fieldset key={p.key} className="part-row">
          <legend>Part {i + 1}</legend>
          <Field label="What this part is"><input type="text" value={p.title} onChange={(e) => set(p.key, { title: e.target.value })} minLength={3} maxLength={70} required /></Field>
          <Field label="Who does it">
            <select value={p.assignee} onChange={(e) => set(p.key, { assignee: e.target.value })} required>
              <option value="">Choose…</option>
              {people.filter((x) => x.member_id === p.assignee || !parts.some((o) => o.assignee === x.member_id))
                .map((x) => <option key={x.member_id} value={x.member_id}>{x.label}</option>)}
            </select>
          </Field>
          <Field label="Instructions for this part (optional)" hint="Left empty, they get the task’s description.">
            <textarea value={p.description} onChange={(e) => set(p.key, { description: e.target.value })} rows={2} minLength={8} maxLength={1200} />
          </Field>
          <div className="form-row">
            <Field label="Due (optional)"><input type="date" value={p.dueDate} max={due || undefined} onChange={(e) => set(p.key, { dueDate: e.target.value })} /></Field>
            <Field label="Hours (optional)"><input type="number" value={p.hours} onChange={(e) => set(p.key, { hours: e.target.value })} min={0.25} max={100} step={0.25} /></Field>
          </div>
          {parts.length > 2 && <button type="button" className="btn btn-text" onClick={() => setParts(parts.filter((x) => x.key !== p.key))}>Remove part {i + 1}</button>}
        </fieldset>
      ))}
      <button type="button" className="btn btn-secondary" disabled={parts.length >= Math.min(10, people.length)} onClick={() => setParts([...parts, blankPart()])}>Add a part</button>
    </div>
  );
}
