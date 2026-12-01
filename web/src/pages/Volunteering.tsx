import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { formatDate, humanize, rows, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { DataTable, Field, Notice, PageHeader, Status } from '../components/Ui';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';

type Ledger = {
  total_approved_hours: number; live_approved_hours: number; legacy_credited_hours: number; submitted_entries: number;
  approved_entries: number; highest_milestone_level: number; programme_status: string;
};
type Entry = {
  entry_id: string; member_id: string; department_id: string; activity_label: string; activity_date: string;
  calculated_hours: number; max_awarded_hours: number; approved_hours: number; status: string; review_route: string;
  late_band: string; review_due_at: string; output_description: string; evidence_url: string | null;
  requires_output: boolean; review_note: string | null;
};
type Milestone = { level: number; hours: number; title: string };

/** True for anyone who may see volunteering entries beyond their own. */
export function useIsVolunteeringReviewer(): boolean {
  const { can } = useSession();
  const profile = useProfile();
  return can('volunteer.hours.review.managers') || can('volunteer.hours.review.executive') || can('hr.volunteering.read')
    || profile.capabilities.some((c) => c.code === 'volunteer.hours.review.department');
}

export function VolunteeringPage() {
  const profile = useProfile();
  const reviewer = useIsVolunteeringReviewer();
  const { byId } = useDepartments();
  const me = profile.member.memberId;
  const { data, error, loading, reload } = useLoad(async () => {
    const [ledger, entries, milestones] = await Promise.all([
      rows<Ledger>(supabase.from('volunteering_ledgers').select('*').eq('member_id', me)),
      rows<Entry>(supabase.from('volunteering_entries')
        .select('entry_id, member_id, department_id, activity_label, activity_date, calculated_hours, max_awarded_hours, approved_hours, status, review_route, late_band, review_due_at, output_description, evidence_url, requires_output, review_note')
        .order('submitted_at', { ascending: false }).range(0, 199)),
      rows<Milestone>(supabase.from('volunteering_milestones').select('level, hours, title').order('level'))
    ]);
    return { ledger: ledger[0] ?? null, entries, milestones };
  }, [me]);
  const action = useAction(reload);

  if (error && !data) return <div className="page"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <div className="page"><SkeletonList label="Loading volunteering" /></div>;

  const L = data!.ledger;
  const mine = data!.entries.filter((e) => e.member_id === me);
  const queue = data!.entries.filter((e) => e.member_id !== me && e.status === 'pending_review');
  const next = data!.milestones.find((m) => m.level > (L?.highest_milestone_level ?? 0));
  const hours = (n: number) => Number(n).toFixed(2);

  return (
    <div className="page">
      <PageHeader eyebrow="Volunteering" title="Volunteering hours" lead="Your verified hours, milestones and entries." />
      <section aria-label="Summary" className="grid grid-3">
        <div className="card stat"><div className="value">{hours(L?.total_approved_hours ?? 0)}</div><div className="label">Verified hours</div></div>
        <div className="card stat"><div className="value">{L?.highest_milestone_level ? `Level ${L.highest_milestone_level}` : '—'}</div>
          <div className="label">Milestone{next ? ` · next: ${next.title} at ${next.hours} h` : ''}</div></div>
        <div className="card stat"><div className="value">{L?.approved_entries ?? 0}/{L?.submitted_entries ?? 0}</div><div className="label">Entries approved</div></div>
      </section>
      <p className="notice notice-info">Submitting new hours opens once the volunteering credit rules are ported from the current portal.</p>

      <section className="card" aria-labelledby="mine-heading">
        <h2 id="mine-heading">My entries</h2>
        <DataTable caption="My volunteering entries" headers={['Activity', 'Date', 'Hours', 'Status', 'Reviewer note']} empty="No entries yet."
          rows={mine.map((e) => [e.activity_label, formatDate(e.activity_date),
            hours(e.status === 'pending_review' ? e.calculated_hours : e.approved_hours), <Status value={e.status} />, e.review_note ?? ''])} />
      </section>

      {reviewer && (
        <section className="card" aria-labelledby="queue-heading">
          <h2 id="queue-heading">Waiting for your review ({queue.length})</h2>
          <Notice notice={action.notice} />
          {queue.length === 0 ? <EmptyState title="Nothing to review">Entries routed to you will appear here.</EmptyState> : (
            <ul className="item-list">
              {queue.map((e) => <ReviewItem key={e.entry_id} e={e} deptName={departmentName(byId, e.department_id)} action={action} />)}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function ReviewItem({ e, deptName, action }: { e: Entry; deptName: string; action: ReturnType<typeof useAction> }) {
  const [note, setNote] = useState('');
  const [award, setAward] = useState('');
  const [verified, setVerified] = useState(false);
  const decide = (decision: 'approve' | 'adjust' | 'reject') => void action.run(() => rpc('review_volunteering_entry', {
    p_entry_id: e.entry_id, p_decision: decision, p_awarded_hours: decision === 'adjust' ? Number(award) : null,
    p_note: note, p_output_verified: verified
  }), `Entry ${decision === 'approve' ? 'approved' : decision === 'adjust' ? 'adjusted' : 'rejected'}.`);
  return (
    <li className="item">
      <div className="item-head"><h3>{e.activity_label}</h3><Status value={e.late_band} /><span className="muted">{humanize(e.review_route)}</span></div>
      <p>{e.output_description}</p>
      <p className="muted">{e.member_id} · {deptName} · {formatDate(e.activity_date)} · calculated {e.calculated_hours} h (max {e.max_awarded_hours}) · review by {formatDate(e.review_due_at)}</p>
      {e.evidence_url && <a href={e.evidence_url} target="_blank" rel="noopener noreferrer">Evidence link</a>}
      <div className="form">
        {e.requires_output && (
          <label className="check-row"><input type="checkbox" checked={verified} onChange={(ev) => setVerified(ev.target.checked)} /> <span>I verified the output</span></label>
        )}
        <Field label="Reviewer note" hint="Required to adjust or reject (10+ characters).">
          <textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={2} maxLength={1000} />
        </Field>
        <Field label="Adjusted hours" hint="Only for Adjust: less than the calculated hours.">
          <input type="number" step="0.25" min="0.25" max={e.max_awarded_hours} value={award} onChange={(ev) => setAward(ev.target.value)} />
        </Field>
        <div className="actions">
          <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => decide('approve')}>Approve</button>
          <button type="button" className="btn btn-secondary" disabled={action.busy || !award} onClick={() => decide('adjust')}>Adjust</button>
          <button type="button" className="btn btn-danger" disabled={action.busy} onClick={() => decide('reject')}>Reject</button>
        </div>
      </div>
    </li>
  );
}
