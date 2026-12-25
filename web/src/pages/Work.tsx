import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { reducedMotion } from '../lib/motion';
import { popFeedback, tickFeedback } from '../lib/feedback';
import { DataTable, Notice, PageHeader, Status, ViewSwitch } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import { Drawer } from '../components/Drawer';
import { TaskPanel, dueText, statusLine, type Assignment, type Submission } from '../components/TaskPanel';
import { useWorkflows } from '../lib/workflows';
import { IosList, IosSegmented, type IosRow } from '../components/IosList';
import { isIosPhone } from '../lib/ios';
import { useWide as useDesk } from '../lib/useWide';

type View = 'wheel' | 'list';

const OPEN = ['assigned', 'in_progress', 'changes_requested', 'submitted'];
const VIEW_KEY = 'pk-work-view';
// What to do next comes first: work sent back, then work not yet sent, then work waiting on a reviewer.
const URGENCY: Record<string, number> = { changes_requested: 0, in_progress: 1, assigned: 2, submitted: 3 };

/** Late work you can still act on comes first (audit, 12 Dec 2026), then by status and due date. */
function isOverdue(a: Assignment): boolean {
  if (!a.due_date || a.status === 'submitted') return false;
  const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return a.due_date < today;
}
function byNext(a: Assignment, b: Assignment): number {
  return Number(isOverdue(b)) - Number(isOverdue(a))
    || (URGENCY[a.status] ?? 9) - (URGENCY[b.status] ?? 9)
    || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')
    || a.assigned_at.localeCompare(b.assigned_at);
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
        .select('assignment_id, ref, department_id, title, description, priority, status, due_date, assigned_at, cancel_reason, workflow_template_id, stage_id, details, shared_ref, list_title, list_position, series_id, task_series(frequency)')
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
  const ios = isIosPhone();
  const [seg, setSeg] = useState<'todo' | 'review' | 'done'>('todo');

  const chooseView = (v: View) => {
    setView(v); localStorage.setItem(VIEW_KEY, v);
    window.setTimeout(() => document.getElementById('work-view')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }), 0);
  };
  const wide = useWide();
  // A laptop window has room for the chosen task on the page itself, beside the wheel.
  const desk = useDesk();
  const openTask = useCallback((id: string) => { popFeedback(); setParams({ task: id }); if (!window.matchMedia(WIDE).matches) window.scrollTo({ top: 0 }); }, [setParams]);

  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page box"><SkeletonList label="Loading your assignments" /></div>;

  const colourOf = (a: Assignment) => departmentColour(byId, a.department_id);
  const nameOf = (a: Assignment) => departmentName(byId, a.department_id);
  const subsOf = (a: Assignment) => data!.submissions.filter((s) => s.assignment_id === a.assignment_id);

  const openOne = taskId ? data!.assignments.find((x) => x.assignment_id === taskId) : undefined;
  const closeTask = () => setParams({});
  const taskView = (inDrawer: boolean) => openOne ? (
    <TaskPanel a={openOne} deptName={nameOf(openOne)} colour={colourOf(openOne)} submissions={subsOf(openOne)} workflows={workflows}
      canStart={can('work.start.self')} canSubmit={can('work.submit.self')} action={action} onClose={inDrawer ? closeTask : undefined} />
  ) : (
    <EmptyState title="That task isn’t here">It may have been finished, cancelled or moved. <Link to="/work">Back to your tasks</Link></EmptyState>
  );

  if (taskId && !wide) {
    const a = openOne;
    returning.current = true;
    return (
      <div className="page box">
        <Notice notice={action.notice} />
        {a ? (
          <TaskPanel a={a} deptName={nameOf(a)} colour={colourOf(a)} submissions={subsOf(a)} workflows={workflows}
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
  // iPhone splits the page in three; To do keeps the wheel and the list.
  const listed = ios ? shown.filter((a) => a.status !== 'submitted') : shown;
  const iosRow = (a: Assignment): IosRow => ({
    key: a.assignment_id, title: a.title, dot: colourOf(a), date: a.due_date,
    sub: OPEN.includes(a.status) ? statusLine(a, workflows) : a.cancel_reason ?? humanize(a.status), to: `/work?task=${encodeURIComponent(a.assignment_id)}`
  });

  const at = Math.max(0, listed.findIndex((a) => a.assignment_id === taskId));
  const deskTask = desk ? openOne ?? (taskId ? undefined : listed[Math.min(wheelIndex, listed.length - 1)]) : undefined;
  const Side = desk ? 'div' : Fragment;
  const finished = !ios && done.length > 0 && (
    <section className="card work-done" aria-labelledby="done-heading">
      <h2 id="done-heading">Finished and cancelled</h2>
      {desk ? (
        <ul className="work-done-list">
          {done.map((a) => (
            <li key={a.assignment_id}><Link className="tile" to={`?task=${encodeURIComponent(a.assignment_id)}`} aria-current={taskId === a.assignment_id ? 'true' : undefined}>
              <span><b>{a.title}</b><small>{a.cancel_reason ?? nameOf(a)}</small></span><Status value={a.status} /></Link></li>
          ))}
        </ul>
      ) : (
        <DataTable caption="Finished assignments" headers={['Title', 'Department', 'Status', 'Note']} empty=""
          rows={done.map((a) => [a.title, nameOf(a), <Status value={a.status} />, a.cancel_reason ?? ''])} />
      )}
    </section>
  );

  return (
    <div className={`page box${desk ? ' work-desk' : ''}`}>
      {ios ? <div className="ios-title"><h1>My work</h1></div> : <PageHeader eyebrow="My work" title="Pick what’s next"
        lead={desk ? 'Turn the wheel. The task opens beside it. Late work sits first.' : 'Turn the wheel, then open the one you want. Late work sits first.'} />}
      <Notice notice={action.notice} />
      <Side {...(desk ? { className: 'work-side' } : {})}>
      {ios && <IosSegmented label="Which work" value={seg} onChange={setSeg}
        options={[{ value: 'todo', label: 'To do' }, { value: 'review', label: 'In review' }, { value: 'done', label: 'Done' }]} />}
      {ios && seg === 'review' ? <IosList rows={open.filter((a) => a.status === 'submitted').map(iosRow)} empty="Nothing is with a reviewer." />
        : ios && seg === 'done' ? <IosList rows={done.map(iosRow)} empty="Nothing finished yet." />
        : open.length === 0 ? (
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
              <Wheel key={filter} tasks={listed} index={taskId && desk ? at : wheelIndex} onOpen={openTask}
                onIndex={(i) => { setWheelIndex(i); if (desk && taskId && listed[i]?.assignment_id !== taskId) setParams({}, { replace: true }); }}
                colourOf={colourOf} nameOf={nameOf} lineOf={(a) => statusLine(a, workflows)} autoFocus={focusWheel} />
            ) : (
              <div className="task-groups">
                {GROUPS.map((g) => {
                  const list = listed.filter((a) => a.status === g.status);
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
                                    {a.ref && <span className="ref">{a.ref}</span>}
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
      {finished}
      </Side>
      {desk && (deskTask ? (
        <section className="work-task" aria-label={`Task: ${deskTask.title}`}>
          <TaskPanel key={deskTask.assignment_id} desk focusTitle={!!taskId} a={deskTask} deptName={nameOf(deskTask)} colour={colourOf(deskTask)} submissions={subsOf(deskTask)} workflows={workflows}
            canStart={can('work.start.self')} canSubmit={can('work.submit.self')} action={action} />
        </section>
      ) : taskId ? <section className="work-task">{taskView(false)}</section> : null)}
      {taskId && wide && !desk && (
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
const TaskDrawer = Drawer;

const CARD_H = 120;
const PITCH = 130;   // card height + gap

/** The wheel card's chip: days late in coral, otherwise where the work stands (prototype D). */
function chipOf(a: Assignment) {
  if (isLate(a)) {
    const days = Math.round((Date.parse(todayIndia()) - Date.parse(a.due_date!.slice(0, 10))) / 864e5);
    return <span className="status-pill st-late">{days === 1 ? '1 day late' : `${days} days late`}</span>;
  }
  const g = GROUPS.find((x) => x.status === a.status);
  return <span className={`status-pill st-${g?.key ?? 'todo'}`}>{g?.label ?? humanize(a.status)}</span>;
}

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
        // The card on the reading line lifts towards you; the rest tilt away and dim.
        const centre = a < 0.5;
        c.style.transform = calm ? 'none' : centre ? `perspective(760px) scale(${(1.04 - a * 0.08).toFixed(3)})` : `perspective(760px) translateZ(${(-a * 38).toFixed(1)}px) rotateX(${(-d * 17).toFixed(2)}deg) scale(${(0.97 - a * 0.03).toFixed(3)})`;
        // Neighbours stay readable: the card next to the centre may hold the late task.
        c.style.opacity = String(centre ? 1 : Math.max(0.45, 0.85 - a * 0.2));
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
                className={`wcard${i === current ? ' is-centered' : ''}${isLate(a) ? ' is-late' : ''}`} style={{ '--c': colourOf(a) } as CSSProperties}
                onClick={() => (i === current ? onOpen(a.assignment_id) : turnTo(i))}>
                {a.due_date
                  ? <span className="wslip" aria-hidden="true"><b>{Number(a.due_date.slice(8, 10))}</b><i>{monthShort(a.due_date)}</i></span>
                  : <span className="wslip is-none" aria-hidden="true"><i>No date</i></span>}
                <span className="wcard-main">
                  <span className="wcard-title">{a.title}</span>
                  <span className="wcard-meta">
                    <span className="ref">{a.assignment_id}</span>
                    <span className="wcard-dept">{nameOf(a)}</span>
                    <span>· {lineOf(a)}</span>
                    {a.priority !== 'normal' && <span className="wcard-flag">· {humanize(a.priority)} priority</span>}
                  </span>
                </span>
                {chipOf(a)}
              </div>
            ))}
          </div>
        </div>
        <div className="wheel-slot" aria-hidden="true" />
      </div>
      <div className="wheel-action">
        <div className="wheel-now" aria-live="polite">
          <span className="wn-pos"><b>{current + 1} of {tasks.length}</b>{isLate(chosen) ? <> · <em>{chipOf(chosen).props.children}</em></> : <> · {dueText(chosen)}</>}</span>
          <strong>{chosen.title}</strong>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onOpen(chosen.assignment_id)}>
          Open<span className="visually-hidden">: {chosen.title}</span>
        </button>
      </div>
    </div>
  );
}
