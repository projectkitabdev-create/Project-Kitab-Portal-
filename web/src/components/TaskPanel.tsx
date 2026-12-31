import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useIosPhone } from '../lib/ios';
import '../styles/ios-today.css';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { formatDateTime } from '../lib/labels';
import { Field, Notice } from './Ui';
import { EmptyState, ErrorState } from './States';
import { SkeletonList } from './Skeleton';
import { RecordHistory } from './RecordHistory';
import { Drawer } from './Drawer';
import { detailPairs, useWorkflows, type WorkflowStage, type Workflows } from '../lib/workflows';
import { DriveLink } from './DriveLink';
import { AskForTime } from './TaskTools';
import { AskAbout } from './AskAbout';
import { PartOf } from './TaskParts';

export type Assignment = {
  assignment_id: string; ref?: string; department_id: string; title: string; description: string; priority: string;
  status: string; due_date: string | null; assigned_at: string; cancel_reason: string | null;
  workflow_template_id: string | null; stage_id: string | null; details: Record<string, string> | null; hours?: number | null;
  /** Set when the task is shared: the other members' copies carry the same value. */
  shared_ref?: string | null;
  /** Set when this is one part of a bigger task (migration 20270126). */
  split_ref?: string | null;
  /** Set when the task is an item on a to-do list (migration 8500). */
  list_title?: string | null; list_position?: number | null;
  /** Set when the task is a copy of a repeating task; the embed carries how often it repeats. */
  series_id?: string | null; task_series?: { frequency: string } | null;
};

const REPEATS: Record<string, string> = { daily: 'Repeats every day', weekly: 'Repeats every week', fortnightly: 'Repeats every two weeks', monthly: 'Repeats every month' };
export type Submission = {
  submission_id: string; assignment_id: string; revision_number: number; note: string | null;
  evidence_url: string | null; submitted_at: string; review_status: string; review_note: string | null;
};

/** What the live region says after a hand-in. Home plays the coin for it instead of the slip. */
export const SUBMITTED = 'Submitted for review.';

const STATUS_LINE: Record<string, string> = {
  changes_requested: 'Changes requested', in_progress: 'In progress', assigned: 'Not started', submitted: 'With your reviewer'
};
/** Where the task is: its stage while it's being worked on, otherwise its status. */
export function statusLine(a: Assignment, wf: Workflows): string {
  if (a.status === 'in_progress') {
    const stage = wf.stagesOf(a.workflow_template_id).find((s) => s.stage_id === a.stage_id);
    if (stage) return stage.label;
  }
  return STATUS_LINE[a.status] ?? humanize(a.status);
}
export const dueText = (a: Assignment) => (a.due_date ? `Due ${formatDate(a.due_date)}` : 'No due date');

type Peer = { member_id: string; display_name: string; status: string; stage_id: string | null };

