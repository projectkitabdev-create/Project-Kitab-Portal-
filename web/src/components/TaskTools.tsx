import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice } from './Ui';

/* Task tools (docs/TASK-TOOLS.md): ask for more time, move a task, hand over before someone leaves. */

type Action = ReturnType<typeof useAction>;
type Extension = {
  requestId: string; assignmentId: string; departmentId: string; title: string; who: string;
  due: string | null; newDue: string; reason: string; status: 'pending' | 'approved' | 'declined'; mine: boolean;
};
type Person = { member_id: string; display_name: string; can_receive_work?: boolean };

const useExtensions = () => useLoad(() => rpc<Extension[]>('task_extensions'), [], { cacheKey: false });

/** On the task itself: ask for a later due date, or see where the last request stands. */
export function AskForTime({ assignmentId, due }: { assignmentId: string; due: string }) {
  const list = useExtensions();
  const action = useAction(() => list.reload());
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const mine = (Array.isArray(list.data) ? list.data : []).find((x) => x.mine && x.assignmentId === assignmentId);
  const dayAfter = new Date(new Date(`${due}T00:00:00Z`).getTime() + 864e5).toISOString().slice(0, 10);
  return (
    <div className="task-time">
      <Notice notice={action.notice} />
      {mine?.status === 'pending' ? <p className="subtle">You asked to move the due date to {formatDate(mine.newDue)}. Waiting for a decision.</p>
        : !open ? (
          <>
            {mine?.status === 'declined' && <p className="subtle">Your last request for more time was declined.</p>}
            <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Ask for more time</button>
          </>
        ) : (
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            const ok = await action.run(() => rpc('request_task_extension', { p_assignment_id: assignmentId, p_new_due: date, p_reason: reason }), 'Request sent.');
            if (ok) setOpen(false);
          }}>
            <Field label="New due date"><input type="date" value={date} min={dayAfter} onChange={(e) => setDate(e.target.value)} required /></Field>
            <Field label="Why"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={4} maxLength={500} required /></Field>
            <div className="actions">
              <button type="submit" className="btn btn-secondary" disabled={action.busy}>Send request</button>
              <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        )}
    </div>
  );
}

/** On the department board: requests waiting for a decision. Hidden when there are none. */
export function ExtensionRequests({ dept, onDecided }: { dept: string; onDecided: () => void }) {
  const list = useExtensions();
  const action = useAction(async () => { await list.reload(); onDecided(); });
  const pending = (Array.isArray(list.data) ? list.data : []).filter((x) => !x.mine && x.status === 'pending' && x.departmentId === dept);
  if (pending.length === 0) return <Notice notice={action.notice} />;
  const decide = (x: Extension, ok: boolean) => void action.run(
    () => rpc('decide_task_extension', { p_request_id: x.requestId, p_approve: ok }), ok ? 'Due date moved.' : 'Request declined.');
  return (
    <section className="card" aria-labelledby="extensions-heading">
      <h2 id="extensions-heading">Asking for more time ({pending.length})</h2>
      <Notice notice={action.notice} />
      <ul className="plain-list">
        {pending.map((x) => (
          <li key={x.requestId}>
            <p><strong>{x.who}</strong> · {x.title}</p>
            <p className="subtle">{formatDate(x.due)} to {formatDate(x.newDue)}: {x.reason}</p>
            <div className="actions">
              <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => decide(x, true)}>Approve</button>
              <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => decide(x, false)}>Decline</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Give a task to someone else. The first person's copy is cancelled with the reason. */
export function MoveTask({ assignmentId, title, people, action }: { assignmentId: string; title: string; people: Person[]; action: Action }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Move<span className="visually-hidden">: {title}</span></button>;
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('reassign_task', { p_assignment_id: assignmentId, p_member_id: to, p_reason: reason }), 'Task moved.');
    }}>
      <Field label="Move to">
        <select value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="">Choose…</option>
          {people.map((p) => <option key={p.member_id} value={p.member_id}>{p.display_name}</option>)}
        </select>
      </Field>
      <Field label="Reason (10+ characters)"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={1000} required /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-secondary" disabled={action.busy}>Move task</button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Keep it</button>
      </div>
    </form>
  );
}

