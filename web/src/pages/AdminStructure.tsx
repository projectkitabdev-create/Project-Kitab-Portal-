import { useState } from 'react';
import { humanize, rpc, useAction } from '../lib/data';
import { Field, Notice, Status } from '../components/Ui';
import { EmptyState } from '../components/States';

export type Division = { division_id: string; name: string; grouping_type: string; status: string; sort_order: number };
export type Department = { department_id: string; division_id: string; name: string; description: string; status: string; sort_order: number };

const GROUPINGS: [string, string][] = [
  ['division', 'Division (holds several departments)'],
  ['separate_division', 'Independent department'],
  ['administrative_grouping', 'Organisation-wide group']
];
const groupingLabel = (g: string) => GROUPINGS.find(([v]) => v === g)?.[1].replace(/ \(.*\)$/, '') ?? humanize(g);

/** Lower-case ID from a name, matching the database rule (letters, numbers, single underscores). */
export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
}

type Open =
  | { kind: 'division'; id: string | null }
  | { kind: 'department'; id: string | null; divisionId: string }
  | { kind: 'delete-division' | 'delete-department'; id: string };

/**
 * The organisation's structure as one editable outline: each division with its
 * departments beneath it. Edit, add and delete happen in place, one form at a time.
 * Deleting is only for records nothing has used; anything with history is archived.
 */
