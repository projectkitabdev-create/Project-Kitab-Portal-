import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { rows, rpc, useAction, useLoad } from '../lib/data';
import { roleLabel, TIER_LABELS, tierLabel } from '../lib/labels';
import { Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { RoleTemplates } from './RoleTemplates';
import { SystemHealthCheck } from '../components/SystemHealth';
import { useCanSeeCouncil } from '../lib/access';
import { MessageRecords } from '../components/MessageRecords';
import '../styles/messages.css';
import { StructureEditor, slugify, type Department, type Division } from './AdminStructure';
type Template = { template_id: string; scope_type: string; scope_id: string; title: string; description: string; version: number; status: string; updated_at: string };
type Item = { template_id: string; item_id: string; title: string; description: string; required: boolean; estimated_minutes: number; sort_order: number };
type Action = ReturnType<typeof useAction>;
/** roleScopes: roles an onboarding template may be scoped to, from the onboarding_template_role group (migration 4100). */
type Data = { divisions: Division[]; departments: Department[]; templates: Template[]; items: Item[]; roleScopes: string[] };

export function AdministrationPage() {
  const { can } = useSession();
  const canManage = can('hr.members.manage');
  const council = useCanSeeCouncil();
  const { data, error, loading, reload } = useLoad<Data>(async () => {
    const [divisions, departments, templates, items, scopes] = await Promise.all([
      rows<Division>(supabase.from('divisions').select('division_id, name, grouping_type, status, sort_order').order('sort_order').order('name')),
      rows<Department>(supabase.from('departments').select('department_id, division_id, name, description, status, sort_order').order('sort_order').order('name')),
      rows<Template>(supabase.from('onboarding_templates').select('template_id, scope_type, scope_id, title, description, version, status, updated_at').order('title')),
      rows<Item>(supabase.from('onboarding_template_items').select('template_id, item_id, title, description, required, estimated_minutes, sort_order').order('sort_order')),
      rows<{ role_code: string }>(supabase.from('role_groups').select('role_code').eq('group_code', 'onboarding_template_role').order('role_code'))
    ]);
    return { divisions, departments, templates, items, roleScopes: scopes.map((s) => s.role_code) };
  }, []);
  const action = useAction(reload);

  if (error && !data) return <div className="page box two-up"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page box two-up"><SkeletonList label="Loading administration" /></div>;
  const d = data!;

  return (
    <div className="page box two-up">
      <PageHeader eyebrow="The organisation" title="Administration"
        lead="Divisions, departments, onboarding templates and role templates. Every change needs a reason and is recorded." />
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

      <OrgChart divisions={d.divisions} departments={d.departments} templates={d.templates} />

      <StructureEditor divisions={d.divisions} departments={d.departments} canManage={canManage} reload={reload} />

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
                  <p className="muted">{scopeLabel(t.scope_type, t.scope_id, d.departments)}</p>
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

      <MessageRecords />
      <RoleTemplates />
      {council && <SystemHealthCheck />}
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
  if (type === 'department') return `Department · ${departments.find((d) => d.department_id === id)?.name ?? 'an archived department'}`;
  if (type === 'tier') return `Tier · ${tierLabel(id)}`;
  return `Role · ${roleLabel(id)}`;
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
    : data.roleScopes.map((r) => [r, roleLabel(r)]);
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
              const first = t === 'organisation' ? 'project_kitab' : t === 'department' ? activeDepts[0]?.department_id ?? '' : t === 'tier' ? 'tier_1' : data.roleScopes[0] ?? '';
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

/** The organisation as a chart: each active division a lid, its departments as tiles inside, marked when they have their own induction template. */
function OrgChart({ divisions, departments, templates }: { divisions: Division[]; departments: Department[]; templates: Template[] }) {
  const live = divisions.filter((v) => v.status === 'active');
  if (live.length === 0) return null;
  const hasTemplate = (id: string) => templates.some((t) => t.scope_type === 'department' && t.scope_id === id && t.status === 'published');
  return (
    <section className="org-chart" aria-labelledby="org-heading">
      <h2 id="org-heading">How the organisation is arranged</h2>
      <div className="org-divs">
        {live.map((v) => {
          const ds = departments.filter((x) => x.division_id === v.division_id && x.status === 'active');
          return (
            <section key={v.division_id} className="org-div" aria-label={v.name}>
              <h3>{v.name}<span>{ds.length} {ds.length === 1 ? 'department' : 'departments'}</span></h3>
              {ds.length === 0 ? <p className="muted">No departments yet.</p> : (
                <ul>{ds.map((x) => <li key={x.department_id}><b>{x.name}</b>{hasTemplate(x.department_id) && <small>Own induction</small>}</li>)}</ul>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}
