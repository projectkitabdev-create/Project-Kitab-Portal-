import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { formatDateTime } from '../lib/labels';
import { DataTable, Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

type Assignment = {
  assignment_id: string; department_id: string; title: string; description: string; priority: string;
  status: string; due_date: string | null; assigned_at: string; cancel_reason: string | null;
};
type Submission = {
  submission_id: string; assignment_id: string; revision_number: number; note: string | null;
  evidence_url: string | null; submitted_at: string; review_status: string; review_note: string | null;
};

const OPEN = ['assigned', 'in_progress', 'changes_requested', 'submitted'];

export function WorkPage() {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const me = profile.member.memberId;
  const { data, error, loading, reload } = useLoad(async () => {
    const [assignments, submissions] = await Promise.all([
      rows<Assignment>(supabase.from('work_assignments')
        .select('assignment_id, department_id, title, description, priority, status, due_date, assigned_at, cancel_reason')
        .eq('member_id', me).order('assigned_at', { ascending: false })),
      rows<Submission>(supabase.from('work_submissions')
        .select('submission_id, assignment_id, revision_number, note, evidence_url, submitted_at, review_status, review_note')
        .eq('member_id', me).order('revision_number', { ascending: false }))
    ]);
    return { assignments, submissions };
  }, [me]);
  const action = useAction(reload);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;

  const open = data?.assignments.filter((a) => OPEN.includes(a.status)) ?? [];
  const done = data?.assignments.filter((a) => !OPEN.includes(a.status)) ?? [];

  return (
    <div className="page">
      <PageHeader eyebrow="My work" title="Your assignments"
        lead="Start an assignment, submit your work for review, and read your reviewer's notes." />
      <Notice notice={action.notice} />
      {loading && !data ? <SkeletonList label="Loading your assignments" /> : open.length === 0 ? (
        <EmptyState title="Nothing assigned right now">New assignments from your department leaders will appear here.</EmptyState>
      ) : (
        <ul className="item-list">
          {open.map((a) => (
            <AssignmentCard key={a.assignment_id} a={a} deptName={departmentName(byId, a.department_id)}
              submissions={data!.submissions.filter((s) => s.assignment_id === a.assignment_id)}
              canStart={can('work.start.self')} canSubmit={can('work.submit.self')} action={action} />
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <section className="card" aria-labelledby="done-heading">
          <h2 id="done-heading">Finished and cancelled</h2>
          <DataTable caption="Finished assignments" headers={['Title', 'Department', 'Status', 'Note']} empty=""
            rows={done.map((a) => [a.title, departmentName(byId, a.department_id), <Status value={a.status} />, a.cancel_reason ?? ''])} />
        </section>
      )}
    </div>
  );
}

function AssignmentCard({ a, deptName, submissions, canStart, canSubmit, action }: {
  a: Assignment; deptName: string; submissions: Submission[]; canStart: boolean; canSubmit: boolean;
  action: ReturnType<typeof useAction>;
}) {
  const [note, setNote] = useState('');
  const [url, setUrl] = useState('');
  const latest = submissions[0];
  const startable = canStart && ['assigned', 'changes_requested'].includes(a.status);
  const submittable = canSubmit && ['assigned', 'in_progress', 'changes_requested'].includes(a.status);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('submit_my_work', { p_assignment_id: a.assignment_id, p_note: note, p_evidence_url: url || null }),
      'Submitted for review.');
    if (ok) { setNote(''); setUrl(''); }
  }

  return (
    <li className="card item">
      <div className="item-head">
        <h2>{a.title}</h2>
        <Status value={a.status} />
        {a.priority !== 'normal' && <Status value={a.priority} />}
      </div>
      <p>{a.description}</p>
      <p className="muted">{deptName} · due {formatDate(a.due_date)} · assigned {formatDate(a.assigned_at)}</p>
      {latest?.review_note && (
        <p className="quote"><strong>Reviewer note (revision {latest.revision_number}):</strong> {latest.review_note}</p>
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
      <div className="actions">
        {startable && (
          <button type="button" className="btn btn-secondary" disabled={action.busy}
            onClick={() => void action.run(() => rpc('start_my_work', { p_assignment_id: a.assignment_id }), 'Marked as started.')}>
            Start<span className="visually-hidden">: {a.title}</span>
          </button>
        )}
      </div>
      {submittable && (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <Field label="What did you do?">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1500} />
          </Field>
          <Field label="Evidence link (optional)" hint="Must start with https://">
            <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} inputMode="url" />
          </Field>
          <button type="submit" className="btn btn-primary" disabled={action.busy || (!note.trim() && !url.trim())}>Submit for review</button>
        </form>
      )}
    </li>
  );
}