export function StructureEditor({ divisions, departments, canManage, reload }: {
  divisions: Division[]; departments: Department[]; canManage: boolean; reload: () => Promise<void> | void;
}) {
  const action = useAction(reload);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const isOpen = (kind: Open['kind'], id: string) => open !== null && open.kind === kind && open.id === id;
  const activeDivisions = divisions.filter((x) => x.status === 'active');
  const sorted = [...divisions].sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active') || a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  return (
    <section className="card" aria-labelledby="structure-heading">
      <div className="item-head">
        <h2 id="structure-heading">Divisions and departments</h2>
        {canManage && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen({ kind: 'division', id: null })}>Add a division</button>}
      </div>
      <p className="muted">
        {activeDivisions.length} active {activeDivisions.length === 1 ? 'division' : 'divisions'} · {departments.filter((d) => d.status === 'active').length} active departments.
        Every change needs a reason and is recorded in the audit trail.
      </p>
      <Notice notice={action.notice} />
      {open?.kind === 'division' && open.id === null && (
        <DivisionForm divisions={divisions} current={null} action={action} onDone={close} />
      )}
      {divisions.length === 0 ? <EmptyState title="No divisions yet">Add the first division, then its departments.</EmptyState> : (
        <ul className="item-list structure">
          {sorted.map((dv) => {
            const deps = departments.filter((d) => d.division_id === dv.division_id)
              .sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active') || a.sort_order - b.sort_order || a.name.localeCompare(b.name));
            return (
              <li key={dv.division_id} className="item structure-division">
                <div className="item-head">
                  <h3>{dv.name}</h3>
                  <span className="muted">{groupingLabel(dv.grouping_type)}</span>
                  {dv.status !== 'active' && <Status value={dv.status} />}
                  {canManage && (
                    <span className="actions">
                      <button type="button" className="btn btn-text btn-sm" aria-label={`Edit ${dv.name}`} onClick={() => setOpen({ kind: 'division', id: dv.division_id })}>Edit</button>
                      {deps.length === 0 && <button type="button" className="btn btn-text btn-sm" aria-label={`Delete ${dv.name}`} onClick={() => setOpen({ kind: 'delete-division', id: dv.division_id })}>Delete</button>}
                    </span>
                  )}
                </div>
                {isOpen('division', dv.division_id) && <DivisionForm divisions={divisions} current={dv} action={action} onDone={close} />}
                {isOpen('delete-division', dv.division_id) && (
                  <DeleteForm label={dv.name} fn="admin_delete_division" args={{ p_division_id: dv.division_id }} action={action} onDone={close} />
                )}
                {deps.length > 0 && (
                  <ul className="structure-departments">
                    {deps.map((dp) => (
                      <li key={dp.department_id}>
                        <div className="item-head">
                          <h4>{dp.name}</h4>
                          {dp.status !== 'active' && <Status value={dp.status} />}
                          {canManage && (
                            <span className="actions">
                              <button type="button" className="btn btn-text btn-sm" aria-label={`Edit ${dp.name}`} onClick={() => setOpen({ kind: 'department', id: dp.department_id, divisionId: dv.division_id })}>Edit</button>
                              <button type="button" className="btn btn-text btn-sm" aria-label={`Delete ${dp.name}`} onClick={() => setOpen({ kind: 'delete-department', id: dp.department_id })}>Delete</button>
                            </span>
                          )}
                        </div>
                        {dp.description && <p className="muted">{dp.description}</p>}
                        {isOpen('department', dp.department_id) && (
                          <DepartmentForm divisions={activeDivisions} current={dp} divisionId={dv.division_id} action={action} onDone={close} />
                        )}
                        {isOpen('delete-department', dp.department_id) && (
                          <DeleteForm label={dp.name} fn="admin_delete_department" args={{ p_department_id: dp.department_id }} action={action} onDone={close}
                            hint="Only a department nobody has ever used can be deleted. One with members, work or history can be archived from Edit instead." />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {canManage && dv.status === 'active' && (open?.kind === 'department' && open.id === null && open.divisionId === dv.division_id
                  ? <DepartmentForm divisions={activeDivisions} current={null} divisionId={dv.division_id} action={action} onDone={close} />
                  : <div><button type="button" className="btn btn-text btn-sm" onClick={() => setOpen({ kind: 'department', id: null, divisionId: dv.division_id })}>Add a department to {dv.name}</button></div>)}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type Action = ReturnType<typeof useAction>;

function Reason({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Reason" hint="10+ characters. Recorded in the audit trail.">
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} minLength={10} maxLength={1000} required />
    </Field>
  );
}

function FormButtons({ busy, label, onCancel }: { busy: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="actions">
      <button type="submit" className="btn btn-primary" disabled={busy}>{label}</button>
      <button type="button" className="btn btn-text" onClick={onCancel}>Cancel</button>
    </div>
  );
}

function DivisionForm({ divisions, current, action, onDone }: { divisions: Division[]; current: Division | null; action: Action; onDone: () => void }) {
  const nextSort = Math.min(999, Math.max(0, ...divisions.map((d) => d.sort_order)) + 10);
  const [form, setForm] = useState(current
    ? { name: current.name, grouping: current.grouping_type, status: current.status, sort: current.sort_order, reason: '' }
    : { name: '', grouping: 'division', status: 'active', sort: nextSort, reason: '' });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('admin_save_division', { p_mode: current ? 'update' : 'create', p_division_id: current ? current.division_id : slugify(form.name),
      p_name: form.name, p_grouping_type: form.grouping, p_status: form.status, p_sort_order: form.sort, p_reason: form.reason }),
      current ? 'Division saved.' : 'Division added.');
    if (ok) onDone();
  }
  return (
    <form className="form structure-form" onSubmit={(e) => void submit(e)} aria-label={current ? `Edit ${current.name}` : 'New division'}>
      <div className="form-row">
        <Field label="Name"><input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} minLength={3} maxLength={120} required autoFocus /></Field>
        <Field label="Kind">
          <select value={form.grouping} onChange={(e) => setForm({ ...form, grouping: e.target.value })}>{GROUPINGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
      </div>
      <div className="form-row">
        {current && (
          <Field label="Status" hint="A division can be archived once its departments are.">
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">Active</option><option value="inactive">Archived</option></select>
          </Field>
        )}
        <Field label="Order" hint="Lower comes first."><input type="number" min={0} max={999} value={form.sort} onChange={(e) => setForm({ ...form, sort: Number(e.target.value) })} /></Field>
      </div>
      <Reason value={form.reason} onChange={(reason) => setForm({ ...form, reason })} />
      <FormButtons busy={action.busy} label={current ? 'Save division' : 'Add division'} onCancel={onDone} />
    </form>
  );
}

function DepartmentForm({ divisions, current, divisionId, action, onDone }: {
  divisions: Division[]; current: Department | null; divisionId: string; action: Action; onDone: () => void;
}) {
  const [form, setForm] = useState(current
    ? { name: current.name, division: current.division_id, description: current.description, status: current.status, sort: current.sort_order, reason: '' }
    : { name: '', division: divisionId, description: '', status: 'active', sort: 0, reason: '' });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('admin_save_department', { p_mode: current ? 'update' : 'create',
      p_department_id: current ? current.department_id : slugify(form.name), p_name: form.name, p_division_id: form.division,
      p_description: form.description, p_status: form.status, p_sort_order: form.sort, p_reason: form.reason }),
      current ? 'Department saved.' : 'Department added.');
    if (ok) onDone();
  }
  return (
    <form className="form structure-form" onSubmit={(e) => void submit(e)} aria-label={current ? `Edit ${current.name}` : 'New department'}>
      <div className="form-row">
        <Field label="Name"><input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} minLength={3} maxLength={120} required autoFocus /></Field>
        <Field label="Division" hint={current ? 'Its members and work move with it.' : undefined}>
          <select value={form.division} onChange={(e) => setForm({ ...form, division: e.target.value })}>
            {divisions.map((x) => <option key={x.division_id} value={x.division_id}>{x.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Description (optional)"><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} maxLength={500} /></Field>
      <div className="form-row">
        {current && (
          <Field label="Status" hint="Archiving waits until nobody is in it and its work is closed.">
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">Active</option><option value="inactive">Archived</option></select>
          </Field>
        )}
        <Field label="Order" hint="Lower comes first."><input type="number" min={0} max={999} value={form.sort} onChange={(e) => setForm({ ...form, sort: Number(e.target.value) })} /></Field>
      </div>
      <Reason value={form.reason} onChange={(reason) => setForm({ ...form, reason })} />
      <FormButtons busy={action.busy} label={current ? 'Save department' : 'Add department'} onCancel={onDone} />
    </form>
  );
}

function DeleteForm({ label, fn, args, hint, action, onDone }: {
  label: string; fn: 'admin_delete_division' | 'admin_delete_department'; args: Record<string, string>; hint?: string; action: Action; onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc(fn, { ...args, p_reason: reason }), `${label} deleted.`);
    if (ok) onDone();
  }
  return (
    <form className="form structure-form" onSubmit={(e) => void submit(e)} aria-label={`Delete ${label}`}>
      <p><strong>Delete {label}?</strong> This can't be undone.{hint ? ` ${hint}` : ''}</p>
      <Reason value={reason} onChange={setReason} />
      <div className="actions">
        <button type="submit" className="btn btn-danger" disabled={action.busy}>Delete {label}</button>
        <button type="button" className="btn btn-text" onClick={onDone}>Keep it</button>
      </div>
    </form>
  );
}
