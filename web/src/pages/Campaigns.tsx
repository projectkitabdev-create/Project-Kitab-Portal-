import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

type Campaign = { campaign_id: string; title: string; summary: string; status: string; stage: string; start_date: string | null; target_date: string; updated_at: string };
type Milestone = { milestone_id: string; campaign_id: string; department_id: string | null; title: string; description: string; status: string; due_date: string | null };
type Workstream = { workstream_id: string; campaign_id: string; department_id: string; title: string; description: string; status: string; due_date: string | null };
type Activity = { campaign_id: string; event_type: string; summary: string; actor_member_id: string; created_at: string };
type Data = {
  campaigns: Campaign[]; depts: { campaign_id: string; department_id: string }[]; milestones: Milestone[]; workstreams: Workstream[];
  activity: Activity[]; transitions: { from_status: string; to_status: string }[];
};
type Action = ReturnType<typeof useAction>;

const STAGES = ['ideation', 'planning', 'approval', 'execution', 'monitoring', 'evaluation', 'closed'];
const MILESTONE_STATUSES = ['pending', 'in_progress', 'blocked', 'completed'];
const WORKSTREAM_STATUSES = ['planned', 'in_progress', 'blocked', 'completed'];
const byDue = <T extends { due_date: string | null; title: string }>(a: T, b: T) =>
  (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') || a.title.localeCompare(b.title);

/** hasCampaignsRead_: appointed Campaigns Leadership or Executive Council with campaigns.read.all. */
export function useCanSeeCampaigns(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.member.memberType === 'appointed_role'
    && profile.roles.some((r) => r.roleCode === 'campaigns_leadership' || r.roleCode === 'executive_council')
    && can('campaigns.read.all');
}

export function CampaignsPage() {
  const { can } = useSession();
  const manage = can('campaigns.manage');
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad<Data>(async () => {
    const [campaigns, depts, milestones, workstreams, activity, transitions] = await Promise.all([
      rows<Campaign>(supabase.from('campaigns').select('campaign_id, title, summary, status, stage, start_date, target_date, updated_at').order('updated_at', { ascending: false }).range(0, 99)),
      rows<{ campaign_id: string; department_id: string }>(supabase.from('campaign_departments').select('campaign_id, department_id')),
      rows<Milestone>(supabase.from('campaign_milestones').select('milestone_id, campaign_id, department_id, title, description, status, due_date')),
      rows<Workstream>(supabase.from('campaign_workstreams').select('workstream_id, campaign_id, department_id, title, description, status, due_date')),
      rows<Activity>(supabase.from('campaign_activity').select('campaign_id, event_type, summary, actor_member_id, created_at').order('created_at', { ascending: false }).range(0, 39)),
      rows<{ from_status: string; to_status: string }>(supabase.from('campaign_status_transitions').select('from_status, to_status'))
    ]);
    return { campaigns, depts, milestones, workstreams, activity, transitions };
  }, []);
  const action = useAction(reload);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page"><SkeletonList label="Loading campaigns" /></div>;
  const d = data!;
  const today = new Date().toISOString().slice(0, 10);
  const count = (s: string) => d.campaigns.filter((c) => c.status === s).length;
  const titleOf = (id: string) => d.campaigns.find((c) => c.campaign_id === id)?.title ?? id;

  return (
    <div className="page">
      <PageHeader eyebrow="Campaigns Division" title="Campaign portfolio"
        lead="Plan campaigns, track milestones and departmental deliverables. Personal tasks stay in My Work." />
      <Notice notice={action.notice} />
      <section aria-label="Summary" className="grid grid-3">
        <div className="card stat"><div className="value">{count('active')}</div><div className="label">Active · {count('planning')} planning · {count('on_hold')} on hold</div></div>
        <div className="card stat"><div className="value">{d.milestones.filter((m) => m.status !== 'completed' && m.due_date && m.due_date < today).length}</div><div className="label">Overdue milestones of {d.milestones.length}</div></div>
        <div className="card stat"><div className="value">{d.workstreams.filter((w) => w.status !== 'completed').length}</div><div className="label">Open deliverables · {d.workstreams.filter((w) => w.status === 'blocked').length} blocked</div></div>
      </section>

      {manage && <CreateCampaign action={action} />}

      {d.campaigns.length === 0 ? <EmptyState title="No campaigns yet">Campaigns you create appear here with their milestones and deliverables.</EmptyState> : (
        <ul className="item-list">
          {d.campaigns.map((c) => (
            <CampaignCard key={c.campaign_id} c={c} data={d} manage={manage} action={action}
              deptIds={d.depts.filter((x) => x.campaign_id === c.campaign_id).map((x) => x.department_id)} deptName={(id) => departmentName(byId, id)} />
          ))}
        </ul>
      )}

      {d.activity.length > 0 && (
        <section className="card" aria-labelledby="activity-heading">
          <h2 id="activity-heading">Recent activity</h2>
          <ul className="plain-list">{d.activity.map((a, i) => <li key={i}><strong>{titleOf(a.campaign_id)}</strong>: {a.summary} <span className="muted">· {formatDateTime(a.created_at)}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function DeptPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { byId } = useDepartments();
  const active = Object.values(byId).filter((x) => x.status === 'active');
  return (
    <fieldset className="checkbox-group">
      <legend className="field-label">Participating departments (1–20)</legend>
      {active.map((x) => (
        <label key={x.department_id} className="check-row"><input type="checkbox" checked={value.includes(x.department_id)}
          onChange={(e) => onChange(e.target.checked ? [...value, x.department_id] : value.filter((y) => y !== x.department_id))} /><span>{x.name}</span></label>
      ))}
    </fieldset>
  );
}

function CreateCampaign({ action }: { action: Action }) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [start, setStart] = useState('');
  const [target, setTarget] = useState('');
  const [depts, setDepts] = useState<string[]>([]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('create_campaign', { p_title: title, p_summary: summary, p_start_date: start || null, p_target_date: target || null, p_department_ids: depts }),
      'Campaign created in the planning stage.');
    if (ok) { setTitle(''); setSummary(''); setStart(''); setTarget(''); setDepts([]); }
  }
  return (
    <section className="card"><details>
      <summary>Create a campaign</summary>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} required /></Field>
        <Field label="Summary (optional)"><textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} maxLength={1500} /></Field>
        <div className="form-row">
          <Field label="Start date (optional)"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Target date"><input type="date" value={target} onChange={(e) => setTarget(e.target.value)} required /></Field>
        </div>
        <DeptPicker value={depts} onChange={setDepts} />
        <button type="submit" className="btn btn-primary" disabled={action.busy || depts.length === 0}>Create campaign</button>
      </form>
    </details></section>
  );
}

function CampaignCard({ c, data, deptIds, deptName, manage, action }: {
  c: Campaign; data: Data; deptIds: string[]; deptName: (id: string) => string; manage: boolean; action: Action;
}) {
  const milestones = data.milestones.filter((m) => m.campaign_id === c.campaign_id).sort(byDue);
  const workstreams = data.workstreams.filter((w) => w.campaign_id === c.campaign_id).sort(byDue);
  const nextStatuses = data.transitions.filter((t) => t.from_status === c.status).map((t) => t.to_status);
  return (
    <li className="card item">
      <div className="item-head"><h2>{c.title}</h2><Status value={c.status} /><span className="status-pill">{humanize(c.stage)}</span></div>
      {c.summary && <p>{c.summary}</p>}
      <p className="muted">{c.start_date ? `${formatDate(c.start_date)} → ` : 'Target '}{formatDate(c.target_date)} · {deptIds.map(deptName).join(', ')}</p>
      {manage && <EditCampaign c={c} deptIds={deptIds} nextStatuses={nextStatuses} action={action} />}

      <h3>Milestones ({milestones.length})</h3>
      {milestones.length === 0 ? <p className="muted">No milestones yet.</p> : (
        <ul className="plain-list">{milestones.map((m) => (
          <li key={m.milestone_id}><strong>{m.title}</strong> <Status value={m.status} /> <span className="muted">· {m.department_id ? deptName(m.department_id) : 'Campaign-wide'} · due {formatDate(m.due_date)}</span>
            {manage && <StatusSelect label={`Status for ${m.title}`} value={m.status} options={MILESTONE_STATUSES}
              onChange={(s) => void action.run(() => rpc('update_campaign_milestone', { p_campaign_id: c.campaign_id, p_milestone_id: m.milestone_id, p_status: s }), 'Milestone updated.')} />}
          </li>))}</ul>
      )}
      {manage && <AddItem kind="milestone" campaignId={c.campaign_id} deptIds={deptIds} deptName={deptName} action={action} />}

      <h3>Department deliverables ({workstreams.length})</h3>
      {workstreams.length === 0 ? <p className="muted">No deliverables yet.</p> : (
        <ul className="plain-list">{workstreams.map((w) => (
          <li key={w.workstream_id}><strong>{w.title}</strong> <Status value={w.status} /> <span className="muted">· {deptName(w.department_id)} · due {formatDate(w.due_date)}</span>
            {manage && <StatusSelect label={`Status for ${w.title}`} value={w.status} options={WORKSTREAM_STATUSES}
              onChange={(s) => void action.run(() => rpc('update_campaign_workstream', { p_campaign_id: c.campaign_id, p_workstream_id: w.workstream_id, p_status: s }), 'Deliverable updated.')} />}
          </li>))}</ul>
      )}
      {manage && <AddItem kind="workstream" campaignId={c.campaign_id} deptIds={deptIds} deptName={deptName} action={action} />}
    </li>
  );
}

function StatusSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (s: string) => void }) {
  return (
    <select className="inline-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o} value={o}>{humanize(o)}</option>)}
    </select>
  );
}

