import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { DataTable, Field, Notice, Status } from './Ui';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';
import { ActivityFlags } from './ActivityFlags';
import { ExtensionRequests, MoveTask, TaskHours } from './TaskTools';
import type { RosterRow } from './TaskForm';
import '../styles/submissions.css';
import { DriveLink } from './DriveLink';
import { ApprovedWork } from './ApprovedWork';
import { LibraryFields, libraryArgs, useLibraryDetails } from './LibraryFields';
import { departmentRoleLabel } from '../lib/departmentRoles';

/* The review queue and the team view of a department's Board. They were the Department management
   page until the owner folded it into the Board (12 Dec 2026). */

type Assignment = { assignment_id: string; member_id: string; title: string; priority: string; status: string; due_date: string | null; hours?: number | null; split_ref?: string | null };
type Submission = { submission_id: string; assignment_id: string; member_id: string; revision_number: number; note: string | null; evidence_url: string | null; submitted_at: string };
type Action = ReturnType<typeof useAction>;

type Series = { series_id: string; task_type: string; title: string; items: string[]; assignees: string[]; frequency: string;
  next_due: string; ends_on: string | null; status: string; stop_reason: string | null };
const EVERY: Record<string, string> = { daily: 'Every day', weekly: 'Every week', fortnightly: 'Every two weeks', monthly: 'Every month' };

/**
 * Repeating tasks and to-do lists in this department (migration 8500): how often, who, and when
 * the next copy is due. Leaders stop one here; copies already issued stay. A series the daily job
 * had to stop shows why, so it can be set up again.
 */
