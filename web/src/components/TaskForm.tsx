import { useState } from 'react';
import { humanize, rpc, useAction, formatDate, useLoad } from '../lib/data';
import type { WorkflowTemplate } from '../lib/workflows';
import { Field } from './Ui';
import { PartRows, blankPart, type PartDraft } from './TaskParts';

export type RosterRow = { member_id: string; display_name: string; member_type: string; tier: string | null; can_receive_work: boolean;
  /** The person's role in this department (migration 9500); Oversight links never reach the roster. */
  department_role?: string };

/**
 * Assign a task in the department's workflow: the usual title, description, due date and
 * priority, plus the fields that workflow asks for (topic and age group, format, platform...).
 * Task type: one task, or a to-do list whose items each become their own task (migration 8500).
 * Frequency: either can repeat daily, weekly, fortnightly or monthly, with an optional end date.
 */
export const FREQUENCIES = [
  { value: '', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'fortnightly', label: 'Every two weeks' },
  { value: 'monthly', label: 'Every month' },
] as const;

/** Today's date in India, as the database counts it (YYYY-MM-DD). */
function indiaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}
/** quiet: draw Assign as a secondary button when the page's one gold action is elsewhere. onDone: called after a task is assigned. */
export function AssignTaskForm({ dept, roster, template, action, quiet = false, onDone, start }: {
  dept: string; roster: RosterRow[]; template: WorkflowTemplate | undefined; action: ReturnType<typeof useAction>; quiet?: boolean; onDone?: () => void;
  /** Filled in to begin with: a message made into a task. */
  start?: { title: string; description: string };
}) {
  const away = useLoad(() => rpc<{ member_id: string; starts_on: string; ends_on: string }[]>('department_leave', { p_department_id: dept }), [dept], { cacheKey: false });
  const [assignees, setAssignees] = useState<string[]>([]);
  const [title, setTitle] = useState(start?.title ?? '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState('normal');
  const [hours, setHours] = useState('');
  const [details, setDetails] = useState<Record<string, string>>({});
  const [type, setType] = useState<'task' | 'todo' | 'parts'>('task');
  const [parts, setParts] = useState<PartDraft[]>(() => [blankPart(), blankPart()]);
  const [items, setItems] = useState('');
  const [frequency, setFrequency] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const itemList = items.split('\n').map((x) => x.trim()).filter(Boolean);
  const todo = type === 'todo';
  const split = type === 'parts';
  const awayText = (id: string) => (Array.isArray(away.data) ? away.data : []).filter((l) => l.member_id === id)
    .map((l) => ` · on leave ${formatDate(l.starts_on)} to ${formatDate(l.ends_on)}`).join('');
  const fields = template?.fields ?? [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const filled = Object.fromEntries(fields.map((f) => [f.name, details[f.name] ?? '']).filter(([, v]) => v !== ''));
    const common = { p_department_id: dept, p_title: title, p_description: description, p_due_date: due || null, p_priority: priority, p_details: filled };
    const people = assignees.length > 1 ? `${assignees.length} people` : 'one person';
    let ok: boolean;
    if (split) {
      ok = await action.run(() => rpc('assign_split_task', { ...common, p_parts: parts.map(({ assignee, title: t, description: d, dueDate, hours: h }) => ({
        assignee, title: t, ...(d.trim() && { description: d }), ...(dueDate && { dueDate }), ...(h && { hours: Number(h) }) })) }),
        `Task assigned in ${parts.length} parts.`);
    } else if (frequency) {
      // Repeating: the first copy is issued now, the rest on the schedule.
      const every = FREQUENCIES.find((f) => f.value === frequency)?.label.toLowerCase();
      ok = await action.run(() => rpc('create_task_series', {
        p_department_id: dept, p_assignees: assignees, p_task_type: type, p_title: title, p_description: todo ? (description || null) : description,
        p_items: todo ? itemList : null, p_frequency: frequency, p_first_due: due, p_ends_on: endsOn || null, p_priority: priority,
        p_details: todo ? {} : filled }), `${todo ? 'To-do list' : 'Task'} set to repeat ${every}, for ${people}.`);
    } else if (todo) {
      ok = await action.run(() => rpc('assign_todo_list', { p_department_id: dept, p_assignees: assignees, p_title: title, p_items: itemList,
        p_due_date: due || null, p_priority: priority, p_description: description || null }), `To-do list of ${itemList.length} tasks assigned to ${people}.`);
    } else {
      // One person: a normal task. Several: a shared task, where each keeps their own progress.
      ok = await action.run(async () => {
        const made = assignees.length > 1
          ? await rpc<{ assignmentIds?: string[] }>('assign_shared_task', { ...common, p_assignees: assignees })
          : await rpc<{ assignmentId?: string }>('assign_department_task', { ...common, p_assignee: assignees[0] });
        const ids = 'assignmentIds' in made ? made.assignmentIds ?? [] : [(made as { assignmentId?: string }).assignmentId];
        if (hours) for (const id of ids) if (id) await rpc('set_task_hours', { p_assignment_id: id, p_hours: Number(hours) });
      }, assignees.length > 1 ? `Task shared with ${assignees.length} people.` : 'Task assigned.');
    }
    if (ok) { setAssignees([]); setTitle(''); setDescription(''); setDue(''); setHours(''); setDetails({}); setItems(''); setFrequency(''); setEndsOn(''); setParts([blankPart(), blankPart()]); onDone?.(); }
  }

  return (
    <section className="card" aria-labelledby={`assign-${dept}`}>
      <h2 id={`assign-${dept}`}>Assign a task</h2>
      {template && <p className="muted">New tasks follow the <strong>{template.name}</strong> workflow.</p>}
      {roster.length === 0 ? <p className="muted">No one in this department can receive work yet.</p> : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <fieldset className="checkbox-group task-type">
            <legend className="field-label">Task type</legend>
            <label className="check-row"><input type="radio" name={`type-${dept}`} checked={type === 'task'} onChange={() => setType('task')} /><span>One task</span></label>
            <label className="check-row"><input type="radio" name={`type-${dept}`} checked={todo} onChange={() => setType('todo')} /><span>To-do list (each item is its own task)</span></label>
            <label className="check-row"><input type="radio" name={`type-${dept}`} checked={split} disabled={roster.length < 2} onChange={() => { setType('parts'); setFrequency(''); }} /><span>One task in parts (a different person on each; complete when every part is approved)</span></label>
          </fieldset>
          {!split && <fieldset className="checkbox-group">
            <legend className="field-label">{todo ? 'Members (each gets every item)' : 'Members (pick 2 or more to share it; each keeps their own progress)'}</legend>
            {roster.map((r) => (
              <label key={r.member_id} className="check-row">
                <input type="checkbox" checked={assignees.includes(r.member_id)}
                  disabled={!assignees.includes(r.member_id) && assignees.length >= 10}
                  onChange={(e) => setAssignees((s) => (e.target.checked ? [...s, r.member_id] : s.filter((x) => x !== r.member_id)))} />
                <span>{r.display_name}{(Array.isArray(away.data) ? away.data : []).filter((l) => l.member_id === r.member_id).map((l) => (
                  <small key={l.member_id} className="subtle"> · on leave {formatDate(l.starts_on)} to {formatDate(l.ends_on)}</small>
                ))}</span>
              </label>
            ))}
          </fieldset>}
          <Field label={todo ? 'List name' : 'Title'}><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={split ? 80 : 160} required /></Field>
          {todo && (
            <Field label="Items" hint={`One per line, 2 to 25. ${itemList.length} so far.`}>
              <textarea value={items} onChange={(e) => setItems(e.target.value)} rows={5} required />
            </Field>
          )}
          <Field label={todo ? 'Description (optional)' : 'Description'}>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} minLength={todo ? undefined : 8} maxLength={1200} required={!todo} />
          </Field>
          {!todo && fields.length > 0 && (
            <div className="form-row">
              {fields.map((f) => {
                const label = f.required ? f.label : `${f.label} (optional)`;
                const value = details[f.name] ?? '';
                const set = (v: string) => setDetails((d) => ({ ...d, [f.name]: v }));
                return (
                  <Field key={f.name} label={label} hint={f.hint}>
                    {f.type === 'select' ? (
                      <select value={value} onChange={(e) => set(e.target.value)} required={f.required}>
                        <option value="">Choose…</option>
                        {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : (
                      <input type={f.type === 'date' ? 'date' : 'text'} value={value} onChange={(e) => set(e.target.value)} maxLength={200} required={f.required} />
                    )}
                  </Field>
                );
              })}
            </div>
          )}
          <div className="form-row">
            {!split && <Field label="Repeats">
              <select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
                {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
            </Field>}
            <Field label={frequency ? 'First due date' : 'Due date (optional)'} hint={frequency ? 'Each next copy arrives the day after the last one was due.' : undefined}>
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} min={frequency ? indiaToday() : undefined} required={!!frequency} />
            </Field>
            {frequency && <Field label="Ends on (optional)"><input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} min={due || indiaToday()} /></Field>}
            <Field label="Priority">
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                {['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{humanize(p)}</option>)}
              </select>
            </Field>
          </div>
          {split && <PartRows parts={parts} setParts={setParts} due={due} people={roster.map((r) => ({ member_id: r.member_id, label: r.display_name + awayText(r.member_id) }))} />}
          {type === 'task' && !frequency && (
            <Field label="Volunteering hours (optional)" hint="Added when the reviewer signs the work off.">
              <input type="number" value={hours} onChange={(e) => setHours(e.target.value)} min={0.25} max={100} step={0.25} />
            </Field>
          )}
          <button type="submit" className={`btn ${quiet ? 'btn-secondary' : 'btn-primary'}`} disabled={action.busy || (!split && assignees.length === 0) || (todo && (itemList.length < 2 || itemList.length > 25))}>
            {(frequency ? 'Start repeating' : split ? `Assign ${parts.length} parts` : 'Assign') + (!split && assignees.length > 1 ? ` to ${assignees.length} people` : '')}
          </button>
        </form>
      )}
    </section>
  );
}