function EditCampaign({ c, deptIds, nextStatuses, action }: { c: Campaign; deptIds: string[]; nextStatuses: string[]; action: Action }) {
  const [title, setTitle] = useState(c.title);
  const [summary, setSummary] = useState(c.summary);
  const [status, setStatus] = useState(c.status);
  const [stage, setStage] = useState(c.stage);
  const [start, setStart] = useState(c.start_date ?? '');
  const [target, setTarget] = useState(c.target_date);
  const [depts, setDepts] = useState(deptIds);
  return (
    <details><summary>Edit campaign<span className="visually-hidden">: {c.title}</span></summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('update_campaign', { p_campaign_id: c.campaign_id, p_changes: {
        title, summary, status, stage, startDate: start || null, targetDate: target, participatingDepartmentIds: depts } }), 'Campaign updated.'); }}>
        <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} required /></Field>
        <Field label="Summary"><textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={2} maxLength={1500} /></Field>
        <div className="form-row">
          <Field label="Status" hint="Only the agreed next steps are offered (decision D7).">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {[c.status, ...nextStatuses].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </select>
          </Field>
          <Field label="Stage"><select value={stage} onChange={(e) => setStage(e.target.value)}>{STAGES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select></Field>
        </div>
        <div className="form-row">
          <Field label="Start date"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Target date"><input type="date" value={target} onChange={(e) => setTarget(e.target.value)} required /></Field>
        </div>
        <DeptPicker value={depts} onChange={setDepts} />
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Save changes</button>
      </form>
    </details>
  );
}