export function RepeatingTasks({ dept, nameOf }: { dept: string; nameOf: (memberId: string) => string }) {
  const { data, error, reload } = useLoad(() => rows<Series>(supabase.from('task_series')
    .select('series_id, task_type, title, items, assignees, frequency, next_due, ends_on, status, stop_reason')
    .eq('department_id', dept).or('status.eq.active,stop_reason.like.Could not issue%').order('next_due')), [dept]);
  const action = useAction(reload);
  const [stopping, setStopping] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  if (error) return null;
  if (!data?.length) return null;
  return (
    <section className="card" aria-labelledby={`repeating-${dept}`}>
      <h2 id={`repeating-${dept}`}>Repeating tasks</h2>
      <Notice notice={action.notice} />
      <ul className="plain-list repeating-list">
        {data.map((s) => (
          <li key={s.series_id}>
            <p><strong>{s.title}</strong>{s.task_type === 'todo' && <span className="muted"> · to-do list of {s.items.length}</span>}</p>
            <p className="muted">
              {EVERY[s.frequency] ?? humanize(s.frequency)} · {s.assignees.map(nameOf).join(', ')}
              {s.status === 'active' ? <> · next due {formatDate(s.next_due)}{s.ends_on && <>, ends {formatDate(s.ends_on)}</>}</> : null}
            </p>
            {s.status !== 'active' && <p className="quote">Stopped. {s.stop_reason}</p>}
            {s.status === 'active' && (stopping === s.series_id ? (
              <form className="form" onSubmit={(e) => { e.preventDefault();
                void action.run(() => rpc('stop_task_series', { p_series_id: s.series_id, p_reason: reason }), 'Stopped. Copies already issued stay.')
                  .then((ok) => { if (ok) { setStopping(null); setReason(''); } }); }}>
                <Field label="Why stop it?"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={4} maxLength={300} required /></Field>
                <div className="actions">
                  <button type="submit" className="btn btn-danger" disabled={action.busy}>Stop repeating</button>
                  <button type="button" className="btn btn-text" onClick={() => setStopping(null)}>Keep it</button>
                </div>
              </form>
            ) : (
              <button type="button" className="btn btn-text" onClick={() => setStopping(s.series_id)}>Stop<span className="visually-hidden">: {s.title}</span></button>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Submissions waiting for this department's reviewers. */
export function DepartmentReview({ dept, titleOf, nameOf, onChange }: {
  dept: string; titleOf: (assignmentId: string) => string; nameOf: (memberId: string) => string; onChange: () => void;
}) {
  const me = useProfile().member.memberId;
  const { data, error, loading, reload } = useLoad(() => rows<Submission>(supabase.from('work_submissions')
    .select('submission_id, assignment_id, member_id, revision_number, note, evidence_url, submitted_at')
    .eq('department_id', dept).eq('review_status', 'pending_review').order('submitted_at')), [dept]);
  const action = useAction(async () => { onChange(); await reload(); });

  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (loading && !data) return <SkeletonList label="Loading submissions" />;
  const pending = data ?? [];
  return (
    <>
      <Notice notice={action.notice} />
      <section className="card" aria-labelledby="review-heading">
        <h2 id="review-heading">Waiting for review ({pending.length})</h2>
        {pending.length === 0 ? <p className="muted">Nothing waiting.</p> : (
          <ul className="item-list">
            {pending.map((s) => (
              <ReviewSubmission key={s.submission_id} s={s} title={titleOf(s.assignment_id)} who={nameOf(s.member_id)} isMine={s.member_id === me} action={action} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Every assignment (with Cancel for those who assign), who needs a follow-up, and the roster. */
export function DepartmentTeam({ dept, roster, canAssign }: { dept: string; roster: RosterRow[]; canAssign: boolean }) {
  const { data, error, loading, reload } = useLoad(() => rows<Assignment>(supabase.from('work_assignments')
    .select('assignment_id, member_id, title, priority, status, due_date, hours, split_ref')
    .eq('department_id', dept).order('assigned_at', { ascending: false }).range(0, 199)), [dept]);
  const action = useAction(reload);
  const library = useLoad(() => rpc<{ assignmentId: string; canEdit: boolean }[]>('work_library'), [], { cacheKey: false });
  const shared = new Set(Array.isArray(library.data) ? library.data.map((x) => x.assignmentId) : []);
  const profile = useProfile();
  const canShare = profile.capabilities.some((c) => c.code === 'work.review.all' || (c.code === 'work.review.department' && c.departmentId === dept));
  const nameOf = (id: string) => roster.find((r) => r.member_id === id)?.display_name ?? 'A member';
  const skills = useLoad(() => (canAssign ? rpc<{ member_id: string; skills: string; days: string[] }[]>('department_skills', { p_department_id: dept }) : Promise.resolve([])), [dept, canAssign], { cacheKey: false });
  const skillOf = (id: string) => {
    const s = Array.isArray(skills.data) ? skills.data.find((x) => x.member_id === id) : undefined;
    return s ? [s.skills, s.days.map((d) => humanize(d)).join(', ')].filter(Boolean).join(' · ') : '—';
  };

  return (
    <>
      <Notice notice={action.notice} />
      {canAssign && <ExtensionRequests dept={dept} onDecided={() => void reload()} />}
      <section className="card" aria-labelledby="assignments-heading">
        <h2 id="assignments-heading">Assignments{data ? ' (' + data.length + ')' : ''}</h2>
        {error && !data ? <ErrorState message={error} onRetry={() => void reload()} /> : loading && !data ? <SkeletonList label="Loading assignments" /> : (
          <DataTable caption="Department assignments" headers={['Title', 'Member', 'Status', 'Priority', 'Due', 'Hours', '']} empty="No assignments yet."
            rows={(data ?? []).map((a) => [a.title, nameOf(a.member_id), <Status value={a.status} />, humanize(a.priority), formatDate(a.due_date), a.hours ? Number(a.hours) : '—',
              canAssign && !['approved', 'cancelled'].includes(a.status) ? <div className="actions"><TaskHours assignmentId={a.assignment_id} title={a.title} hours={a.hours ?? null} action={action} /><MoveTask assignmentId={a.assignment_id} title={a.title} action={action}
                people={roster.filter((r) => r.can_receive_work && r.member_id !== a.member_id)} />{!a.split_ref && <CancelButton a={a} action={action} />}</div>
              : a.status === 'approved' ? <ApprovedWork assignmentId={a.assignment_id} title={a.title} shared={shared.has(a.assignment_id)} canShare={canShare} onChange={() => void library.reload()} /> : ''])} />
        )}
      </section>
      <ActivityFlags department={dept} />
      <section className="card" aria-labelledby="roster-heading">
        <h2 id="roster-heading">Roster ({roster.length})</h2>
        <DataTable caption="Department roster" headers={['Name', 'Role', 'Type', 'Tier', 'Can receive work', ...(canAssign ? ['Skills and days'] : [])]} empty="No active members in this department."
          rows={roster.map((r) => [r.display_name, departmentRoleLabel(r.department_role), humanize(r.member_type), humanize(r.tier), r.can_receive_work ? 'Yes' : 'No', ...(canAssign ? [skillOf(r.member_id)] : [])])} />
      </section>
    </>
  );
}

function ReviewSubmission({ s, title, who, isMine, action }: { s: Submission; title: string; who: string; isMine: boolean; action: Action }) {
  const [note, setNote] = useState('');
  const [share, setShare] = useState(true);
  const [details, setDetails] = useLibraryDetails();
  const decide = (decision: 'approve' | 'request_changes') => void action.run(
    async () => {
      await rpc('review_work_submission', { p_submission_id: s.submission_id, p_decision: decision, p_note: note });
      if (decision === 'approve' && share) await rpc('add_to_library', libraryArgs(s.assignment_id, details));
    },
    decision === 'approve' ? (share ? 'Work approved and added to the library.' : 'Work approved.') : 'Changes requested.');
  return (
    <li className="item">
      <div className="item-head"><h3>{title}</h3><span className="muted">revision {s.revision_number}</span></div>
      <p className="muted">{who} · submitted {formatDateTime(s.submitted_at)}</p>
      {s.note && <p>{s.note}</p>}
      {s.evidence_url && <p><DriveLink url={s.evidence_url} label="Evidence link" /></p>}
      {isMine ? <p className="muted">You can't review your own work.</p> : (
        <div className="form">
          <Field label="Review note" hint="Required when requesting changes (5+ characters).">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} />
          </Field>
          <label className="sub-check"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />Add to the Work library when approved (every member can open it)</label>
          {share && <LibraryFields value={details} onChange={setDetails} />}
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => decide('approve')}>Approve</button>
            <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => decide('request_changes')}>Request changes</button>
          </div>
        </div>
      )}
    </li>
  );
}

function CancelButton({ a, action }: { a: Assignment; action: Action }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Cancel<span className="visually-hidden">: {a.title}</span></button>;
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('cancel_work_assignment', { p_assignment_id: a.assignment_id, p_reason: reason }), 'Assignment cancelled.'); }}>
      <Field label="Reason (10+ characters)"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} required /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-danger" disabled={action.busy}>Cancel assignment</button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Keep it</button>
      </div>
    </form>
  );
}
