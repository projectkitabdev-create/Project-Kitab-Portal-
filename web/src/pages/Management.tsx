import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { DataTable, Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

type RosterRow = { member_id: string; display_name: string; member_type: string; tier: string | null; can_receive_work: boolean };
type Assignment = { assignment_id: string; member_id: string; title: string; priority: string; status: string; due_date: string | null };
type Submission = { submission_id: string; assignment_id: string; member_id: string; revision_number: number; note: string | null; evidence_url: string | null; submitted_at: string };

/** Departments this member leads (department-scoped roles), or all of them with organisation-wide work authority. */
export function useManagedDepartments(): string[] {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  if (can('work.read.all') || can('work.assign.all')) return Object.keys(byId);
  return [...new Set(profile.capabilities.filter((c) => c.code === 'work.read.department' && c.departmentId).map((c) => c.departmentId!))];
}

export function ManagementPage() {
  const depts = useManagedDepartments();
  const { byId } = useDepartments();
  const [chosen, setChosen] = useState('');
  const dept = depts.includes(chosen) ? chosen : depts[0] ?? '';

  return (
    <div className="page">
      <PageHeader eyebrow="Department management" title="Your departments" lead="Assign work, review submissions and see who is in each department." />
      {depts.length > 1 && (
        <div className="card">
          <Field label="Department">
            <select value={dept} onChange={(e) => setChosen(e.target.value)}>
              {depts.map((d) => <option key={d} value={d}>{departmentName(byId, d)}</option>)}
            </select>
          </Field>
        </div>
      )}
      {dept ? <DepartmentPanel key={dept} dept={dept} /> : <EmptyState title="No departments yet">Departments appear here once they exist.</EmptyState>}
    </div>
  );
}

function DepartmentPanel({ dept }: { dept: string }) {
  const profile = useProfile();
  const { canInDepartment } = useSession();
  const me = profile.member.memberId;
  const canAssign = canInDepartment('work.assign.department', dept) || canInDepartment('work.assign.all', dept);
  const canReview = canInDepartment('work.review.department', dept) || canInDepartment('work.review.all', dept);
  const { data, error, loading, reload } = useLoad(async () => {
    const [roster, assignments, pending] = await Promise.all([
      rpc<RosterRow[]>('department_roster', { p_department_id: dept }),
      rows<Assignment>(supabase.from('work_assignments').select('assignment_id, member_id, title, priority, status, due_date')
        .eq('department_id', dept).order('assigned_at', { ascending: false }).range(0, 199)),
      rows<Submission>(supabase.from('work_submissions').select('submission_id, assignment_id, member_id, revision_number, note, evidence_url, submitted_at')
        .eq('department_id', dept).eq('review_status', 'pending_review').order('submitted_at'))
    ]);
    return { roster: roster ?? [], assignments, pending };
  }, [dept]);
  const action = useAction(reload);

  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (loading && !data) return <SkeletonList label="Loading department" />;
  const { roster, assignments, pending } = data!;
  const nameOf = (id: string) => roster.find((r) => r.member_id === id)?.display_name ?? id;

  return (
    <>
      <Notice notice={action.notice} />
      {canReview && (
        <section className="card" aria-labelledby="review-heading">
          <h2 id="review-heading">Waiting for review ({pending.length})</h2>
          {pending.length === 0 ? <p className="muted">Nothing waiting.</p> : (
            <ul className="item-list">
              {pending.map((s) => (
                <ReviewSubmission key={s.submission_id} s={s} title={assignments.find((a) => a.assignment_id === s.assignment_id)?.title ?? s.assignment_id}
                  who={nameOf(s.member_id)} isMine={s.member_id === me} action={action} />
              ))}
            </ul>
          )}
        </section>
      )}
      {canAssign && <AssignForm dept={dept} roster={roster.filter((r) => r.can_receive_work && r.member_id !== me)} action={action} />}
      <section className="card" aria-labelledby="assignments-heading">
        <h2 id="assignments-heading">Assignments ({assignments.length})</h2>
        <DataTable caption="Department assignments" headers={['Title', 'Member', 'Status', 'Priority', 'Due', '']} empty="No assignments yet."
          rows={assignments.map((a) => [a.title, nameOf(a.member_id), <Status value={a.status} />, humanize(a.priority), formatDate(a.due_date),
            canAssign && !['approved', 'cancelled'].includes(a.status) ? <CancelButton a={a} action={action} /> : ''])} />
      </section>
      <section className="card" aria-labelledby="roster-heading">
        <h2 id="roster-heading">Roster ({roster.length})</h2>
        <DataTable caption="Department roster" headers={['Name', 'Type', 'Tier', 'Can receive work']} empty="No active members in this department."
          rows={roster.map((r) => [r.display_name, humanize(r.member_type), humanize(r.tier), r.can_receive_work ? 'Yes' : 'No'])} />
      </section>
    </>
  );
}

function ReviewSubmission({ s, title, who, isMine, action }: { s: Submission; title: string; who: string; isMine: boolean; action: ReturnType<typeof useAction> }) {
  const [note, setNote] = useState('');
  const decide = (decision: 'approve' | 'request_changes') => void action.run(
    () => rpc('review_work_submission', { p_submission_id: s.submission_id, p_decision: decision, p_note: note }),
    decision === 'approve' ? 'Work approved.' : 'Changes requested.');
  return (
    <li className="item">
      <div className="item-head"><h3>{title}</h3><span className="muted">revision {s.revision_number}</span></div>
      <p className="muted">{who} · submitted {formatDateTime(s.submitted_at)}</p>
      {s.note && <p>{s.note}</p>}
      {s.evidence_url && <a href={s.evidence_url} target="_blank" rel="noopener noreferrer">Evidence link</a>}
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

function AssignForm({ dept, roster, action }: { dept: string; roster: RosterRow[]; action: ReturnType<typeof useAction> }) {
  const [assignee, setAssignee] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [due, setDue] = useState('');
  const [priority, setPriority] = useState('normal');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => rpc('create_work_assignment', { p_department_id: dept, p_assignee: assignee || roster[0]?.member_id,
      p_title: title, p_description: description, p_due_date: due || null, p_priority: priority }), 'Work assigned.');
    if (ok) { setTitle(''); setDescription(''); setDue(''); }
  }
  return (
    <section className="card" aria-labelledby="assign-heading">
      <h2 id="assign-heading">Assign work</h2>
      {roster.length === 0 ? <p className="muted">No one in this department can receive work yet.</p> : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <Field label="Member">
            <select value={assignee || roster[0].member_id} onChange={(e) => setAssignee(e.target.value)}>
              {roster.map((r) => <option key={r.member_id} value={r.member_id}>{r.display_name}</option>)}
            </select>
          </Field>
          <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={160} required /></Field>
          <Field label="Description"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} minLength={8} maxLength={1200} required /></Field>
          <div className="form-row">
            <Field label="Due date (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
            <Field label="Priority">
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                {['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{humanize(p)}</option>)}
              </select>
            </Field>
          </div>
          <button type="submit" className="btn btn-primary" disabled={action.busy}>Assign</button>
        </form>
      )}
    </section>
  );
}

function CancelButton({ a, action }: { a: Assignment; action: ReturnType<typeof useAction> }) {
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
