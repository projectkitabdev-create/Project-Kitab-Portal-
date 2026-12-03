import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { ROLE_LABELS, TIER_LABELS } from '../lib/labels';
import { DataTable, Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { RoleTemplates } from './RoleTemplates';

type Division = { division_id: string; name: string; grouping_type: string; status: string; sort_order: number };
type Department = { department_id: string; division_id: string; name: string; description: string; status: string; sort_order: number };
type Template = { template_id: string; scope_type: string; scope_id: string; title: string; description: string; version: number; status: string; updated_at: string };
type Item = { template_id: string; item_id: string; title: string; description: string; required: boolean; estimated_minutes: number; sort_order: number };
type Action = ReturnType<typeof useAction>;
type Data = { divisions: Division[]; departments: Department[]; templates: Template[]; items: Item[] };

const GROUPINGS = ['division', 'separate_division', 'administrative_grouping'];
const ROLE_SCOPES = ['department_manager', 'department_director', 'acting_manager', 'integrated_operations', 'campaigns_leadership', 'hr_admin', 'executive_council', 'managing_trustee'];

/** Same audience as the old Administration Centre: HR or administration readers. */
export function useCanSeeAdministration(): boolean {
  const { can } = useSession();
  return can('hr.members.read') || can('admin.members.read');
}

export function AdministrationPage() {
  const { can } = useSession();
  const canManage = can('hr.members.manage');
  const { data, error, loading, reload } = useLoad<Data>(async () => {
    const [divisions, departments, templates, items] = await Promise.all([
      rows<Division>(supabase.from('divisions').select('division_id, name, grouping_type, status, sort_order').order('sort_order').order('name')),
      rows<Department>(supabase.from('departments').select('department_id, division_id, name, description, status, sort_order').order('sort_order').order('name')),
      rows<Template>(supabase.from('onboarding_templates').select('template_id, scope_type, scope_id, title, description, version, status, updated_at').order('title')),
      rows<Item>(supabase.from('onboarding_template_items').select('template_id, item_id, title, description, required, estimated_minutes, sort_order').order('sort_order'))
    ]);
    return { divisions, departments, templates, items };
  }, []);
  const action = useAction(reload);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page"><SkeletonList label="Loading administration" /></div>;
  const d = data!;
  const divisionName = (id: string) => d.divisions.find((x) => x.division_id === id)?.name ?? id;

  return (
    <div className="page">
      <PageHeader eyebrow="The organisation" title="Administration"
        lead="Divisions, departments, onboarding templates and role templates. Records are archived, never deleted, and every change needs a reason." />
      <Notice notice={action.notice} />
      <section className="stats" aria-label="Summary">
        <Tile label="Divisions" n={d.divisions.filter((x) => x.status === 'active').length} archived={d.divisions.filter((x) => x.status !== 'active').length} />
        <Tile label="Departments" n={d.departments.filter((x) => x.status === 'active').length} archived={d.departments.filter((x) => x.status !== 'active').length} />
        <div className="stat">
          <span className="stat-label">Onboarding templates</span>
          <span className="stat-n">{d.templates.filter((x) => x.status === 'published').length}</span>
          <span className="stat-hint">{d.templates.some((x) => x.status === 'draft') ? `published · ${d.templates.filter((x) => x.status === 'draft').length} draft` : 'published'}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Induction steps</span>
          <span className="stat-n">{d.items.length}</span>
          <span className="stat-hint">{d.items.filter((i) => i.required).length} required</span>
        </div>
      </section>

      <section className="card" aria-labelledby="divisions-heading">
        <h2 id="divisions-heading">Divisions ({d.divisions.length})</h2>
        {canManage && <DivisionForm divisions={d.divisions} action={action} />}
        <DataTable caption="Divisions" headers={['Name', 'ID', 'Grouping', 'Status', 'Departments']} empty="No divisions yet. Create the first one above."
          rows={d.divisions.map((x) => [x.name, <code>{x.division_id}</code>, humanize(x.grouping_type), <Status value={x.status} />,
            d.departments.filter((dep) => dep.division_id === x.division_id && dep.status === 'active').length])} />
      </section>

      <section className="card" aria-labelledby="departments-heading">
        <h2 id="departments-heading">Departments ({d.departments.length})</h2>
        {canManage && (d.divisions.some((x) => x.status === 'active')
          ? <DepartmentForm divisions={d.divisions} departments={d.departments} action={action} />
          : <p className="muted">Create an active division first.</p>)}
        <DataTable caption="Departments" headers={['Name', 'ID', 'Division', 'Status', 'Description']} empty="No departments yet."
          rows={d.departments.map((x) => [x.name, <code>{x.department_id}</code>, divisionName(x.division_id), <Status value={x.status} />, x.description || '—'])} />
      </section>

      <section className="card" aria-labelledby="templates-heading">
        <h2 id="templates-heading">Onboarding templates ({d.templates.length})</h2>
        <p className="muted">Publishing a new version reopens the induction of every active member it applies to. Completed steps with the same ID stay completed.</p>
        {canManage && <TemplateForm data={d} action={action} />}
        {d.templates.length === 0 ? <EmptyState title="No templates yet">Publish the organisation-wide induction first; every member sees it.</EmptyState> : (
          <ul className="item-list">
            {d.templates.map((t) => {
              const steps = d.items.filter((i) => i.template_id === t.template_id);
              return (
                <li key={t.template_id} className="item">
                  <div className="item-head"><h3>{t.title}</h3><Status value={t.status} /><span className="muted">version {t.version}</span></div>
                  <p className="muted">{scopeLabel(t.scope_type, t.scope_id, d.departments)} · <code>{t.template_id}</code></p>
                  {t.description && <p>{t.description}</p>}
                  <details><summary>{steps.length} {steps.length === 1 ? 'step' : 'steps'}</summary>
                    <ol className="plain-list">{steps.map((s) => (
                      <li key={s.item_id}><strong>{s.title}</strong> · about {s.estimated_minutes} min{s.required ? '' : ' · optional'}<br /><span className="muted">{s.description}</span></li>
                    ))}</ol>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <RoleTemplates />
    </div>
  );
}

function Tile({ label, n, archived }: { label: string; n: number; archived: number }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-n">{n}</span>
      <span className="stat-hint">{archived ? `active · ${archived} archived` : 'active'}</span>
    </div>
  );
}

function scopeLabel(type: string, id: string, departments: Department[]): string {
  if (type === 'organisation') return 'Everyone';
  if (type === 'department') return `Department · ${departments.find((d) => d.department_id === id)?.name ?? id}`;
  if (type === 'tier') return `Tier · ${TIER_LABELS[id] ?? id}`;
  return `Role · ${ROLE_LABELS[id] ?? id}`;
}

/** Lower-case ID from a name, matching the database rule (letters, numbers, single underscores). */
function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
}

function DivisionForm({ divisions, action }: { divisions: Division[]; action: Action }) {
  const [editing, setEditing] = useState('');
  const current = divisions.find((x) => x.division_id === editing);
  const [form, setForm] = useState({ id: '', name: '', grouping: 'division', status: 'active', sort: 0, reason: '' });
  const pick = (id: string) => {
    setEditing(id);
    const x = divisions.find((y) => y.division_id === id);
    setForm(x ? { id: x.division_id, name: x.name, grouping: x.grouping_type, status: x.status, sort: x.sort_order, reason: '' }
      : { id: '', name: '', grouping: 'division', status: 'active', sort: 0, reason: '' });
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('admin_save_division', { p_mode: current ? 'update' : 'create', p_division_id: current ? current.division_id : form.id || slugify(form.name),
      p_name: form.name, p_grouping_type: form.grouping, p_status: form.status, p_sort_order: form.sort, p_reason: form.reason }),
      current ? 'Division updated.' : 'Division created.');
    if (ok) pick('');
  }
  return (
    <details>
      <summary>Add or edit a division</summary>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Field label="Division">
          <select value={editing} onChange={(e) => pick(e.target.value)}>
            <option value="">New division</option>
            {divisions.map((x) => <option key={x.division_id} value={x.division_id}>{x.name}</option>)}
          </select>
        </Field>
        <div className="form-row">
          <Field label="Name"><input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} minLength={3} maxLength={120} required /></Field>
          {!current && <Field label="ID" hint="Lower case, numbers and underscores. Can't be changed later.">
            <input type="text" value={form.id || slugify(form.name)} onChange={(e) => setForm({ ...form, id: e.target.value })} maxLength={60} pattern="[a-z0-9]+(_[a-z0-9]+)*" required /></Field>}
        </div>
        <div className="form-row">
          <Field label="Grouping"><select value={form.grouping} onChange={(e) => setForm({ ...form, grouping: e.target.value })}>{GROUPINGS.map((g) => <option key={g} value={g}>{humanize(g)}</option>)}</select></Field>
          <Field label="Status"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">Active</option><option value="inactive">Archived (inactive)</option></select></Field>
          <Field label="Sort order"><input type="number" min={0} max={999} value={form.sort} onChange={(e) => setForm({ ...form, sort: Number(e.target.value) })} /></Field>
        </div>
        <Field label="Reason" hint="10+ characters. Recorded in the audit trail."><input type="text" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} minLength={10} maxLength={1000} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{current ? 'Save division' : 'Create division'}</button>
      </form>
    </details>
  );
}

function DepartmentForm({ divisions, departments, action }: { divisions: Division[]; departments: Department[]; action: Action }) {
  const activeDivisions = divisions.filter((x) => x.status === 'active');
  const blank = { id: '', name: '', division: activeDivisions[0]?.division_id ?? '', description: '', status: 'active', sort: 0, reason: '' };
  const [editing, setEditing] = useState('');
  const [form, setForm] = useState(blank);
  const current = departments.find((x) => x.department_id === editing);
  const pick = (id: string) => {
    setEditing(id);
    const x = departments.find((y) => y.department_id === id);
    setForm(x ? { id: x.department_id, name: x.name, division: x.division_id, description: x.description, status: x.status, sort: x.sort_order, reason: '' } : blank);
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('admin_save_department', { p_mode: current ? 'update' : 'create',
      p_department_id: current ? current.department_id : form.id || slugify(form.name), p_name: form.name, p_division_id: form.division,
      p_description: form.description, p_status: form.status, p_sort_order: form.sort, p_reason: form.reason }),
      current ? 'Department updated.' : 'Department created.');
    if (ok) pick('');
  }
  return (
    <details>
      <summary>Add or edit a department</summary>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Field label="Department">
          <select value={editing} onChange={(e) => pick(e.target.value)}>
            <option value="">New department</option>
            {departments.map((x) => <option key={x.department_id} value={x.department_id}>{x.name}</option>)}
          </select>
        </Field>
        <div className="form-row">
          <Field label="Name"><input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} minLength={3} maxLength={120} required /></Field>
          {!current && <Field label="ID" hint="Lower case, numbers and underscores. Can't be changed later.">
            <input type="text" value={form.id || slugify(form.name)} onChange={(e) => setForm({ ...form, id: e.target.value })} maxLength={60} pattern="[a-z0-9]+(_[a-z0-9]+)*" required /></Field>}
        </div>
        <div className="form-row">
          <Field label="Division" hint="Moving is blocked while the department has members, open work or active campaigns.">
            <select value={form.division} onChange={(e) => setForm({ ...form, division: e.target.value })}>
              {activeDivisions.map((x) => <option key={x.division_id} value={x.division_id}>{x.name}</option>)}
            </select>
          </Field>
          <Field label="Status" hint="Archiving is blocked while it is still in use.">
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">Active</option><option value="inactive">Archived (inactive)</option></select>
          </Field>
          <Field label="Sort order"><input type="number" min={0} max={999} value={form.sort} onChange={(e) => setForm({ ...form, sort: Number(e.target.value) })} /></Field>
        </div>
        <Field label="Description (optional)"><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} maxLength={500} /></Field>
        <Field label="Reason" hint="10+ characters. Recorded in the audit trail."><input type="text" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} minLength={10} maxLength={1000} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{current ? 'Save department' : 'Create department'}</button>
      </form>
    </details>
  );
}

