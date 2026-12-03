import { useState } from 'react';
import { useProfile, useSession } from '../lib/session';
import { rpc, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { DataTable, Field, PageHeader } from '../components/Ui';
import { ErrorState, SkeletonList } from '../components/States';
import { ActivityFlags } from '../components/ActivityFlags';

type Dept = {
  id: string; name: string; divisionName: string; activeItems: number; assigned: number; inProgress: number;
  awaitingReview: number; changesRequested: number; overdue: number; highPriority: number; completedInWindow: number;
  onTimeCompleted: number; totalTracked: number; deliveryRate: number;
};
type Snapshot = {
  windowDays: number; serverTime: string; dataNote: string;
  summary: { activeItems: number; awaitingReview: number; overdue: number; highPriority: number; completedInWindow: number;
    onTimeCompleted: number; totalTracked: number; deliveryRate: number; departmentsWithWork: number; unassignedDepartment: number };
  departments: Dept[];
  signals: { severity: 'high' | 'attention' | 'info' | 'good'; title: string; description: string }[];
};

const WINDOWS: [number, string][] = [[30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months'], [0, 'All time']];
const TONE: Record<string, string> = { high: 'tone-bad', attention: 'tone-warn', info: '', good: 'tone-good' };

/** hasIntegratedOperationsAccess_: appointed Integrated Operations or Council, with both analytics capabilities. */
export function useCanSeeOperations(): boolean {
  const profile = useProfile();
  const { can } = useSession();
  return profile.member.memberType === 'appointed_role'
    && profile.roles.some((r) => r.roleCode === 'integrated_operations' || r.roleCode === 'executive_council')
    && can('operations.read.all') && can('operations.analytics.read');
}

export function OperationsPage() {
  const { can } = useSession();
  const [windowDays, setWindowDays] = useState(30);
  const { data, error, loading, reload } = useLoad<Snapshot>(() => rpc<Snapshot>('integrated_operations_snapshot', { p_window_days: windowDays }), [windowDays]);
  const s = data?.summary;

  return (
    <div className="page">
      <PageHeader eyebrow="Integrated Operations" title="Operations centre"
        lead="A read-only view of work across every department: what is open, waiting for review, overdue and delivered. The work snapshot shows no member names or task details; the follow-up lists below name volunteers so someone can reach them." />
      <div className="card">
        <Field label="Period for completed work">
          <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
            {WINDOWS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </div>
      {error && !data ? <ErrorState message={error} onRetry={() => void reload()} /> : loading && !data ? <SkeletonList label="Loading the operations snapshot" /> : data && s && (
        <>
          <section aria-label="Summary" className="grid grid-3">
            <div className="card stat"><div className="value">{s.activeItems}</div><div className="label">Open work items · {s.highPriority} high priority</div></div>
            <div className="card stat"><div className="value">{s.awaitingReview}</div><div className="label">Waiting for review</div></div>
            <div className="card stat"><div className="value">{s.overdue}</div><div className="label">Past their deadline</div></div>
            <div className="card stat"><div className="value">{s.completedInWindow}</div><div className="label">Delivered in the period · {s.onTimeCompleted} on time</div></div>
            <div className="card stat"><div className="value">{s.deliveryRate}%</div><div className="label">Delivery rate (delivered ÷ tracked)</div></div>
            <div className="card stat"><div className="value">{s.departmentsWithWork}</div><div className="label">Departments with work{s.unassignedDepartment ? ` · ${s.unassignedDepartment} item(s) in archived departments` : ''}</div></div>
          </section>

          <section className="card" aria-labelledby="signals-heading">
            <h2 id="signals-heading">Signals</h2>
            <ul className="item-list">
              {data.signals.map((sig, i) => (
                <li key={i} className="item">
                  <div className="item-head"><h3>{sig.title}</h3><span className={`status-pill ${TONE[sig.severity] ?? ''}`}>{sig.severity === 'good' ? 'All clear' : sig.severity === 'high' ? 'High' : sig.severity === 'attention' ? 'Attention' : 'Info'}</span></div>
                  <p>{sig.description}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="card" aria-labelledby="departments-heading">
            <h2 id="departments-heading">By department</h2>
            <DataTable caption="Work by department" headers={['Department', 'Division', 'Open', 'Review', 'Changes', 'Overdue', 'High', 'Delivered', 'On time', 'Rate']}
              empty="No active departments."
              rows={data.departments.map((d) => [d.name, d.divisionName, d.activeItems, d.awaitingReview, d.changesRequested, d.overdue, d.highPriority,
                d.completedInWindow, d.onTimeCompleted, `${d.deliveryRate}%`])} />
          </section>
          <p className="muted">{data.dataNote} Generated {formatDateTime(data.serverTime)}.</p>
        </>
      )}
      {can('operations.read.all') && <ActivityFlags />}
    </div>
  );
}
