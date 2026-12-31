import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { rpc, humanize, useLoad, formatDate } from '../lib/data';
import { formatDateTime, tierLabel } from '../lib/labels';
import { DataTable, PageHeader, PageTabs, useTab } from '../components/Ui';
import { useCanHostJointOnboarding, useCanSeeDashboard, useCanSeeOperations } from '../lib/access';
import { OperationsPage } from './Operations';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';

/* The organisation at a glance, for department managers and everyone above them. Every
   number comes from api.organisation_dashboard(): counts only, so it names no member. */

type Dept = {
  departmentId: string; name: string; divisionId: string; divisionName: string; mine: boolean;
  members: number; openWork: number; overdue: number; awaitingReview: number; hoursLast30Days: number;
  upcomingDrives: number; requestsWaiting: number; awayToday: number;
};
type Snapshot = {
  generatedAt: string;
  people: {
    activeMembers: number; joinedLast30Days: number; openInvitations: number; byTier: Record<string, number>;
    onboarding: { notStarted: number; inProgress: number; awaitingReview: number; completed: number };
    awayToday: number; introFinished: number;
  };
  work: { open: number; awaitingReview: number; changesRequested: number; overdue: number; dueThisWeek: number; urgent: number; approvedLast30Days: number };
  volunteering: { hoursApprovedLast30Days: number; hoursApprovedThisYear: number; entriesAwaitingReview: number; reviewsOverdue: number };
  drives: { upcomingCount: number; next: { driveId: string; title: string; departmentId: string | null; location: string | null; startsAt: string; capacity: number | null; going: number }[] };
  requests: { open: number; awaitingReply: number; replyOverdue: number; deliveredLast30Days: number };
  issues: { open: number; byLevel: Record<string, number>; settledLast30Days: number };
  campaigns: { byStatus: Record<string, number>; live: { campaignId: string; title: string; status: string; stage: string | null; targetDate: string | null }[] };
  departments: Dept[];
};

const hours = (n: number) => `${Math.round(Number(n) * 10) / 10}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const LEVELS: Record<string, string> = { department: 'department', operations: 'Operations', board: 'the board' };

function Stat({ label, n, hint, alert }: { label: string; n: number | string; hint: string; alert?: boolean }) {
  return (
    <div className={`stat${alert ? ' is-alert' : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-n">{n}</span>
      <span className="stat-hint">{hint}</span>
    </div>
  );
}

/**
 * The organisation page: Overview (counts for every department) and Delivery (Operations' snapshot and
 * follow-up lists, folded in by the owner on 12 Dec 2026). Each tab shows to those who could open it before.
 */
export function DashboardPage() {
  const overview = useCanSeeDashboard();
  const delivery = useCanSeeOperations();
  const tabs = [...(overview ? [{ value: 'overview', label: 'Overview' }] : []), ...(delivery ? [{ value: 'operations', label: 'Delivery and follow-up' }] : [])];
  const tab = useTab(tabs);
  const switcher = <PageTabs tabs={tabs} />;
  return tab === 'operations' ? <OperationsPage tabs={switcher} /> : <Overview tabs={switcher} />;
}

