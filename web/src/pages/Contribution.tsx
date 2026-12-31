import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useProfile } from '../lib/session';
import { formatDate, humanize, useLoad } from '../lib/data';
import { downloadCsv, toCsv } from '../lib/records';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { hoursText, loadContribution, monthLabel, type Contribution } from '../lib/contribution';
import { DataTable, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';

/**
 * My contribution (rework Phase 5): the member's own record of approved work, volunteering
 * hours, drives, milestones and certificates, month by month. It is their evidence for a CV or
 * a certificate request, and the organisation's audit of volunteer effort. Only ever their own
 * numbers, never a ranking (decision R5).
 */
export function ContributionPage({ tabs }: { tabs?: ReactNode }) {
  const profile = useProfile();
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad(loadContribution, []);

  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;

  function download(c: Contribution) {
    const name = profile.member.displayName;
    const body: (string | number | null)[][] = [
      ...[...c.months].reverse().map((m) => ['Month', monthLabel(m.month), m.tasks, Number(m.hours), m.drives, null, null, null]),
      ...c.credits.map((w) => ['Approved task', formatDate(w.approvedAt), 1, null, null, `${w.ref} ${w.title}`, w.reviewer, w.note]),
      ...c.milestones.map((m) => ['Milestone', formatDate(m.reachedAt), null, Number(m.hours), null, `Level ${m.level}: ${m.title}`, null, null]),
      ...c.certificates.map((x) => ['Certificate', formatDate(x.dispatchedAt ?? x.requestedAt), null, null, null, `Level ${x.level}: ${x.title}`, null, humanize(x.status)])
    ];
    downloadCsv(`contribution-${profile.member.memberId}-${new Date().toLocaleDateString('en-CA')}.csv`,
      toCsv(['Kind', 'When', 'Tasks approved', 'Hours', 'Drives', 'Item', 'Approved by', `Note (record of ${name})`], body));
  }

  const c = data;
  const next = c?.nextMilestone ?? null;
  const toNext = next && c ? Math.min(1, Number(c.totals.hours) / Number(next.hours)) : 0;
  const busy = (c?.months ?? []).filter((m) => m.tasks + Number(m.hours) + m.drives > 0);
  const peak = Math.max(1, ...(c?.months ?? []).map((m) => m.tasks + m.drives));

  return (
    <div className="page page-wide contribution">
      <PageHeader title="Volunteering"
        lead="Everything of yours that has been approved: work, volunteering hours, drives, milestones and certificates. Download it for a CV, a reference or a certificate request."
        action={c ? <button type="button" className="btn btn-secondary" onClick={() => download(c)}>Download as CSV</button> : undefined} />
      {tabs}

      {loading && !c ? <PageBones label="Loading your record" /> : c && (
        <>
          <section className="stats stats-5" aria-label="All time">
            <Total label="Tasks approved" value={String(c.totals.tasks)} />
            <Total label="Hours credited" value={hoursText(c.totals.hours)} />
            <Total label="Drives attended" value={String(c.totals.drives)} />
            <Total label="Milestones reached" value={String(c.totals.milestones)} />
            <Total label="Certificates sent" value={String(c.totals.certificates)} />
          </section>

          <div className="desk-grid">
            <div className="desk-col">
              <section className="card" aria-labelledby="months-heading">
                <div className="card-header">
                  <h2 id="months-heading">Month by month</h2>
                  <span className="subtle">Last 12 months</span>
                </div>
                {busy.length === 0
                  ? <p className="muted empty-line">Nothing approved in the last twelve months yet. Approved tasks, hours and drives are counted here by month.</p>
                  : <DataTable caption="Approved work by month, newest first" headers={['Month', 'Tasks', 'Hours', 'Drives', '']}
                      empty="Nothing approved yet."
                      rows={[...busy].reverse().map((m) => [
                        monthLabel(m.month),
                        <span className="num">{m.tasks || '–'}</span>,
                        <span className="num">{Number(m.hours) ? hoursText(m.hours) : '–'}</span>,
                        <span className="num">{m.drives || '–'}</span>,
                        <span className="bar gold month-bar" aria-hidden="true"><i style={{ width: `${Math.round(100 * (m.tasks + m.drives) / peak)}%` }} /></span>
                      ])} />}
                {busy.length > 0 && busy.length < c.months.length && <p className="subtle">Months with nothing approved are left out here; the download has all twelve.</p>}
              </section>

              <section className="card" aria-labelledby="credits-heading">
                <h2 id="credits-heading">Approved work</h2>
                {c.credits.length === 0
                  ? <EmptyState title="No approved work yet">When your head approves a task, it is credited here with their name and note.</EmptyState>
                  : (
                    <ul className="credit">
                      {c.credits.map((w) => (
                        <li key={w.assignmentId}>
                          <span className="credit-seal" aria-hidden="true">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.2 4.2L19 7" /></svg>
                          </span>
                          <p><strong>{w.title}</strong>{' '}
                            <span className="subtle"><span className="ref">{w.ref}</span> · {departmentName(byId, w.departmentId)} · approved{w.reviewer ? ` by ${w.reviewer}` : ''} on {formatDate(w.approvedAt)}</span>
                            {w.note && <q>{w.note}</q>}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                {c.credits.length >= 10 && <p className="subtle">The ten most recent. Every approval is in the download and in <Link to="/work">My work</Link>.</p>}
              </section>
            </div>

            <div className="desk-col">
              <section className="card" aria-labelledby="milestones-heading">
                <h2 id="milestones-heading">Milestones</h2>
                {next ? (
                  <div className="next-milestone">
                    <p><strong>Next: {next.title}</strong> <span className="subtle">at {hoursText(next.hours)}</span></p>
                    <span className="bar gold" aria-hidden="true"><i style={{ width: `${Math.round(100 * toNext)}%` }} /></span>
                    <p className="subtle">{hoursText(c.totals.hours)} of {hoursText(next.hours)} approved</p>
                  </div>
                ) : <p className="muted">You have reached every milestone. Thank you.</p>}
                {c.milestones.length > 0 && (
                  <ul className="credit">
                    {c.milestones.map((m) => (
                      <li key={m.level}>
                        <span className="credit-seal" aria-hidden="true">
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" /></svg>
                        </span>
                        <p><strong>{m.title}</strong> <span className="subtle">Level {m.level} · {hoursText(m.hours)} · reached {formatDate(m.reachedAt)}</span></p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="card" aria-labelledby="certs-heading">
                <div className="card-header">
                  <h2 id="certs-heading">Certificates</h2>
                  <Link to="/volunteering">Ask for one</Link>
                </div>
                {c.certificates.length === 0
                  ? <p className="muted empty-line">Once you reach a milestone you can ask HR for its certificate from Volunteering.</p>
                  : (
                    <ul className="plain-list">
                      {c.certificates.map((x, n) => (
                        <li key={n}><strong>{x.title}</strong> <span className="subtle">Level {x.level} · {humanize(x.status)} · {x.dispatchedAt ? `sent ${formatDate(x.dispatchedAt)}` : `asked ${formatDate(x.requestedAt)}`}</span></li>
                      ))}
                    </ul>
                  )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-n">{value}</span>
    </div>
  );
}
