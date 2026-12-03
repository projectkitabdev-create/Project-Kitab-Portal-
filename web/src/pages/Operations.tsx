import { useState } from 'react';
import { useProfile, useSession } from '../lib/session';
import { rpc, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { DataTable, PageHeader } from '../components/Ui';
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
      <PageHeader eyebrow="The organisation" title="Operations"
        lead="Work across every department: what is open, waiting for review, overdue and delivered. The snapshot names no members; the follow-up lists below do, so someone can reach them."
        action={(
          <label className="period-pick">
            <span>Delivered in</span>
            <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
              {WINDOWS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        )} />
      {error && !data ? <ErrorState message={error} onRetry={() => void reload()} /> : loading && !data ? <SkeletonList label="Loading the operations snapshot" /> : data && s && (
        <>
          <section className="stats" aria-label="Summary">
            <div className="stat">
              <span className="stat-label">Open work</span>
              <span className="stat-n">{s.activeItems}</span>
              <span className="stat-hint">{s.highPriority} high priority · {s.departmentsWithWork} departments</span>
            </div>
            <div className="stat">
              <span className="stat-label">Waiting for review</span>
              <span className="stat-n">{s.awaitingReview}</span>
              <span className="stat-hint">Submitted, not yet reviewed</span>
            </div>
            <div className={`stat${s.overdue ? ' is-alert' : ''}`}>
              <span className="stat-label">Overdue</span>
              <span className="stat-n">{s.overdue}</span>
              <span className="stat-hint">{s.overdue ? 'Past their deadline' : 'Nothing past its deadline'}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Delivered</span>
              <span className="stat-n">{s.completedInWindow}</span>
              <span className="stat-hint">{s.onTimeCompleted} on time · {s.deliveryRate}% of tracked</span>
            </div>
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
            <div className="card-header">
              <h2 id="departments-heading">By department</h2>
              <span className="subtle">{WINDOWS.find(([v]) => v === windowDays)?.[1]}</span>
            </div>
            <DataTable caption="Work by department" headers={['Department', 'Division', 'Open', 'Review', 'Changes', 'Overdue', 'High', 'Delivered', 'On time', 'Rate']}
              empty="No active departments."
              rows={data.departments.map((d) => [d.name, d.divisionName, <span className="num">{d.activeItems}</span>, <span className="num">{d.awaitingReview}</span>,
                <span className="num">{d.changesRequested}</span>, <span className={`num${d.overdue ? ' flag-overdue' : ''}`}>{d.overdue}</span>,
                <span className="num">{d.highPriority}</span>, <span className="num">{d.completedInWindow}</span>, <span className="num">{d.onTimeCompleted}</span>,
                <span className="num">{d.deliveryRate}%</span>])} />
            {s.unassignedDepartment > 0 && <p className="subtle">{s.unassignedDepartment} item(s) sit in archived departments and are counted in the totals only.</p>}
          </section>
          <p className="subtle">{data.dataNote} Generated {formatDateTime(data.serverTime)}.</p>
        </>
      )}
      {can('operations.read.all') && <ActivityFlags />}
    </div>
  );
}