type Step = { id: string; title: string; description: string; estimatedMinutes: number; required: boolean };
const newStep = (): Step => ({ id: '', title: '', description: '', estimatedMinutes: 10, required: true });

function TemplateForm({ data, action }: { data: Data; action: Action }) {
  const [scopeType, setScopeType] = useState('organisation');
  const [scopeId, setScopeId] = useState('project_kitab');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState<Step[]>([newStep()]);
  const [approved, setApproved] = useState(false);
  const [reason, setReason] = useState('');
  const activeDepts = data.departments.filter((d) => d.status === 'active');

  // Picking a scope loads its current template (if any) so publishing edits the next version.
  function load(type: string, id: string) {
    setScopeType(type); setScopeId(id);
    const existing = data.templates.find((t) => t.scope_type === type && t.scope_id === id);
    setTitle(existing?.title ?? ''); setDescription(existing?.description ?? '');
    const its = existing ? data.items.filter((i) => i.template_id === existing.template_id) : [];
    setSteps(its.length ? its.map((i) => ({ id: i.item_id, title: i.title, description: i.description, estimatedMinutes: i.estimated_minutes, required: i.required })) : [newStep()]);
    setApproved(false);
  }
  const scopeIds: [string, string][] = scopeType === 'organisation' ? [['project_kitab', 'Everyone (Project Kitab)']]
    : scopeType === 'department' ? activeDepts.map((d) => [d.department_id, d.name])
    : scopeType === 'tier' ? Object.entries(TIER_LABELS)
    : ROLE_SCOPES.map((r) => [r, ROLE_LABELS[r] ?? r]);
  const update = (i: number, patch: Partial<Step>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const items = steps.map((s) => ({ ...s, id: s.id || slugify(s.title) }));
    const ok = await action.run(async () => {
      const r = await rpc<{ version: number; reopenedRuns: number }>('admin_publish_onboarding_template', { p_scope_type: scopeType, p_scope_id: scopeId,
        p_title: title, p_description: description, p_items: items, p_content_approved: approved, p_reason: reason });
      return r;
    }, 'Template published. Affected members\' inductions were reopened.');
    if (ok) { setApproved(false); setReason(''); }
  }

  return (
    <details>
      <summary>Publish an onboarding template</summary>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="form-row">
          <Field label="Applies to">
            <select value={scopeType} onChange={(e) => {
              const t = e.target.value;
              const first = t === 'organisation' ? 'project_kitab' : t === 'department' ? activeDepts[0]?.department_id ?? '' : t === 'tier' ? 'tier_1' : ROLE_SCOPES[0];
              load(t, first);
            }}>
              <option value="organisation">Everyone</option><option value="department">A department</option>
              <option value="tier">A member tier</option><option value="role">An appointed role</option>
            </select>
          </Field>
          <Field label="Which">
            <select value={scopeId} onChange={(e) => load(scopeType, e.target.value)}>
              {scopeIds.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={140} required /></Field>
        <Field label="Description" hint="10+ characters."><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} minLength={10} maxLength={1000} required /></Field>
        <fieldset className="checkbox-group">
          <legend className="field-label">Steps ({steps.length} of 40)</legend>
          {steps.map((s, i) => (
            <div key={i} className="step-editor">
              <div className="form-row">
                <Field label={`Step ${i + 1} title`}><input type="text" value={s.title} onChange={(e) => update(i, { title: e.target.value })} minLength={3} maxLength={160} required /></Field>
                <Field label="Minutes"><input type="number" min={1} max={240} value={s.estimatedMinutes} onChange={(e) => update(i, { estimatedMinutes: Number(e.target.value) })} required /></Field>
              </div>
              <Field label="What the member does" hint="8+ characters."><textarea value={s.description} onChange={(e) => update(i, { description: e.target.value })} rows={2} minLength={8} maxLength={800} required /></Field>
              <div className="actions">
                <label className="check-row"><input type="checkbox" checked={s.required} onChange={(e) => update(i, { required: e.target.checked })} /><span>Required</span></label>
                {steps.length > 1 && <button type="button" className="btn btn-text" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Remove step {i + 1}</button>}
              </div>
            </div>
          ))}
          {steps.length < 40 && <button type="button" className="btn btn-secondary" onClick={() => setSteps([...steps, newStep()])}>Add a step</button>}
        </fieldset>
        <label className="check-row"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} /><span>HR has reviewed and approved this content</span></label>
        <Field label="Reason" hint="10+ characters. Recorded in the audit trail."><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} maxLength={1000} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy || !approved || !scopeId}>Publish template</button>
      </form>
    </details>
  );
}