function Overview({ tabs }: { tabs: ReactNode }) {
  const joint = useCanHostJointOnboarding();
  const { data, error, loading, reload } = useLoad<Snapshot>(() => rpc<Snapshot>('organisation_dashboard'), []);
  const departmentNames = new Map((data?.departments ?? []).map((d) => [d.departmentId, d.name]));

  return (
    <div className="page box dashboard">
      <PageHeader title="Dashboard"
        lead="Every department in numbers: people, work, volunteering, drives, requests and campaigns. It names nobody; open a department's own pages to follow something up."
        action={joint ? <Link className="btn btn-secondary" to="/joint-onboarding">Start joint onboarding</Link> : undefined} />
      {tabs}
      {error && !data ? <ErrorState message={error} onRetry={() => void reload()} />
        : loading && !data ? <PageBones label="Loading the dashboard" />
        : data && (
        <>
          {/* Only what someone has to act on (page-weight pass, 12 Dec 2026); the rest is in the cards below. */}
          <section className="stats" aria-label="Needs action">
            <Stat label="Overdue" n={data.work.overdue} alert={data.work.overdue > 0}
              hint={data.work.overdue ? 'Past their deadline' : 'Nothing past its deadline'} />
            <Stat label="Waiting for review" n={data.work.awaitingReview + data.volunteering.entriesAwaitingReview}
              hint={`${plural(data.work.awaitingReview, 'task')} · ${plural(data.volunteering.entriesAwaitingReview, 'hours entry', 'hours entries')}`}
              alert={data.volunteering.reviewsOverdue > 0} />
            <Stat label="Requests open" n={data.requests.open} alert={data.requests.replyOverdue > 0}
              hint={data.requests.replyOverdue ? `${data.requests.replyOverdue} past their reply date` : `${data.requests.awaitingReply} waiting for a reply`} />
          </section>

          <div className="dash-charts">
            <OnTime open={data.work.open} overdue={data.work.overdue} />
            <DeptBars departments={data.departments} />
          </div>

          <section className="card" aria-labelledby="dash-departments">
            <div className="card-header">
              <h2 id="dash-departments">By department</h2>
              <span className="subtle">Yours are marked</span>
            </div>
            <DataTable caption="Every active department" empty="There are no active departments yet."
              headers={['Department', 'Division', 'Members', 'Open', 'Overdue', 'Review', 'Hours (30 days)', 'Drives', 'Requests', 'Away']}
              rows={data.departments.map((d) => [
                <span className="dash-dept">{d.name}{d.mine && <span className="status-pill">Yours</span>}</span>,
                d.divisionName,
                <span className="num">{d.members}</span>,
                <span className="num">{d.openWork}</span>,
                <span className={`num${d.overdue ? ' flag-overdue' : ''}`}>{d.overdue}</span>,
                <span className="num">{d.awaitingReview}</span>,
                <span className="num">{hours(d.hoursLast30Days)}</span>,
                <span className="num">{d.upcomingDrives}</span>,
                <span className="num">{d.requestsWaiting}</span>,
                <span className="num">{d.awayToday}</span>
              ])} />
          </section>

          <div className="dash-grid">
            <section className="card" aria-labelledby="dash-drives">
              <div className="card-header"><h2 id="dash-drives">Next drives</h2><span className="subtle">{plural(data.drives.upcomingCount, 'drive')} coming up</span></div>
              {data.drives.next.length === 0 ? <EmptyState title="No drives coming up">Drives appear here when a department opens one.</EmptyState> : (
                <ul className="item-list">
                  {data.drives.next.map((d) => (
                    <li key={d.driveId} className="item">
                      <div className="item-head"><h3>{d.title}</h3><span className="subtle">{formatDateTime(d.startsAt)}</span></div>
                      {d.capacity ? <span className="drive-cap" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, d.going / d.capacity)})` }} /></span> : null}
                      <p className="subtle">
                        {[d.departmentId ? departmentNames.get(d.departmentId) ?? humanize(d.departmentId) : null, d.location,
                          d.capacity ? `${d.going} of ${d.capacity} going` : `${d.going} going`].filter(Boolean).join(' · ')}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card" aria-labelledby="dash-campaigns">
              <div className="card-header"><h2 id="dash-campaigns">Campaigns</h2>
                <span className="subtle">{Object.entries(data.campaigns.byStatus).map(([s, k]) => `${k} ${humanize(s).toLowerCase()}`).join(' · ') || 'None yet'}</span></div>
              {data.campaigns.live.length === 0 ? <EmptyState title="No live campaigns">Campaigns being planned, running or on hold appear here.</EmptyState> : (
                <ul className="item-list">
                  {data.campaigns.live.map((c) => (
                    <li key={c.campaignId} className="item">
                      <div className="item-head"><h3>{c.title}</h3><span className="status-pill">{humanize(c.status)}</span></div>
                      <p className="subtle">{[c.stage ? humanize(c.stage) : null, c.targetDate ? `Target ${formatDate(c.targetDate)}` : 'No target date'].filter(Boolean).join(' · ')}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card" aria-labelledby="dash-people">
              <div className="card-header"><h2 id="dash-people">People</h2><span className="subtle">{data.people.activeMembers} active</span></div>
              <dl className="dash-facts">
                <div><dt>Joined in the last 30 days</dt><dd className="num">{data.people.joinedLast30Days}</dd></div>
                <div><dt>Invitations open</dt><dd className="num">{data.people.openInvitations}</dd></div>
                <div><dt>Away today, on approved leave</dt><dd className="num">{data.people.awayToday}</dd></div>
                {Object.entries(data.people.byTier).sort().map(([t, k]) => (
                  <div key={t}><dt>{t === 'appointed' ? 'Appointed roles' : tierLabel(t)}</dt><dd className="num">{k}</dd></div>
                ))}
                <div><dt>Induction not started</dt><dd className="num">{data.people.onboarding.notStarted}</dd></div>
                <div><dt>Induction in progress</dt><dd className="num">{data.people.onboarding.inProgress}</dd></div>
                <div><dt>Induction waiting for sign-off</dt><dd className="num">{data.people.onboarding.awaitingReview}</dd></div>
                <div><dt>Finished the portal intro</dt><dd className="num">{data.people.introFinished}</dd></div>
              </dl>
            </section>

            <section className="card" aria-labelledby="dash-delivered">
              <div className="card-header"><h2 id="dash-delivered">Work and hours</h2></div>
              <dl className="dash-facts">
                <div><dt>Open work (now)</dt><dd className="num">{data.work.open}</dd></div>
                <div><dt>Due this week · high priority (now)</dt><dd className="num">{data.work.dueThisWeek} · {data.work.urgent}</dd></div>
                <div><dt>Issues open (now)</dt><dd className="num">{data.issues.open}</dd></div>
                {Object.entries(data.issues.byLevel).map(([l, k]) => <div key={l}><dt>With {LEVELS[l] ?? humanize(l)}</dt><dd className="num">{k}</dd></div>)}
                <div><dt>Hours approved, last 30 days</dt><dd className="num">{hours(data.volunteering.hoursApprovedLast30Days)}</dd></div>
                <div><dt>Hours approved this year</dt><dd className="num">{hours(data.volunteering.hoursApprovedThisYear)}</dd></div>
                <div><dt>Tasks approved, last 30 days</dt><dd className="num">{data.work.approvedLast30Days}</dd></div>
                <div><dt>Requests delivered, last 30 days</dt><dd className="num">{data.requests.deliveredLast30Days}</dd></div>
                <div><dt>Issues settled, last 30 days</dt><dd className="num">{data.issues.settledLast30Days}</dd></div>
                <div><dt>Tasks sent back for changes (now)</dt><dd className="num">{data.work.changesRequested}</dd></div>
                <div><dt>Hours reviews past due (now)</dt><dd className={`num${data.volunteering.reviewsOverdue ? ' flag-overdue' : ''}`}>{data.volunteering.reviewsOverdue}</dd></div>
              </dl>
            </section>
          </div>
          <p className="subtle">Practice work is left out. Updated {formatDateTime(data.generatedAt)}.</p>
        </>
      )}
    </div>
  );
}

/** Open work that is not past its deadline, as a ring. */
function OnTime({ open, overdue }: { open: number; overdue: number }) {
  const onTime = Math.max(0, open - overdue);
  const pct = open ? Math.round((onTime / open) * 100) : 100;
  return (
    <section className="lid lid--navy dash-ontime" aria-labelledby="dash-ontime">
      <h2 id="dash-ontime">Work on time</h2>
      <div className="ring" style={{ '--p': `${pct * 3.6}deg` } as CSSProperties} role="img" aria-label={`${pct}% of open work is on time: ${onTime} on time, ${overdue} overdue`}>
        <div><b>{pct}%</b><small>on time</small></div>
      </div>
      <p className="ring-key"><span className="k-ok">{onTime} on time</span><span className="k-late">{overdue} overdue</span></p>
    </section>
  );
}

/** Each department's open work as a bar: overdue, waiting for review, the rest. */
function DeptBars({ departments }: { departments: Dept[] }) {
  const rows = departments.filter((d) => d.openWork > 0).sort((a, b) => b.openWork - a.openWork);
  const max = Math.max(1, ...rows.map((d) => d.openWork));
  return (
    <section className="lid lid--navy dash-bars" aria-labelledby="dash-bars">
      <h2 id="dash-bars">Open work by department</h2>
      {rows.length === 0 ? <p className="subtle">No open work anywhere.</p> : (
        <ul>
          {rows.map((d) => {
            const late = Math.min(d.overdue, d.openWork); const review = Math.min(d.awaitingReview, d.openWork - late); const rest = d.openWork - late - review;
            return (
              <li key={d.departmentId}>
                <span className="db-name">{d.name}</span>
                <span className="db-bar" style={{ width: `${(d.openWork / max) * 100}%` }} aria-hidden="true">
                  {late > 0 && <i className="b-late" style={{ flexGrow: late }} />}{review > 0 && <i className="b-review" style={{ flexGrow: review }} />}{rest > 0 && <i className="b-open" style={{ flexGrow: rest }} />}
                </span>
                <span className="db-n">{d.openWork}<span className="visually-hidden"> open: {late} overdue, {review} waiting for review</span></span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="ring-key"><span className="k-late">Overdue</span><span className="k-review">Waiting for review</span><span className="k-rest">Other open work</span></p>
    </section>
  );
}