function AddItem({ kind, campaignId, deptIds, deptName, action }: { kind: 'milestone' | 'workstream'; campaignId: string; deptIds: string[]; deptName: (id: string) => string; action: Action }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [due, setDue] = useState('');
  const [dept, setDept] = useState(kind === 'workstream' ? deptIds[0] ?? '' : '');
  const isMilestone = kind === 'milestone';
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => isMilestone
      ? rpc('create_campaign_milestone', { p_campaign_id: campaignId, p_title: title, p_description: description, p_due_date: due || null, p_department_id: dept || null })
      : rpc('create_campaign_workstream', { p_campaign_id: campaignId, p_title: title, p_description: description, p_department_id: dept, p_due_date: due || null }),
      isMilestone ? 'Milestone added.' : 'Deliverable added; the department\'s managers were told.');
    if (ok) { setTitle(''); setDescription(''); setDue(''); }
  }
  return (
    <details><summary>{isMilestone ? 'Add a milestone' : 'Add a department deliverable'}</summary>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={isMilestone ? 120 : 140} required /></Field>
        <Field label="Description (optional)"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={800} /></Field>
        <div className="form-row">
          <Field label={isMilestone ? 'Department (optional)' : 'Department'}>
            <select value={dept} onChange={(e) => setDept(e.target.value)} required={!isMilestone}>
              {isMilestone && <option value="">Campaign-wide</option>}
              {deptIds.map((x) => <option key={x} value={x}>{deptName(x)}</option>)}
            </select>
          </Field>
          <Field label="Due date (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{isMilestone ? 'Add milestone' : 'Add deliverable'}</button>
      </form>
    </details>
  );
}
