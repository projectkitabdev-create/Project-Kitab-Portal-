import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { DataTable, Field, Notice, Status } from './Ui';
import { ErrorState, SkeletonList } from './States';
import { ActivityFlags } from './ActivityFlags';
import type { RosterRow } from './TaskForm';
import { DriveLink } from './DriveLink';

/* The review queue and the team view of a department's Board. They were the Department management
   page until the owner folded it into the Board (12 Dec 2026). */

type Assignment = { assignment_id: string; member_id: string; title: string; priority: string; status: string; due_date: string | null };
type Submission = { submission_id: string; assignment_id: string; member_id: string; revision_number: number; note: string | null; evidence_url: string | null; submitted_at: string };
type Action = ReturnType<typeof useAction>;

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
    .select('assignment_id, member_id, title, priority, status, due_date')
    .eq('department_id', dept).order('assigned_at', { ascending: false }).range(0, 199)), [dept]);
  const action = useAction(reload);
  const nameOf = (id: string) => roster.find((r) => r.member_id === id)?.display_name ?? 'A member';

  return (
    <>
      <Notice notice={action.notice} />
      <section className="card" aria-labelledby="assignments-heading">
        <h2 id="assignments-heading">Assignments{data ? ' (' + data.length + ')' : ''}</h2>
        {error && !data ? <ErrorState message={error} onRetry={() => void reload()} /> : loading && !data ? <SkeletonList label="Loading assignments" /> : (
          <DataTable caption="Department assignments" headers={['Title', 'Member', 'Status', 'Priority', 'Due', '']} empty="No assignments yet."
            rows={(data ?? []).map((a) => [a.title, nameOf(a.member_id), <Status value={a.status} />, humanize(a.priority), formatDate(a.due_date),
              canAssign && !['approved', 'cancelled'].includes(a.status) ? <CancelButton a={a} action={action} /> : ''])} />
        )}
      </section>
      <ActivityFlags department={dept} />
      <section className="card" aria-labelledby="roster-heading">
        <h2 id="roster-heading">Roster ({roster.length})</h2>
        <DataTable caption="Department roster" headers={['Name', 'Type', 'Tier', 'Can receive work']} empty="No active members in this department."
          rows={roster.map((r) => [r.display_name, humanize(r.member_type), humanize(r.tier), r.can_receive_work ? 'Yes' : 'No'])} />
      </section>
    </>
  );
}

function ReviewSubmission({ s, title, who, isMine, action }: { s: Submission; title: string; who: string; isMine: boolean; action: Action }) {
  const [note, setNote] = useState('');
  const decide = (decision: 'approve' | 'request_changes') => void action.run(
    () => rpc('review_work_submission', { p_submission_id: s.submission_id, p_decision: decision, p_note: note }),
    decision === 'approve' ? 'Work approved.' : 'Changes requested.');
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
