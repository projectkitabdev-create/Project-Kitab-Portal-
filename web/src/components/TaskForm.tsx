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
  const [assignee, setAssignee] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState('normal');
  const [details, setDetails] = useState<Record<string, string>>({});
  const fields = template?.fields ?? [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const filled = Object.fromEntries(fields.map((f) => [f.name, details[f.name] ?? '']).filter(([, v]) => v !== ''));
    const ok = await action.run(() => rpc('assign_department_task', {
      p_department_id: dept, p_assignee: assignee || roster[0]?.member_id, p_title: title, p_description: description,
      p_due_date: due || null, p_priority: priority, p_details: filled
    }), 'Task assigned.');
    if (ok) { setTitle(''); setDescription(''); setDue(''); setDetails({}); onDone?.(); }
  }

  return (
    <section className="card" aria-labelledby={`assign-${dept}`}>
      <h2 id={`assign-${dept}`}>Assign a task</h2>
      {template && <p className="muted">New tasks follow the <strong>{template.name}</strong> workflow.</p>}
      {roster.length === 0 ? <p className="muted">No one in this department can receive work yet.</p> : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <Field label="Member">
            <select value={assignee || roster[0].member_id} onChange={(e) => setAssignee(e.target.value)}>
              {roster.map((r) => <option key={r.member_id} value={r.member_id}>{r.display_name}</option>)}
            </select>
          </Field>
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
          <button type="submit" className={`btn ${quiet ? 'btn-secondary' : 'btn-primary'}`} disabled={action.busy}>Assign</button>
        </form>
      )}
    </section>
  );
}
