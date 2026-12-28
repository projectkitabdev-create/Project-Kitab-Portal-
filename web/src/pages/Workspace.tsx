import { useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { detailPairs, useWorkflows, type Workflows } from '../lib/workflows';
import { Field, Notice, PageHeader, ViewSwitch } from '../components/Ui';
import { Drawer } from '../components/Drawer';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { AssignTaskForm, type RosterRow } from '../components/TaskForm';
import { departmentRoleLabel } from '../lib/departmentRoles';
import { useIsOrgLead, useManagedDepartments } from '../lib/access';
import { DepartmentReview, DepartmentTeam, RepeatingTasks } from '../components/DepartmentPanels';
import { SplitTasks } from '../components/TaskParts';
import { DepartmentMeeting } from '../components/GoogleCalendar';

type Task = {
  assignment_id: string; member_id: string; department_id: string; title: string; priority: string; status: string;
  due_date: string | null; updated_at: string; workflow_template_id: string | null; stage_id: string | null; details: Record<string, string> | null;
};
type Lane = { id: string; label: string; hint: string; tasks: Task[] };
type View = 'board' | 'review' | 'team' | 'settings';

const DONE_DAYS = 30;

/**
 * A department's workspace: its tasks laid out along the department's own stages, then "With
 * reviewer" and "Approved". Members see their own tasks; department leaders see everyone's,
 * choose the workflow and assign tasks with the workflow's fields.
 */
export function WorkspacePage() {
  const profile = useProfile();
  const managed = useManagedDepartments();
  const { byId } = useDepartments();
  const [params, setParams] = useSearchParams();
  const mine = profile.departments ?? [];
  // Organisation leads open every department's board (migration 8400).
  const orgLead = useIsOrgLead();
  const every = orgLead ? Object.keys(byId) : [];
  const depts = [...new Set([...mine, ...managed, ...every])].filter((d) => byId[d]?.status !== 'inactive')
    .sort((x, y) => departmentName(byId, x).localeCompare(departmentName(byId, y)));
  const wanted = params.get('dept') ?? '';
  const dept = depts.includes(wanted) ? wanted : (mine.find((d) => depts.includes(d)) ?? depts[0] ?? '');

  return (
    <div className="page box">
      <PageHeader eyebrow={mine.includes(dept) ? 'Your department' : 'Department'} title={dept ? `${departmentName(byId, dept)} board` : 'Board'}
        lead="Every task moves through your department’s own stages, then to a reviewer. Open one of yours to move it along." />
      {depts.length > 8 ? (
        <div className="field ws-dept-pick">
          <label className="field-label" htmlFor="ws-dept">Department</label>
          <select id="ws-dept" value={dept} onChange={(e) => setParams({ dept: e.target.value }, { replace: true })}>
            {depts.map((d) => <option key={d} value={d}>{departmentName(byId, d)}{mine.includes(d) ? ' (yours)' : ''}</option>)}
          </select>
        </div>
      ) : depts.length > 1 && (
        <div className="chips" role="group" aria-label="Department">
          {depts.map((d) => (
            <button key={d} type="button" className="chip" aria-pressed={d === dept} style={{ '--c': departmentColour(byId, d) } as CSSProperties}
              onClick={() => setParams({ dept: d }, { replace: true })}>
              <span className="chip-dot" aria-hidden="true" />{departmentName(byId, d)}
            </button>
          ))}
        </div>
      )}
      {dept ? <DepartmentBoard key={dept} dept={dept} />
        : <EmptyState title="No department yet">Once HR adds you to a department, its board appears here.</EmptyState>}
    </div>
  );
}

function DepartmentBoard({ dept }: { dept: string }) {
  const profile = useProfile();
  const [params, setParams] = useSearchParams();
  const [assigning, setAssigning] = useState(false);
  const [seriesKey, setSeriesKey] = useState(0);
  const { can, canInDepartment } = useSession();
  const { byId } = useDepartments();
  const workflows = useWorkflows();
  const me = profile.member.memberId;
  const leads = canInDepartment('work.read.department', dept) || can('work.read.all');
  const canAssign = canInDepartment('work.assign.department', dept) || can('work.assign.all');
  // HR, Campaigns leadership and the Managing Trustee can see all work but not review it (migration 4700).
  const canReview = canInDepartment('work.review.department', dept) || can('work.review.all');
  const { data, error, loading, reload } = useLoad(async () => {
    const [tasks, roster] = await Promise.all([
      rows<Task>(supabase.from('work_assignments')
        .select('assignment_id, member_id, department_id, title, priority, status, due_date, updated_at, workflow_template_id, stage_id, details')
        .eq('department_id', dept).neq('status', 'cancelled').order('due_date', { ascending: true, nullsFirst: false }).range(0, 299)),
      leads ? rpc<RosterRow[]>('department_roster', { p_department_id: dept }) : Promise.resolve([] as RosterRow[])
    ]);
    return { tasks: tasks.filter((t) => t.department_id === dept), roster: roster ?? [] };
  }, [dept, leads]);
  const action = useAction(async () => { workflows.reload(); await reload(); });
  // Its own outcome, shown inside the drawer: the page's notice sits behind the open dialog.
  const assignAction = useAction(reload);

  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if ((loading && !data) || workflows.loading) return <SkeletonList label="Loading the board" />;
  const { tasks, roster } = data!;
  const templateId = workflows.departmentTemplate(dept);
  const template = workflows.templateOf(templateId);
  const lanes = buildLanes(tasks, templateId, workflows);
  const nameOf = (id: string) => (id === me ? 'You' : roster.find((r) => r.member_id === id)?.display_name ?? 'A member');
  const colour = departmentColour(byId, dept);
  const recent = Date.now() - DONE_DAYS * 86400e3;
  const finished = tasks.filter((t) => t.status === 'approved' && new Date(t.updated_at).getTime() >= recent)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const active = tasks.filter((t) => ['assigned', 'in_progress', 'changes_requested'].includes(t.status)).length;
  const waiting = tasks.filter((t) => t.status === 'submitted').length;
  // Review and Team were the Department management page until 12 Dec 2026 (owner's page merges).
  const views: { value: View; label: string }[] = [{ value: 'board', label: 'Board' },
    ...(canReview ? [{ value: 'review' as View, label: waiting ? `Review (${waiting})` : 'Review' }] : []),
    ...(leads ? [{ value: 'team' as View, label: 'Team' }] : []),
    ...(canAssign ? [{ value: 'settings' as View, label: 'Workflow settings' }] : [])];
  const view: View = views.find((v) => v.value === params.get('view'))?.value ?? 'board';
  const setView = (v: View) => {
    const next = new URLSearchParams(params);
    if (v === 'board') next.delete('view'); else next.set('view', v);
    setParams(next, { replace: true });
  };

  return (
    <div className="workspace" style={{ '--c': colour } as CSSProperties}>
      <Notice notice={action.notice} />
      <header className="workspace-hero">
        <div>
          <h2>{template?.name ?? 'General'} workflow</h2>
          <p className="workspace-hero-dept">{departmentName(byId, dept)}</p>
          {template?.description && <p>{template.description}</p>}
        </div>
        <p className="workspace-hero-count">
          <span><b>{active}</b> {leads ? 'Being worked on' : 'Yours in progress'}</span>
          <span><b>{waiting}</b> With a reviewer</span>
        </p>
        {(canReview && waiting > 0) || canAssign ? (
          <div className="actions workspace-hero-actions">
            {canReview && waiting > 0 && view !== 'review' && <button type="button" className="btn btn-primary" onClick={() => setView('review')}>Review {waiting} {waiting === 1 ? 'submission' : 'submissions'}</button>}
            {canAssign && <button type="button" className={`btn ${canReview && waiting > 0 ? 'btn-secondary' : 'btn-primary'}`} onClick={() => setAssigning(true)}>Assign a task</button>}
          </div>
        ) : null}
      </header>

      <DepartmentMeeting dept={dept} />

      {views.length > 1 && <ViewSwitch label="Show" value={view} onChange={setView} options={views} />}

      {view === 'settings' ? <WorkflowChooser dept={dept} current={templateId} workflows={workflows} action={action} />
        : view === 'review' ? <DepartmentReview dept={dept} nameOf={nameOf} onChange={() => void reload()}
          titleOf={(id) => tasks.find((t) => t.assignment_id === id)?.title ?? 'A task'} />
        : view === 'team' ? <DepartmentTeam dept={dept} roster={roster} canAssign={canAssign} /> : (
      <>

      <div className={`workspace-body${leads && roster.length ? ' has-roster' : ''}`}>
        <section aria-labelledby="board-heading">
          <h2 id="board-heading" className="visually-hidden">Board</h2>
          {!leads && <p className="muted">You see your own tasks. Department leaders see the whole team’s.</p>}
          <div className="board" tabIndex={0} role="group" aria-label="Task board, by stage">
            {lanes.map((lane) => (
              <section key={lane.id} className={`lane lane-${lane.id}`} aria-labelledby={`lane-${lane.id}`}>
                <header className="lane-head">
                  <h3 id={`lane-${lane.id}`}>{lane.label} <span className="lane-count">{lane.tasks.length}</span></h3>
                  {lane.hint && <p>{lane.hint}</p>}
                </header>
                {lane.tasks.length === 0 ? <p className="lane-empty">Nothing here</p> : (
                  <ul className="lane-cards">
                    {lane.tasks.map((t) => <li key={t.assignment_id}><TaskCard t={t} mine={t.member_id === me} who={leads ? nameOf(t.member_id) : ''} workflows={workflows} /></li>)}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </section>
        <div className="workspace-side">
          <RecentlyFinished tasks={finished} nameOf={leads ? nameOf : null} />
          {leads && roster.length > 0 && <TeamLoad tasks={tasks} roster={roster} me={me} />}
          {leads && <SplitTasks dept={dept} canAssign={canAssign} onChange={() => void reload()} version={tasks.map((t) => t.assignment_id + t.status).join()} />}
          {leads && <RepeatingTasks key={seriesKey} dept={dept} nameOf={nameOf} />}
        </div>
      </div>
      </>
      )}

      {assigning && (
        <Drawer label="Assign a task" onClose={() => setAssigning(false)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setAssigning(false)}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={assignAction.notice} />
          <AssignTaskForm dept={dept} roster={roster.filter((r) => r.can_receive_work && r.member_id !== me)} template={template} action={assignAction}
            onDone={() => { setAssigning(false); setSeriesKey((k) => k + 1); }} />
        </Drawer>
      )}
    </div>
  );
}

/**
 * Finished work, credited by name (no ranking, decision R5): the last 30 days' approvals.
 * Members see their own; leaders see the team's.
 */
function RecentlyFinished({ tasks, nameOf }: { tasks: Task[]; nameOf: ((id: string) => string) | null }) {
  const shown = tasks.slice(0, 8);
  return (
    <section className="finished" aria-labelledby="finished-heading">
      <h2 id="finished-heading">Recently finished <span className="lane-count">{tasks.length}</span></h2>
      {shown.length === 0 ? <p className="muted">Approved work from the last {DONE_DAYS} days appears here.</p> : (
        <ul className="finished-list">
          {shown.map((t) => (
            <li key={t.assignment_id}>
              <span className="finished-title">{t.title}</span>
              <span className="finished-meta">{nameOf ? `${nameOf(t.member_id)} · ` : ''}approved {formatDate(t.updated_at)}</span>
            </li>
          ))}
        </ul>
      )}
      {tasks.length > shown.length && <p className="muted">And {tasks.length - shown.length} more in <Link to="/records">Records</Link>.</p>}
    </section>
  );
}

/** Lanes: the department's stages, then With reviewer. Approved work sits in Recently finished. */
function buildLanes(tasks: Task[], templateId: string, wf: Workflows): Lane[] {
  const stages = wf.stagesOf(templateId);
  const lanes: Lane[] = stages.map((s) => ({ id: s.stage_id, label: s.label, hint: s.hint, tasks: [] }));
  const other: Lane = { id: 'other', label: 'Earlier workflow', hint: 'Assigned before the department changed its workflow.', tasks: [] };
  const review: Lane = { id: 'review', label: 'With reviewer', hint: '', tasks: [] };
  for (const t of tasks) {
    if (t.status === 'submitted') review.tasks.push(t);
    else if (t.status === 'approved') continue;
    else if (t.workflow_template_id && t.workflow_template_id !== templateId) other.tasks.push(t);
    else (lanes.find((l) => l.id === t.stage_id) ?? lanes[0] ?? other).tasks.push(t);
  }
  return [...lanes, ...(other.tasks.length ? [other] : []), review];
}

const OPEN = ['assigned', 'in_progress', 'changes_requested', 'submitted'];
const BAR_DAYS = 14;

/** Whole days from today to the due date (negative when late); null without a due date. */
function daysLeft(due: string | null): number | null {
  if (!due) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((new Date(`${due}T00:00:00`).getTime() - today.getTime()) / 86400e3);
}

/** The team's open work per person, drawn as hatch density (denser = more on their plate). */
function TeamLoad({ tasks, roster, me }: { tasks: Task[]; roster: RosterRow[]; me: string }) {
  const counts = new Map<string, number>();
  for (const t of tasks) if (OPEN.includes(t.status)) counts.set(t.member_id, (counts.get(t.member_id) ?? 0) + 1);
  const people = roster.map((r) => ({ id: r.member_id, name: r.member_id === me ? 'You' : r.display_name, n: counts.get(r.member_id) ?? 0,
    lead: r.department_role === 'lead' || r.department_role === 'co_lead' ? departmentRoleLabel(r.department_role) : null }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const level = (n: number) => (n === 0 ? '' : n === 1 ? ' load-1' : n <= 3 ? ' load-2' : n <= 5 ? ' load-3' : ' load-4');
  const late = tasks.filter((t) => OPEN.includes(t.status) && t.status !== 'submitted' && (daysLeft(t.due_date) ?? 0) < 0).length;
  const idle = people.filter((p) => p.n === 0).length;
  return (
    <aside className="team-load" aria-labelledby="team-load-heading">
      <h2 id="team-load-heading">Team load · open tasks</h2>
      <ul className="team-rows">
        {people.map((p) => (
          <li key={p.id} className="team-row">
            <span>{p.name}{p.lead && <span className="role-tag">{p.lead}</span>}</span>
            <span className={`load${level(p.n)}`} aria-hidden="true" />
            <span className="num">{p.n}</span>
          </li>
        ))}
      </ul>
      <p className="team-attention"><span className="cap">Needs attention</span>
        {late} late · {idle} {idle === 1 ? 'person' : 'people'} with nothing open
      </p>
    </aside>
  );
}

function TaskCard({ t, mine, who, workflows }: { t: Task; mine: boolean; who: string; workflows: Workflows }) {
  const details = detailPairs(workflows.templateOf(t.workflow_template_id), t.details).slice(0, 2);
  const stage = workflows.stagesOf(t.workflow_template_id).find((s) => s.stage_id === t.stage_id);
  const working = ['assigned', 'in_progress', 'changes_requested'].includes(t.status);
  const left = working ? daysLeft(t.due_date) : null;
  const late = left !== null && left < 0;
  const leftText = left === null ? '' : left === 0 ? 'today' : late ? `${-left} d late` : `${left} d`;
  const cls = `bcard${mine ? ' bcard-mine press' : ''}${late ? ' is-late' : ''}`;
  const body = (
    <>
      <span className="bcard-title">{t.title}</span>
      {details.length > 0 && <span className="bcard-tags">{details.map((d) => <span key={d.label} className="bcard-tag">{d.value}</span>)}</span>}
      <span className="bcard-meta">
        {who && <span>{who}</span>}
        <span>{t.due_date ? `Due ${formatDate(t.due_date)}` : 'No due date'}</span>
        {t.status === 'assigned' && <span>Not started</span>}
        {t.status === 'changes_requested' && <span className="bcard-flag">Changes requested</span>}
        {t.priority !== 'normal' && <span className="bcard-flag">{humanize(t.priority)} priority</span>}
        {stage && t.status === 'submitted' && <span>From {stage.label}</span>}
      </span>
      {left !== null && (
        <span className="bcard-foot">
          {/* The bar is the time left, out of two weeks; a late task has none and is cross-hatched. */}
          <span className="bcard-bar" aria-hidden="true"><i style={{ width: `${late ? 0 : Math.max(4, Math.min(100, (left / BAR_DAYS) * 100))}%` }} /></span>
          <span className="bcard-left">{leftText}</span>
        </span>
      )}
    </>
  );
  return mine ? (
    <Link className={cls} to={`/work?task=${encodeURIComponent(t.assignment_id)}`}>
      {body}<span className="visually-hidden"> (open your task)</span>
    </Link>
  ) : <div className={cls}>{body}</div>;
}

/** A department leader picks the workflow; new tasks follow it, assigned ones keep theirs. */
function WorkflowChooser({ dept, current, workflows, action }: { dept: string; current: string; workflows: Workflows; action: ReturnType<typeof useAction> }) {
  const [pick, setPick] = useState(current);
  const chosen = workflows.templateOf(pick);
  const stages = workflows.stagesOf(pick);
  return (
    <section className="card" aria-labelledby={`wf-${dept}`}>
      <h2 id={`wf-${dept}`}>Department workflow</h2>
      <p className="muted">New tasks follow it. Tasks already assigned keep their stages. None fits? <Link to="/workflows">Design a new workflow</Link>; HR and Integrated Operations approve it.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('set_department_workflow', { p_department_id: dept, p_template_id: pick }), `Workflow set to ${chosen?.name ?? pick}.`); }}>
        <Field label="Workflow">
          <select value={pick} onChange={(e) => setPick(e.target.value)}>
            {workflows.templates.map((t) => <option key={t.template_id} value={t.template_id}>{t.name}{t.template_id === current ? ' (current)' : ''}</option>)}
          </select>
        </Field>
        {chosen && (
          <div className="wf-preview">
            <p>{chosen.description}</p>
            <ol className="wf-preview-stages" aria-label={`${chosen.name} stages`}>
              {stages.map((s) => <li key={s.stage_id}>{s.label}</li>)}
              <li>With reviewer</li>
              <li>Approved</li>
            </ol>
            {chosen.fields.length > 0 && <p className="muted">Each task asks for: {chosen.fields.map((f) => f.label.toLowerCase()).join(', ')}.</p>}
          </div>
        )}
        <button type="submit" className="btn btn-secondary" disabled={action.busy || pick === current}>Use this workflow</button>
      </form>
    </section>
  );
}
