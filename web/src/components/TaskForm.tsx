import { useState } from 'react';
import { humanize, rpc, useAction } from '../lib/data';
import type { WorkflowTemplate } from '../lib/workflows';
import { Field } from './Ui';

export type RosterRow = { member_id: string; display_name: string; member_type: string; tier: string | null; can_receive_work: boolean };

/**
 * Assign a task in the department's workflow: the usual title, description, due date and
 * priority, plus the fields that workflow asks for (topic and age group, format, platform...).
 */
/** quiet: draw Assign as a secondary button when the page's one gold action is elsewhere. onDone: called after a task is assigned. */
export function AssignTaskForm({ dept, roster, template, action, quiet = false, onDone }: {
  dept: string; roster: RosterRow[]; template: WorkflowTemplate | undefined; action: ReturnType<typeof useAction>; quiet?: boolean; onDone?: () => void;
}) {
  const [assignees, setAssignees] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState('normal');
  const [details, setDetails] = useState<Record<string, string>>({});
  const fields = template?.fields ?? [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const filled = Object.fromEntries(fields.map((f) => [f.name, details[f.name] ?? '']).filter(([, v]) => v !== ''));
    const common = { p_department_id: dept, p_title: title, p_description: description, p_due_date: due || null, p_priority: priority, p_details: filled };
    // One person: a normal task. Several: a shared task, where each keeps their own progress.
    const ok = assignees.length > 1
      ? await action.run(() => rpc('assign_shared_task', { ...common, p_assignees: assignees }), `Task shared with ${assignees.length} people.`)
      : await action.run(() => rpc('assign_department_task', { ...common, p_assignee: assignees[0] }), 'Task assigned.');
    if (ok) { setAssignees([]); setTitle(''); setDescription(''); setDue(''); setDetails({}); onDone?.(); }
  }

  return (
    <section className="card" aria-labelledby={`assign-${dept}`}>
      <h2 id={`assign-${dept}`}>Assign a task</h2>
      {template && <p className="muted">New tasks follow the <strong>{template.name}</strong> workflow.</p>}
      {roster.length === 0 ? <p className="muted">No one in this department can receive work yet.</p> : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <fieldset className="checkbox-group">
            <legend className="field-label">Members (pick 2 or more to share it; each keeps their own progress)</legend>
            {roster.map((r) => (
              <label key={r.member_id} className="check-row">
                <input type="checkbox" checked={assignees.includes(r.member_id)}
                  disabled={!assignees.includes(r.member_id) && assignees.length >= 10}
                  onChange={(e) => setAssignees((s) => (e.target.checked ? [...s, r.member_id] : s.filter((x) => x !== r.member_id)))} />
                <span>{r.display_name}</span>
              </label>
            ))}
          </fieldset>
          <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={160} required /></Field>
          <Field label="Description"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} minLength={8} maxLength={1200} required /></Field>
          {fields.length > 0 && (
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
            <Field label="Due date (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
            <Field label="Priority">
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                {['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{humanize(p)}</option>)}
              </select>
            </Field>
          </div>
          <button type="submit" className={`btn ${quiet ? 'btn-secondary' : 'btn-primary'}`} disabled={action.busy || assignees.length === 0}>
            {assignees.length > 1 ? `Assign to ${assignees.length} people` : 'Assign'}
          </button>
        </form>
      )}
    </section>
  );
}
