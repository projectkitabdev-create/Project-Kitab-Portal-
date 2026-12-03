import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { formatDateTime } from '../lib/labels';
import { reducedMotion } from '../lib/motion';
import { popFeedback, tickFeedback } from '../lib/feedback';
import { DataTable, Field, Notice, PageHeader, Status, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { detailPairs, useWorkflows, type WorkflowStage, type Workflows } from '../lib/workflows';

type Assignment = {
  assignment_id: string; department_id: string; title: string; description: string; priority: string;
  status: string; due_date: string | null; assigned_at: string; cancel_reason: string | null;
  workflow_template_id: string | null; stage_id: string | null; details: Record<string, string> | null;
};
type Submission = {
  submission_id: string; assignment_id: string; revision_number: number; note: string | null;
  evidence_url: string | null; submitted_at: string; review_status: string; review_note: string | null;
};
type View = 'wheel' | 'list';

const OPEN = ['assigned', 'in_progress', 'changes_requested', 'submitted'];
const VIEW_KEY = 'pk-work-view';
// What to do next comes first: work sent back, then work not yet sent, then work waiting on a reviewer.
const URGENCY: Record<string, number> = { changes_requested: 0, in_progress: 1, assigned: 2, submitted: 3 };

function byNext(a: Assignment, b: Assignment): number {
  return (URGENCY[a.status] ?? 9) - (URGENCY[b.status] ?? 9)
    || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')
    || a.assigned_at.localeCompare(b.assigned_at);
}

const STATUS_LINE: Record<string, string> = {
  changes_requested: 'Changes requested', in_progress: 'In progress', assigned: 'Not started', submitted: 'With your reviewer'
};
/** Where the task is: its stage while it's being worked on, otherwise its status. */
function statusLine(a: Assignment, wf: Workflows): string {
  if (a.status === 'in_progress') {
    const stage = wf.stagesOf(a.workflow_template_id).find((s) => s.stage_id === a.stage_id);
    if (stage) return stage.label;
  }
  return STATUS_LINE[a.status] ?? humanize(a.status);
}
const VERB: Record<string, string> = { changes_requested: 'Resume', in_progress: 'Continue', assigned: 'Start', submitted: 'View' };
const GROUPS = [
  { status: 'changes_requested', label: 'Changes requested', key: 'changes' },
  { status: 'in_progress', label: 'In progress', key: 'doing' },
  { status: 'assigned', label: 'Not started', key: 'todo' },
  { status: 'submitted', label: 'With your reviewer', key: 'review' }
];
const todayIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const isLate = (a: Assignment) => !!a.due_date && a.status !== 'submitted' && a.due_date < todayIndia();
const monthShort = (iso: string) => new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));
const dueText = (a: Assignment) => (a.due_date ? `Due ${formatDate(a.due_date)}` : 'No due date');

/**
 * My work. Open assignments sit on a wheel: scroll, swipe or use the arrow keys; the one in the
 * reading line lights up in its department's colour, and Open (or Enter) brings up the task.
 * A plain list sits beside it. The open task lives in the address (?task=…), so the phone's Back
 * button returns to the wheel where it was.
 */