type Held = { id: string; title: string; departmentId?: string; role?: string };
type HandoverData = { tasks: Held[]; drives: Held[]; places: Held[]; interns: Held[] };

/** What this member still holds, shown to HR before they change the member's status. */
export function Handover({ memberId, people }: { memberId: string; people: Person[] }) {
  const held = useLoad(() => rpc<HandoverData>('member_handover', { p_member_id: memberId }), [memberId], { cacheKey: false });
  const action = useAction(() => held.reload());
  const { byId } = useDepartments();
  const others = people.filter((p) => p.member_id !== memberId);
  const d = held.data;
  if (!d?.tasks) return held.error ? <p className="subtle">{held.error}</p> : null;
  const total = d.tasks.length + d.drives.length + d.places.length + d.interns.length;
  return (
    <div className="form">
      <h3>Still holds</h3>
      <Notice notice={action.notice} />
      {total === 0 ? <p className="subtle">Nothing open. Safe to hand back.</p> : (
        <ul className="plain-list">
          {d.tasks.map((t) => <HeldTask key={t.id} t={t} where={departmentName(byId, t.departmentId!)} memberId={memberId} action={action} />)}
          {d.drives.map((x) => <HeldDrive key={x.id} x={x} people={others} action={action} />)}
          {d.places.map((x) => <li key={x.id + x.role}>Place {x.role}: {x.title} · <Link to="/places">Change in Places</Link></li>)}
          {d.interns.map((x) => <li key={x.id}>Supervises {x.title} · <Link to="/internships">Change in Internships</Link></li>)}
        </ul>
      )}
    </div>
  );
}

function HeldTask({ t, where, memberId, action }: { t: Held; where: string; memberId: string; action: Action }) {
  const roster = useLoad(() => rpc<Person[]>('department_roster', { p_department_id: t.departmentId }), [t.departmentId], { cacheKey: false });
  const people = (Array.isArray(roster.data) ? roster.data : []).filter((p) => p.member_id !== memberId && p.can_receive_work !== false);
  return <li>Task: {t.title} <span className="subtle">({where})</span> <MoveTask assignmentId={t.id} title={t.title} people={people} action={action} /></li>;
}

function HeldDrive({ x, people, action }: { x: Held; people: Person[]; action: Action }) {
  const [to, setTo] = useState('');
  return (
    <li>
      Drive POC: {x.title}
      <Field label="New POC">
        <select value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose…</option>
          {people.map((p) => <option key={p.member_id} value={p.member_id}>{p.display_name}</option>)}
        </select>
      </Field>
      <button type="button" className="btn btn-secondary" disabled={!to || action.busy}
        onClick={() => void action.run(() => rpc('set_drive_poc', { p_drive_id: x.id, p_member_id: to }), 'POC changed.')}>Change POC</button>
    </li>
  );
}

/** Volunteering hours for one task; credited when the reviewer signs the work off. */
export function TaskHours({ assignmentId, title, hours, action }: { assignmentId: string; title: string; hours: number | null; action: ReturnType<typeof useAction> }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(hours ? String(Number(hours)) : '');
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Hours<span className="visually-hidden"> for {title}</span></button>;
  return (
    <form className="form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('set_task_hours', { p_assignment_id: assignmentId, p_hours: value ? Number(value) : null }),
        value ? 'Hours set. They are added when the work is signed off.' : 'Hours removed.').then((ok) => ok && setOpen(false));
    }}>
      <Field label="Volunteering hours" hint="Leave empty for none."><input type="number" value={value} onChange={(e) => setValue(e.target.value)} min={0.25} max={100} step={0.25} /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save hours</button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Close</button>
      </div>
    </form>
  );
}