/** A shared task: who else has it and how far each of them is. Each person's progress is their own. */
function SharedWith({ a, workflows }: { a: Assignment; workflows: Workflows }) {
  const { data } = useLoad(() => rpc<Peer[]>('shared_task_peers', { p_assignment_id: a.assignment_id }), [a.assignment_id]);
  if (!data || data.length === 0) return null;
  return (
    <div className="task-shared">
      <h2 className="task-form-title">Shared with {data.length === 1 ? '1 other person' : `${data.length} others`}</h2>
      <ul className="plain-list">
        {data.map((p) => (
          <li key={p.member_id}>
            {p.display_name} · {p.status === 'submitted' ? 'Sent for review' : statusLine({ ...a, status: p.status, stage_id: p.stage_id }, workflows)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Notes typed but not sent yet, by task: turning the wheel to look at another task must not lose them. */
const drafts = new Map<string, { note: string; url: string }>();

/**
 * One assignment, opened from the wheel or the list on My work, or from a tile on Home: same
 * actions everywhere, in its department's colour. `onSubmitted` runs after a successful hand-in,
 * so Home can close its drawer and play the coin.
 */
export function TaskPanel({ a, deptName, colour, submissions, workflows, canStart, canSubmit, action, onClose, onSubmitted, desk = false, focusTitle = true }: {
  /** Laptops: shown on the page itself beside the wheel, so it needs no way back. */
  desk?: boolean; focusTitle?: boolean;
  a: Assignment; deptName: string; colour: string; submissions: Submission[]; workflows: Workflows; canStart: boolean; canSubmit: boolean;
  action: ReturnType<typeof useAction>; onClose?: () => void; onSubmitted?: (a: Assignment) => void;
}) {
  const [note, setNote] = useState(() => drafts.get(a.assignment_id)?.note ?? '');
  const [url, setUrl] = useState(() => drafts.get(a.assignment_id)?.url ?? '');
  useEffect(() => { if (note || url) drafts.set(a.assignment_id, { note, url }); else drafts.delete(a.assignment_id); }, [a.assignment_id, note, url]);
  const ios = useIosPhone();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { if (focusTitle) headingRef.current?.focus({ preventScroll: true }); }, [a.assignment_id, focusTitle]);
  const latest = submissions[0];
  const stages = workflows.stagesOf(a.workflow_template_id);
  const template = workflows.templateOf(a.workflow_template_id);
  const details = detailPairs(template, a.details);
  const startable = canStart && stages.length === 0 && ['assigned', 'changes_requested'].includes(a.status);
  const submittable = canSubmit && ['assigned', 'in_progress', 'changes_requested'].includes(a.status);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('submit_my_work', { p_assignment_id: a.assignment_id, p_note: note, p_evidence_url: url || null }),
      SUBMITTED);
    if (ok) { setNote(''); setUrl(''); onSubmitted?.(a); }
  }

  return (
    <article className="task-page" style={{ '--c': colour } as CSSProperties}>
      {onClose
        ? <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the task</span></button>
        : desk ? null : <Link className="btn btn-text back-link" to="/work"><span aria-hidden="true">{ios ? '‹' : '←'}</span> {ios ? 'My work' : 'All tasks'}</Link>}
      <header className="task-hero">
        <p className="task-hero-dept">{deptName}{a.ref && <span className="ref">{a.ref}</span>}</p>
        <h1 ref={headingRef} tabIndex={-1}>{a.title}</h1>
        <p className="task-hero-meta">
          <span>{statusLine(a, workflows)}</span>
          <span>{dueText(a)}</span>
          <span>Assigned {formatDate(a.assigned_at)}</span>
          {a.priority !== 'normal' && <span>{humanize(a.priority)} priority</span>}
          {a.list_title && <span>Item {a.list_position} on the to-do list “{a.list_title}”</span>}
          {a.series_id && <span>{REPEATS[a.task_series?.frequency ?? ''] ?? 'Repeating task'}</span>}
        </p>
      </header>
      {ios && (
        <dl className="ios-group ios-facts">
          <div><dt>Status</dt><dd>{statusLine(a, workflows)}</dd></div>
          <div><dt>Due</dt><dd>{a.due_date ? formatDate(a.due_date) : 'No date'}</dd></div>
          <div><dt>Assigned</dt><dd>{formatDate(a.assigned_at)}</dd></div>
        </dl>
      )}
      <section className="card task-body" aria-label="Assignment details">
        {a.description && <p className="task-description">{a.description}</p>}
        {a.hours ? <p className="muted">Worth {Number(a.hours)} volunteering hours, added when the reviewer signs this off.</p> : null}
        {details.length > 0 && (
          <dl className="task-details">
            {details.map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}
          </dl>
        )}
        {a.shared_ref && <SharedWith a={a} workflows={workflows} />}
        {a.split_ref && <PartOf assignmentId={a.assignment_id} status={a.status} own={a.description} />}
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
        <AskAbout assignmentId={a.assignment_id} title={a.title} />
        {a.due_date && ['assigned', 'in_progress', 'changes_requested'].includes(a.status) && <AskForTime assignmentId={a.assignment_id} due={a.due_date} />}
        {startable && (
          <div className="actions">
            <button type="button" className="btn btn-secondary" disabled={action.busy}
              onClick={() => void action.run(() => rpc('start_my_work', { p_assignment_id: a.assignment_id }), 'Marked as started.')}>
              {a.status === 'changes_requested' ? 'Start the changes' : 'Start this task'}
            </button>
          </div>
        )}
        {submittable && (
          <form ref={formRef} className="form" onSubmit={(e) => void submit(e)}>
            <h2 className="task-form-title">Send it for review</h2>
            {template?.submit_note && <p className="task-rule">{template.submit_note}</p>}
            <Field label="What did you do?">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1500} />
            </Field>
            <Field label="Evidence link (optional)" hint="Must start with https://. A Google Doc, Sheet or Slides link opens inside the portal.">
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
                  {s.evidence_url && <DriveLink url={s.evidence_url} label="Evidence link" canEdit />}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <RecordHistory recordRef={a.ref ?? a.assignment_id} />
      {/* iPhone: Submit stays by the thumb. With nothing written yet it takes you to the box. */}
      {ios && !onClose && submittable && createPortal(
        <div className="ios-submit">
          <button type="button" disabled={action.busy} onClick={() => {
            if (note.trim() || url.trim()) formRef.current?.requestSubmit();
            else { const box = formRef.current?.querySelector('textarea'); box?.scrollIntoView({ block: 'center' }); box?.focus({ preventScroll: true }); }
          }}>Submit for review</button>
        </div>, document.body
      )}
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

/**
 * One task in the drawer, opened from a page that has not loaded it in full (Home). It reads the
 * member's own assignment and submissions through RLS, keeps them fresh after Start or a stage
 * move, and hands a successful submit to `onSubmitted`. The submit's own notice skips the slip,
 * because the page that opened the drawer plays the coin.
 */
export function OneTaskDrawer({ id, me, onClose, onSubmitted }: {
  id: string; me: string; onClose: () => void; onSubmitted: (a: Assignment) => void;
}) {
  const { can } = useSession();
  const { byId } = useDepartments();
  const workflows = useWorkflows();
  const { data, error, loading, reload } = useLoad(async () => {
    const [assignments, submissions] = await Promise.all([
      rows<Assignment & { member_id: string }>(supabase.from('work_assignments')
        .select('assignment_id, ref, member_id, department_id, title, description, priority, status, due_date, assigned_at, cancel_reason, hours, workflow_template_id, stage_id, details, shared_ref, split_ref, list_title, list_position, series_id, task_series(frequency)')
        .eq('member_id', me).eq('assignment_id', id)),
      rows<Submission & { member_id: string }>(supabase.from('work_submissions')
        .select('submission_id, assignment_id, member_id, revision_number, note, evidence_url, submitted_at, review_status, review_note')
        .eq('member_id', me).eq('assignment_id', id).order('revision_number', { ascending: false }))
    ]);
    const mine = <T extends { member_id: string; assignment_id: string }>(list: T[]) => list.filter((x) => x.member_id === me && x.assignment_id === id);
    return { a: mine(assignments)[0] ?? null, submissions: mine(submissions) };
  }, [id, me]);
  const action = useAction(reload);
  const a = data?.a ?? null;
  return (
    <Drawer beside onClose={onClose} label={a?.title ?? 'Task'}>
      <Notice notice={action.notice} celebratesItself={action.notice?.text === SUBMITTED} />
      {error && !data ? <ErrorState message={error} onRetry={() => void reload()} />
        : loading && !data ? <SkeletonList label="Loading the task" />
        : a ? (
          <TaskPanel a={a} deptName={departmentName(byId, a.department_id)} colour={departmentColour(byId, a.department_id)}
            submissions={data!.submissions} workflows={workflows} canStart={can('work.start.self')} canSubmit={can('work.submit.self')}
            action={action} onClose={onClose} onSubmitted={onSubmitted} />
        ) : (
          <>
            <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the task</span></button>
            <EmptyState title="That task isn’t here">It may have been finished, cancelled or moved. <Link to="/work">Back to your tasks</Link></EmptyState>
          </>
        )}
    </Drawer>
  );
}
