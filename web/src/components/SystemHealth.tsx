import { useState } from 'react';
import { rpc } from '../lib/data';
import { messageFor } from '../lib/errors';
import { formatDateTime, plainWords } from '../lib/labels';
import { DataTable } from './Ui';

type Report = {
  generatedAt: string; status: 'healthy' | 'attention_required';
  scan: { memberRecords: number; linkedAccounts: number; roleAssignments: number };
  summary: { issueCategories: number; issueCount: number; criticalCount: number };
  issues: { code: string; severity: 'critical' | 'warning'; count: number; sampleMemberIds: string[] }[];
  notes: string[];
};

/** What each check means, in plain words. */
const EXPLAIN: Record<string, string> = {
  LINKED_MEMBER_MISSING_UID: 'Member past "invited" but not linked to a Google account',
  INVITED_MEMBER_HAS_UID: 'Invited member already linked to a Google account',
  AUTH_EMAIL_MISMATCH: 'Google account email differs from the member record',
  MEMBER_ROLES_MISSING: 'Active member without the base member role',
  APPOINTED_MEMBER_WITHOUT_ROLE: 'Appointed member holding no appointed role',
  REGULAR_MEMBER_HOLDS_APPOINTED_ROLE: 'Regular member holding an appointed role',
  PRIMARY_DEPARTMENT_NOT_ASSIGNED: 'Primary department is not one of the member\'s departments',
  REGULAR_MEMBER_WITHOUT_DEPARTMENT: 'Active regular member with no department',
  ROLE_ON_INACTIVE_DEPARTMENT: 'Role scoped to an archived department',
  INVITATION_EXPIRED_UNCLAIMED: 'Invitation expired without being claimed'
};

/** The old Council centre's "Run identity & access check" (SystemHealth.gs). Read-only. */
export function SystemHealthCheck() {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run() {
    setBusy(true); setError('');
    try { setReport((await rpc<{ report: Report }>('system_integrity_report')).report); }
    catch (e) { setError(messageFor(e, 'System integrity check could not be completed.')); }
    finally { setBusy(false); }
  }
  return (
    <section className="card" aria-labelledby="health-heading">
      <h2 id="health-heading">System health</h2>
      <p className="muted">Checks that member records, Google accounts, roles and departments line up. Diagnostic only: it never changes a record.</p>
      <div role="status" aria-live="polite">
        {error && <p className="notice notice-error">{error}</p>}
        {report && (
          <p className={`notice ${report.status === 'healthy' ? 'notice-ok' : 'notice-error'}`}>
            {report.status === 'healthy' ? 'Healthy: no problems found.' : `${report.summary.issueCount} problem(s) in ${report.summary.issueCategories} check(s); ${report.summary.criticalCount} critical.`}
            {' '}Scanned {report.scan.memberRecords} members, {report.scan.linkedAccounts} linked accounts and {report.scan.roleAssignments} role assignments · {formatDateTime(report.generatedAt)}.
          </p>
        )}
      </div>
      {report && report.issues.length > 0 && (
        <DataTable caption="Integrity problems" headers={['Check', 'Severity', 'Count', 'Example members']} empty=""
          rows={report.issues.map((i) => [<strong>{EXPLAIN[i.code] ?? plainWords(i.code.toLowerCase())}</strong>,
            <span className={`status-pill ${i.severity === 'critical' ? 'tone-bad' : 'tone-warn'}`}>{i.severity === 'critical' ? 'Critical' : 'Warning'}</span>,
            i.count, i.sampleMemberIds.join(', ') || '—'])} />
      )}
      <div className="actions"><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run()}>
        {busy ? 'Checking records…' : report ? 'Run check again' : 'Run identity & access check'}</button></div>
    </section>
  );
}