export function WorkPage() {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const workflows = useWorkflows();
  const me = profile.member.memberId;
  const [params, setParams] = useSearchParams();
  const taskId = params.get('task');
  const { data, error, loading, reload } = useLoad(async () => {
    const [assignments, submissions] = await Promise.all([
      rows<Assignment>(supabase.from('work_assignments')
        .select('assignment_id, department_id, title, description, priority, status, due_date, assigned_at, cancel_reason, workflow_template_id, stage_id, details')
        .eq('member_id', me).order('assigned_at', { ascending: false })),
      rows<Submission>(supabase.from('work_submissions')
        .select('submission_id, assignment_id, revision_number, note, evidence_url, submitted_at, review_status, review_note')
        .eq('member_id', me).order('revision_number', { ascending: false }))
    ]);
    return { assignments, submissions };
  }, [me]);
  const action = useAction(reload);
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'wheel'));
  const [filter, setFilter] = useState<string>('all');
  const [wheelIndex, setWheelIndex] = useState(0);
  const returning = useRef(false);

  const chooseView = (v: View) => {
    setView(v); localStorage.setItem(VIEW_KEY, v);
    window.setTimeout(() => document.getElementById('work-view')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }), 0);
  };
  const wide = useWide();
  const openTask = useCallback((id: string) => { popFeedback(); setParams({ task: id }); if (!window.matchMedia(WIDE).matches) window.scrollTo({ top: 0 }); }, [setParams]);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page"><SkeletonList label="Loading your assignments" /></div>;

  const colourOf = (a: Assignment) => departmentColour(byId, a.department_id);
  const nameOf = (a: Assignment) => departmentName(byId, a.department_id);
  const subsOf = (a: Assignment) => data!.submissions.filter((s) => s.assignment_id === a.assignment_id);

  const openOne = taskId ? data!.assignments.find((x) => x.assignment_id === taskId) : undefined;
  const closeTask = () => setParams({});
  const taskView = (inDrawer: boolean) => openOne ? (
    <TaskPage a={openOne} deptName={nameOf(openOne)} colour={colourOf(openOne)} submissions={subsOf(openOne)} workflows={workflows}
      canStart={can('work.start.self')} canSubmit={can('work.submit.self')} action={action} onClose={inDrawer ? closeTask : undefined} />
  ) : (
    <EmptyState title="That task isn’t here">It may have been finished, cancelled or moved. <Link to="/work">Back to your tasks</Link></EmptyState>
  );

  if (taskId && !wide) {
    const a = openOne;
    returning.current = true;
    return (
      <div className="page">
        <Notice notice={action.notice} />
        {a ? (
          <TaskPage a={a} deptName={nameOf(a)} colour={colourOf(a)} submissions={subsOf(a)} workflows={workflows}
            canStart={can('work.start.self')} canSubmit={can('work.submit.self')} action={action} />
        ) : (
          <EmptyState title="That task isn’t here">It may have been finished, cancelled or moved. <Link to="/work">Back to your tasks</Link></EmptyState>
        )}
      </div>
    );
  }

  const open = data!.assignments.filter((a) => OPEN.includes(a.status)).sort(byNext);
  const done = data!.assignments.filter((a) => !OPEN.includes(a.status));
  const depts = [...new Set(open.map((a) => a.department_id))].sort((x, y) => departmentName(byId, x).localeCompare(departmentName(byId, y)));
  const shown = filter === 'all' ? open : open.filter((a) => a.department_id === filter);
  const focusWheel = returning.current; returning.current = false;

  return (
    <div className="page">
      <PageHeader eyebrow="My work" title="Pick what’s next"
        lead="Turn the wheel to choose an assignment, then open it to start, submit your work and read your reviewer’s notes." />
      <Notice notice={action.notice} />
      {open.length === 0 ? (
        <EmptyState title="Nothing assigned right now">New assignments from your department leaders will appear here.</EmptyState>
      ) : (
        <>
          <div className="work-tools">
            <ViewSwitch label="Show your assignments as" value={view} onChange={chooseView}
              options={[{ value: 'wheel', label: 'Wheel' }, { value: 'list', label: 'List' }]} />
            {depts.length > 1 && (
              <div className="chips" role="group" aria-label="Show assignments from">
                <button type="button" className="chip" aria-pressed={filter === 'all'} onClick={() => { setFilter('all'); setWheelIndex(0); }}>All</button>
                {depts.map((d) => (
                  <button key={d} type="button" className="chip" aria-pressed={filter === d} style={{ '--c': departmentColour(byId, d) } as CSSProperties}
                    onClick={() => { setFilter(d); setWheelIndex(0); }}>
                    <span className="chip-dot" aria-hidden="true" />{departmentName(byId, d)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div id="work-view" className="work-view">
            {view === 'wheel' ? (
              <Wheel key={filter} tasks={shown} index={wheelIndex} onIndex={setWheelIndex} onOpen={openTask}
                colourOf={colourOf} nameOf={nameOf} lineOf={(a) => statusLine(a, workflows)} autoFocus={focusWheel} />
            ) : (
              <div className="task-groups">
                {GROUPS.map((g) => {
                  const list = shown.filter((a) => a.status === g.status);
                  if (!list.length) return null;
                  return (
                    <section key={g.status} className="task-group" aria-labelledby={`grp-${g.status}`}>
                      <h2 id={`grp-${g.status}`} className="task-group-title"><span className={`status-pill st-${g.key}`}>{g.label}</span> <span className="subtle">{list.length}</span></h2>
                      <ul className="task-rows">
                        {list.map((a) => {
                          const late = isLate(a);
                          return (
                            <li key={a.assignment_id}>
                              <Link className={`task-row${late ? ' is-late' : ''}`} to={`?task=${encodeURIComponent(a.assignment_id)}`}
                                onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); openTask(a.assignment_id); } }}>
                                <span className={`due${late ? ' is-late' : ''}`} aria-hidden="true">
                                  {a.due_date ? <><b>{+a.due_date.slice(8, 10)}</b><span>{monthShort(a.due_date)}</span></> : <><b>–</b><span>No date</span></>}
                                </span>
                                <span className="task-row-text">
                                  <strong>{a.title}</strong>
                                  <span className="task-row-meta">
                                    <span className="dept" style={{ '--c': colourOf(a) } as CSSProperties}>{nameOf(a)}</span>
                                    {a.status === 'in_progress' && <span>{statusLine(a, workflows)}</span>}
                                    <span className={late ? 'is-late-text' : undefined}>{late ? `Overdue since ${formatDate(a.due_date)}` : dueText(a)}</span>
                                    {a.priority !== 'normal' && <span>{humanize(a.priority)} priority</span>}
                                  </span>
                                </span>
                                <span className="task-row-go" aria-hidden="true">{VERB[a.status] ?? 'Open'}</span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
      {done.length > 0 && (
        <section className="card" aria-labelledby="done-heading">
          <h2 id="done-heading">Finished and cancelled</h2>
          <DataTable caption="Finished assignments" headers={['Title', 'Department', 'Status', 'Note']} empty=""
            rows={done.map((a) => [a.title, nameOf(a), <Status value={a.status} />, a.cancel_reason ?? ''])} />
        </section>
      )}
      {taskId && wide && (
        <TaskDrawer onClose={closeTask} label={openOne?.title ?? 'Task'}>
          <Notice notice={action.notice} />
          {taskView(true)}
        </TaskDrawer>
      )}
    </div>
  );
}

const WIDE = '(min-width: 900px)';
/** True on a laptop-width screen, where a task opens in a drawer beside the wheel or list. */
function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * The task drawer: a modal dialog on the right, so the wheel or list keeps its place behind it.
 * Escape, the close button or a click on the dimmed page closes it; the address loses ?task=, so the
 * browser's Back button closes it too.
 */
function TaskDrawer({ onClose, label, children }: { onClose: () => void; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    // React removes the dialog before this cleanup runs, so the browser cannot hand focus back
    // itself: return it to whatever opened the task (the wheel or the list row).
    const opener = document.activeElement as HTMLElement | null;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} className="task-drawer" aria-label={label}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="task-drawer-body">{children}</div>
    </dialog>
  );
}

const CARD_H = 120;
const PITCH = 130;   // card height + gap

/**
 * The wheel: a scroll-snapping drum. Cards tilt away from the reading line; the centred card
 * fills with its department's colour. Arrow keys / Home / End turn it, Enter opens the task.
 * Built as a listbox so screen readers hear "Title, 2 of 5" as it turns.
 */
function Wheel({ tasks, index, onIndex, onOpen, colourOf, nameOf, lineOf, autoFocus }: {
  tasks: Assignment[]; index: number; onIndex: (i: number) => void; onOpen: (id: string) => void;
  colourOf: (a: Assignment) => string; nameOf: (a: Assignment) => string; lineOf: (a: Assignment) => string; autoFocus: boolean;
}) {
  const wheelRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const clamp = useCallback((i: number) => Math.max(0, Math.min(tasks.length - 1, i)), [tasks.length]);
  const [current, setCurrent] = useState(() => clamp(index));
  const currentRef = useRef(current);
  const onIndexRef = useRef(onIndex); onIndexRef.current = onIndex;

  useEffect(() => {
    const wheel = wheelRef.current; const track = trackRef.current;
    if (!wheel || !track) return;
    const cards = Array.from(track.children) as HTMLElement[];
    let raf = 0;
    const pad = () => { const p = Math.max(0, (wheel.clientHeight - CARD_H) / 2); track.style.paddingTop = track.style.paddingBottom = `${p}px`; };
    const update = () => {
      raf = 0;
      // Once the wheel leaves the page (a task was opened) it reads as scrolled to 0; that must
      // not be taken as "the member turned back to the first task".
      if (!wheel.isConnected) return;
      const mid = wheel.scrollTop + wheel.clientHeight / 2;
      const calm = reducedMotion();
      cards.forEach((c) => {
        const d = (c.offsetTop + CARD_H / 2 - mid) / PITCH; const a = Math.min(Math.abs(d), 3);
        c.style.transform = calm ? 'none' : `perspective(760px) translateZ(${(-a * 38).toFixed(1)}px) rotateX(${(-d * 17).toFixed(2)}deg)`;
        c.style.opacity = String(Math.max(0.18, 1 - a * 0.28));
      });
      const idx = Math.max(0, Math.min(cards.length - 1, Math.round(wheel.scrollTop / PITCH)));
      if (idx !== currentRef.current) { currentRef.current = idx; setCurrent(idx); onIndexRef.current(idx); tickFeedback(); }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    pad();
    wheel.scrollTop = currentRef.current * PITCH;
    update();
    wheel.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(() => { if (!wheel.isConnected) return; pad(); wheel.scrollTop = currentRef.current * PITCH; update(); });
    ro.observe(wheel);
    if (autoFocus) wheel.focus({ preventScroll: true });
    return () => { wheel.removeEventListener('scroll', onScroll); ro.disconnect(); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks]);

  const turnTo = (i: number) => wheelRef.current?.scrollTo({ top: clamp(i) * PITCH, behavior: reducedMotion() ? 'auto' : 'smooth' });
  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = currentRef.current;
    if (e.key === 'ArrowDown') { e.preventDefault(); turnTo(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); turnTo(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); turnTo(0); }
    else if (e.key === 'End') { e.preventDefault(); turnTo(tasks.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(tasks[i].assignment_id); }
  };

  if (tasks.length === 0) return <EmptyState title="Nothing here">No open assignments from this department.</EmptyState>;
  const chosen = tasks[current] ?? tasks[0];

  return (
    <div className="wheel-block">
      <div className="wheel-wrap">
        <div ref={wheelRef} className="wheel" tabIndex={0} role="listbox"
          aria-label="Your assignments. Up and down arrows turn the wheel, Enter opens the task."
          aria-activedescendant={`wopt-${chosen.assignment_id}`} onKeyDown={onKeyDown}>
          <div ref={trackRef} className="wheel-track">
            {tasks.map((a, i) => (
              <div key={a.assignment_id} id={`wopt-${a.assignment_id}`} role="option" aria-selected={i === current}
                aria-posinset={i + 1} aria-setsize={tasks.length}
                className={`wcard${i === current ? ' is-centered' : ''}`} style={{ '--c': colourOf(a) } as CSSProperties}
                onClick={() => (i === current ? onOpen(a.assignment_id) : turnTo(i))}>
                <span className="wcard-title">{a.title}</span>
                <span className="wcard-dept">{nameOf(a)}</span>
                <span className="wcard-meta">
                  <span>{lineOf(a)}</span>
                  <span>{dueText(a)}</span>
                  {a.priority !== 'normal' && <span className="wcard-flag">{humanize(a.priority)} priority</span>}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="wheel-slot" aria-hidden="true" />
      </div>
      <div className="wheel-action">
        <div className="wheel-now" aria-live="polite">
          <strong>{chosen.title}</strong>
          <span>{current + 1} of {tasks.length} · {nameOf(chosen)} · {dueText(chosen)}</span>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onOpen(chosen.assignment_id)}>
          Open<span className="visually-hidden">: {chosen.title}</span>
        </button>
      </div>
    </div>
  );
}

/** One assignment, opened from the wheel or the list: same actions as before, in its department's colour. */
function TaskPage({ a, deptName, colour, submissions, workflows, canStart, canSubmit, action, onClose }: {
  a: Assignment; deptName: string; colour: string; submissions: Submission[]; workflows: Workflows; canStart: boolean; canSubmit: boolean;
  action: ReturnType<typeof useAction>; onClose?: () => void;
}) {
  const [note, setNote] = useState('');
  const [url, setUrl] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [a.assignment_id]);
  const latest = submissions[0];
  const stages = workflows.stagesOf(a.workflow_template_id);
  const template = workflows.templateOf(a.workflow_template_id);
  const details = detailPairs(template, a.details);
  const startable = canStart && stages.length === 0 && ['assigned', 'changes_requested'].includes(a.status);
  const submittable = canSubmit && ['assigned', 'in_progress', 'changes_requested'].includes(a.status);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('submit_my_work', { p_assignment_id: a.assignment_id, p_note: note, p_evidence_url: url || null }),
      'Submitted for review.');
    if (ok) { setNote(''); setUrl(''); }
  }

  return (
    <article className="task-page" style={{ '--c': colour } as CSSProperties}>
      {onClose
        ? <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the task</span></button>
        : <Link className="btn btn-text back-link" to="/work"><span aria-hidden="true">←</span> All tasks</Link>}
      <header className="task-hero">
        <p className="task-hero-dept">{deptName}</p>
        <h1 ref={headingRef} tabIndex={-1}>{a.title}</h1>
        <p className="task-hero-meta">
          <span>{statusLine(a, workflows)}</span>
          <span>{dueText(a)}</span>
          <span>Assigned {formatDate(a.assigned_at)}</span>
          {a.priority !== 'normal' && <span>{humanize(a.priority)} priority</span>}
        </p>
      </header>
      <section className="card task-body" aria-label="Assignment details">
        {a.description && <p className="task-description">{a.description}</p>}
        {details.length > 0 && (
          <dl className="task-details">
            {details.map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}
          </dl>
        )}
        {stages.length > 0 && <StageSteps a={a} stages={stages} canMove={canStart} action={action} />}
        {latest?.review_note && (
          <p className="quote"><strong>Reviewer note (revision {latest.revision_number}):</strong> {latest.review_note}</p>
        )}
        {a.status === 'submitted' && <p className="muted">Your work is with your reviewer. You’ll hear back in your Inbox.</p>}
        {a.status !== 'submitted' && (
          <Link className="btn btn-secondary focus-link" to={`/focus?task=${encodeURIComponent(a.assignment_id)}`}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3" /><rect x="3" y="14" width="5" height="7" rx="2" /><rect x="16" y="14" width="5" height="7" rx="2" /></svg>
            Focus on this task, with music
          </Link>
        )}
        {startable && (
          <div className="actions">
            <button type="button" className="btn btn-secondary" disabled={action.busy}
              onClick={() => void action.run(() => rpc('start_my_work', { p_assignment_id: a.assignment_id }), 'Marked as started.')}>
              {a.status === 'changes_requested' ? 'Start the changes' : 'Start this task'}
            </button>
          </div>
        )}
        {submittable && (
          <form className="form" onSubmit={(e) => void submit(e)}>
            <h2 className="task-form-title">Send it for review</h2>
            {template?.submit_note && <p className="task-rule">{template.submit_note}</p>}
            <Field label="What did you do?">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1500} />
            </Field>
            <Field label="Evidence link (optional)" hint="Must start with https://">
              <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} inputMode="url" />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={action.busy || (!note.trim() && !url.trim())}>Submit for review</button>
          </form>
        )}
        {submissions.length > 0 && (
          <details>
            <summary>{submissions.length} earlier {submissions.length === 1 ? 'submission' : 'submissions'}</summary>
            <ul className="plain-list">
              {submissions.map((s) => (
                <li key={s.submission_id}>
                  Revision {s.revision_number} · {formatDateTime(s.submitted_at)} · {humanize(s.review_status)}
                  {s.note && <p>{s.note}</p>}
                  {s.evidence_url && <a href={s.evidence_url} target="_blank" rel="noopener noreferrer">Evidence link</a>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </article>
  );
}

/**
 * The department's stages for this task, in order. The member moves their own task along
 * (Next / Back, or any step); moving starts the task. Review and approval happen after the
 * last stage, through Submit, exactly as before.
 */
function StageSteps({ a, stages, canMove, action }: {
  a: Assignment; stages: WorkflowStage[]; canMove: boolean; action: ReturnType<typeof useAction>;
}) {
  const at = Math.max(0, stages.findIndex((s) => s.stage_id === a.stage_id));
  const movable = canMove && ['assigned', 'in_progress', 'changes_requested'].includes(a.status);
  const started = a.status === 'in_progress';
  const current = stages[at];
  const move = (s: WorkflowStage, verb: string) => void action.run(
    () => rpc('move_my_work_stage', { p_assignment_id: a.assignment_id, p_stage_id: s.stage_id }), `${verb}: ${s.label}.`);
  const done = (i: number) => i < at || (i === at && a.status === 'submitted');
  return (
    <section className="stage-steps" aria-labelledby="stages-heading">
      <h2 id="stages-heading" className="task-form-title">Stages</h2>
      <ol className="stage-list">
        {stages.map((s, i) => (
          <li key={s.stage_id} className={`stage${i === at ? ' is-current' : ''}${done(i) ? ' is-done' : ''}`} aria-current={i === at ? 'step' : undefined}>
            <span className="stage-dot" aria-hidden="true">{done(i) ? '✓' : i + 1}</span>
            <span className="stage-label">{s.label}{done(i) && <span className="visually-hidden"> (done)</span>}</span>
          </li>
        ))}
      </ol>
      {current?.hint && a.status !== 'submitted' && <p className="muted stage-hint">{current.label}: {current.hint}</p>}
      {movable && (
        <div className="actions">
          {!started ? (
            <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => move(current, 'Started')}>
              {a.status === 'changes_requested' ? 'Start the changes' : 'Start'}: {current.label}
            </button>
          ) : (
            <>
              {at < stages.length - 1 && (
                <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => move(stages[at + 1], 'Moved to')}>
                  Next: {stages[at + 1].label} <span aria-hidden="true">→</span>
                </button>
              )}
              {at > 0 && (
                <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => move(stages[at - 1], 'Moved back to')}>
                  <span aria-hidden="true">←</span> Back to {stages[at - 1].label}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {movable && started && at === stages.length - 1 && <p className="muted">Last stage. When it’s ready, send it for review below.</p>}
    </section>
  );
}
