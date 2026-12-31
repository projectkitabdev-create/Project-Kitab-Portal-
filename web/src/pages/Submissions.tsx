import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { Field, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import '../styles/submissions.css';

type Row = {
  ref: string; who: string; departmentId: string | null; state: string; title?: string; due?: string | null; overdue?: boolean;
  note?: string | null; link?: string | null; sentAt?: string | null; issues?: string | null; focus?: string | null; done?: string[];
  supervisor?: string; wentWell?: string | null; workOn?: string | null; remindedAt: string | null; canRemind: boolean;
};
type Kind = 'task' | 'report' | 'induction' | 'internship';
type Board = { period: string; tasks: Row[]; reports: Row[]; induction: Row[]; internships: Row[] };

const TABS: { key: keyof Board & string; kind: Kind; label: string }[] = [
  { key: 'tasks', kind: 'task', label: 'Tasks' }, { key: 'reports', kind: 'report', label: 'Monthly reports' },
  { key: 'induction', kind: 'induction', label: 'Induction' }, { key: 'internships', kind: 'internship', label: 'Internships' }
];
const WORD: Record<string, string> = {
  assigned: 'Not submitted', in_progress: 'In progress', changes_requested: 'Changes asked', submitted: 'Submitted',
  approved: 'Approved', missing: 'Not sent', sent: 'Sent', not_started: 'Not started'
};
const PENDING = ['assigned', 'in_progress', 'changes_requested', 'missing', 'not_started'];
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** What has and hasn't been handed in, what was sent, and a nudge for what is still waiting. */
export function SubmissionsPage() {
  const board = useLoad(() => rpc<Board>('submissions_board'), [], { cacheKey: false });
  const action = useAction(() => board.reload());
  const { byId } = useDepartments();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.key === params.get('view')) ?? TABS[0];
  const [dept, setDept] = useState('');
  const [waiting, setWaiting] = useState(false);
  const d = board.data;
  const all = (d?.[tab.key] ?? []) as Row[];
  const depts = [...new Set(all.map((r) => r.departmentId).filter((x): x is string => !!x))]
    .sort((a, b) => departmentName(byId, a).localeCompare(departmentName(byId, b)));
  const shown = all.filter((r) => (!dept || r.departmentId === dept) && (!waiting || PENDING.includes(r.state)));

  return (
    <div className="page box">
      <PageHeader title="Submissions" lead="What is in, what is still waiting, and a reminder when it helps." />
      <div className="chips" role="group" aria-label="Kind of submission">
        {TABS.map((t) => (
          <button key={t.key} type="button" className="chip" aria-pressed={t === tab} onClick={() => { setParams({ view: t.key }, { replace: true }); setDept(''); }}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="sub-filters">
        {depts.length > 1 && (
          <Field label="Department">
            <select value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">All departments</option>
              {depts.map((x) => <option key={x} value={x}>{departmentName(byId, x)}</option>)}
            </select>
          </Field>
        )}
        <label className="sub-check"><input type="checkbox" checked={waiting} onChange={(e) => setWaiting(e.target.checked)} />Only what is still waiting</label>
      </div>
      {tab.key === 'reports' && d && <p className="subtle">Reports for {new Date(d.period).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}.</p>}
      <Notice notice={action.notice} />
      {board.error && !d ? <ErrorState message={board.error} onRetry={() => void board.reload()} />
        : !d ? <PageBones label="Loading submissions" />
        : shown.length === 0 ? <EmptyState title="Nothing here">Nothing matches.</EmptyState>
        : (
          <ul className="sub-list">
            {shown.map((r) => {
              const sent = [r.note, r.issues && `Issues: ${r.issues}`, r.focus && `Focus: ${r.focus}`,
                r.wentWell && `Went well: ${r.wentWell}`, r.workOn && `To work on: ${r.workOn}`].filter((x): x is string => !!x);
              const has = sent.length > 0 || !!r.link || !!r.done?.length;
              return (
                <li key={r.ref} className="card sub-row">
                  <div className="sub-head">
                    <div>
                      <h2>{r.title ?? r.who}</h2>
                      <p className="subtle">
                        {[r.title && r.who, tab.key !== 'reports' && r.departmentId && departmentName(byId, r.departmentId),
                          r.supervisor && `Supervisor: ${r.supervisor}`, r.due && `${tab.key === 'internships' ? 'Ends' : 'Due'} ${day(r.due)}`,
                          r.sentAt && `Sent ${day(r.sentAt)}`].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className={`sub-state${r.overdue ? ' is-late' : ''}`}>{r.overdue ? 'Overdue' : WORD[r.state] ?? r.state}</span>
                  </div>
                  {has && (
                    <details>
                      <summary>{r.done ? `${r.done.length} steps done` : 'What was sent'}</summary>
                      {sent.map((x) => <p key={x} className="sub-text">{x}</p>)}
                      {r.done && <ul>{r.done.map((x) => <li key={x}>{x}</li>)}</ul>}
                      {r.link && <a href={r.link} target="_blank" rel="noopener noreferrer">Open the attached link</a>}
                    </details>
                  )}
                  {r.canRemind && (
                    <div className="actions">
                      <button type="button" className="btn btn-secondary" disabled={action.busy}
                        onClick={() => void action.run(() => rpc('remind_submission', { p_kind: tab.kind, p_ref: r.ref }), 'Reminder sent.')}>
                        Send a reminder
                      </button>
                      {r.remindedAt && <span className="subtle">Last reminded {day(r.remindedAt)}</span>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
