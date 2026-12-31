import { useState } from 'react';
import { useDraft } from '../lib/draft';
import { supabase } from '../lib/supabase';
import { formatDate, rows, rpc, useAction, useLoad } from '../lib/data';
import { useProfile } from '../lib/session';
import { groupDepartments, inGroup, useIsPlacesBoard } from '../lib/access';
import { roleLabel } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import {
  KIND_LABELS, METRICS, deadline, formatMetric, isTrial, istToday, kpiMonths, metricLabel, monthName, nextMonth, reviewOpen,
  setLocked, thresholdText, type KpiKind
} from '../lib/kpis';
import { Field, Notice, PageHeader, Status, ViewSwitch } from '../components/Ui';
import { CityPipeline } from '../components/CityPipeline';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones, SkeletonList } from '../components/Skeleton';
import { Drawer } from '../components/Drawer';
import { DriveLink } from '../components/DriveLink';
import { ReportTrends } from '../components/ReportTrends';

/**
 * Reports (Feature F, docs/departments/monthly-reports.md): each appointed member's KPIs for the
 * month, the month-end review of the people they review, the department monthly reports, and
 * the standing KPIs HR proposes and the Council approves. Members never see each other's KPIs:
 * the server returns only your own and those you review.
 */

type Item = {
  item_id: string; member_id: string; display_name: string; role_code: string; department_id: string | null; kpi_id: string | null;
  title: string; target: string; kind: KpiKind; metric_code: string | null; comparator: string | null; threshold: number | null;
  live_value: number | null; suggested: 'met' | 'missed' | null; holder_done_at: string | null; holder_link: string | null;
  holder_note: string | null; mark: 'met' | 'missed' | null; mark_reason: string | null; marked_at: string | null;
  fix_text: string | null; fix_due: string | null; fix_assignment_id: string | null; is_mine: boolean; can_mark: boolean; locked: boolean;
};
type Report = {
  report_id: string; department_id: string; period: string; author_member_id: string; author_name: string; author_role: string;
  numbers: Record<string, number | null>; kpis: { itemId: string; title: string; kind: KpiKind; value: number | null; done: boolean; note: string | null }[];
  issues_line: string; focus: string; due_on: string; sent_at: string; reviewed_at: string | null; reviewer_name: string | null;
  review_note: string | null; is_mine: boolean; can_review: boolean;
};
type Def = {
  kpi_id: string; holder_role: string; department_id: string | null; title: string; target: string; kind: KpiKind;
  metric_code: string | null; comparator: string | null; threshold: number | null; status: string; proposed_by_member_id: string;
  proposed_at: string; decision_note: string | null;
};
type Reviewee = { member_id: string; display_name: string; role_code: string; department_id: string | null };
type View = 'mine' | 'review' | 'reports' | 'trends' | 'standing';

/** The numbers shown at the top of a report: the rest are in the frozen block. */
const REPORT_HEADLINE = ['tasks_assigned', 'tasks_approved', 'tasks_overdue', 'reviews_48h_pct', 'hours_approved',
  'issues_first_response_24h_pct', 'requests_answered_1wd_pct', 'drives_held'];

export function ReportsPage() {
  const profile = useProfile();
  const { byId } = useDepartments();
  const placesBoard = useIsPlacesBoard();
  const months = kpiMonths();
  const [period, setPeriod] = useState(months.cur);
  const [view, setView] = useState<View>('mine');
  const [marking, setMarking] = useState<Item | null>(null);
  const me = profile.member.memberId;
  const isHr = profile.roles.some((r) => r.roleCode === 'hr_admin');
  const isBoard = inGroup(profile, 'board');
  const headOf = groupDepartments(profile, 'department_head');

  const board = useLoad(async () => {
    // Opening is the 1st step of the month: it copies the standing KPIs in (safe to repeat).
    if (period === months.cur || period === months.next) await rpc('open_my_kpis', { p_period: period }).catch(() => undefined);
    return rpc<Item[]>('kpi_board', { p_period: period });
  }, [period]);
  const reviewees = useLoad(() => rpc<Reviewee[]>('kpi_reviewees'), []);
  const reports = useLoad(() => rpc<Report[]>('monthly_reports_list', { p_period: period }), [period]);
  // Every month's reports the person may read, for the charts across months (loaded on first look).
  const history = useLoad(() => (view === 'trends' ? rpc<Report[]>('monthly_reports_list', { p_period: null }) : Promise.resolve(null)), [view === 'trends']);
  const defs = useLoad(() => rows<Def>(supabase.from('kpi_definitions').select('*').order('proposed_at', { ascending: false })), []);
  const action = useAction(async () => { await Promise.all([board.reload(), reports.reload(), defs.reload()]); });

  const items = board.data ?? [];
  const mine = items.filter((i) => i.is_mine);
  const theirs = items.filter((i) => !i.is_mine);
  const people = reviewees.data ?? [];
  const views: { value: View; label: string }[] = [
    { value: 'mine', label: 'My KPIs' },
    ...(people.length > 0 || theirs.length > 0 ? [{ value: 'review' as View, label: `To review${theirs.some((i) => i.can_mark) ? ` (${theirs.filter((i) => i.can_mark).length})` : ''}` }] : []),
    { value: 'reports', label: 'Reports' },
    { value: 'trends', label: 'Trends' },
    ...(isHr || isBoard ? [{ value: 'standing' as View, label: 'Standing KPIs' }] : [])
  ];
  const deptName = (id: string | null) => (id ? departmentName(byId, id) : 'Organisation');

  return (
    <div className="page page-wide reports">
      <PageHeader title="Reports"
        lead="Your KPIs for the month with the numbers filled in, the month-end review of the people you review, and each department's monthly report." />

      <div className="reports-bar">
        <ViewSwitch label="Month" value={period} onChange={setPeriod} options={[
          { value: months.prev, label: monthName(months.prev) }, { value: months.cur, label: monthName(months.cur) },
          { value: months.next, label: monthName(months.next) }]} />
        <ViewSwitch label="Section" value={view} onChange={setView} options={views} />
      </div>

      <MonthLine period={period} />
      <Notice notice={action.notice} />

      {view === 'mine' && (
        board.error && !board.data ? <ErrorState message={board.error} onRetry={() => void board.reload()} />
        : board.loading && !board.data ? <PageBones label="Loading your KPIs" />
        : mine.length === 0
          ? <EmptyState title="No KPIs for this month">Your KPIs appear here once HR's standing KPIs for your role are approved, or your reviewer adds one for this month.</EmptyState>
          : <><KpiSummary items={mine} period={period} /><section className="kpi-grid" aria-label={`Your KPIs for ${monthName(period)}`}>
              {mine.map((i) => <KpiTile key={i.item_id} item={i} deptName={deptName}><HolderForm item={i} action={action} /></KpiTile>)}
            </section></>
      )}

      {view === 'review' && (
        <>
          {theirs.length === 0
            ? <EmptyState title="Nothing to review this month">The KPIs of the people you review show here once their month opens.</EmptyState>
            : groupBy(theirs, (i) => `${i.member_id}|${i.role_code}|${i.department_id ?? ''}`).map(([key, list]) => (
                <section key={key} className="card" aria-label={`${list[0].display_name}, ${roleLabel(list[0].role_code)}`}>
                  <div className="card-header">
                    <h2>{list[0].display_name}</h2>
                    <span className="subtle">{roleLabel(list[0].role_code)} · {deptName(list[0].department_id)}</span>
                  </div>
                  <div className="kpi-grid">
                    {list.map((i) => (
                      <KpiTile key={i.item_id} item={i} deptName={deptName}>
                        {i.can_mark && <button type="button" className="btn btn-secondary" onClick={() => setMarking(i)}>Mark Met or Missed</button>}
                        {!i.can_mark && !i.mark && i.kind !== 'tracked' && <p className="subtle">The review opens in the last week of the month.</p>}
                        {!i.kpi_id && !i.locked && <RemoveMonthKpi item={i} action={action} />}
                      </KpiTile>
                    ))}
                  </div>
                </section>
              ))}
          {people.length > 0 && period !== months.prev && !setLocked(period) && <AddMonthKpi people={people} period={period} action={action} deptName={deptName} />}
        </>
      )}

      {view === 'reports' && placesBoard && period <= months.cur && <CityPipeline period={period} />}
      {view === 'reports' && (
        <>
          {headOf.map((d) => {
            const sent = (reports.data ?? []).some((r) => r.department_id === d);
            if (sent || period > months.cur || !reviewOpen(period)) return null;
            return <SendReport key={d} department={d} name={deptName(d)} period={period} action={action} />;
          })}
          {reports.error && !reports.data ? <ErrorState message={reports.error} onRetry={() => void reports.reload()} />
            : reports.loading && !reports.data ? <SkeletonList label="Loading reports" />
            : (reports.data ?? []).length === 0
              ? <EmptyState title={`No reports for ${monthName(period)} yet`}>Department heads send the month's report by the 3rd of the next month ({formatDate(deadline(nextMonth(period), 3))}).</EmptyState>
              : (reports.data ?? []).map((r) => <ReportCard key={r.report_id} report={r} name={deptName(r.department_id)} action={action} />)}
        </>
      )}

      {view === 'trends' && (
        history.error && !history.data ? <ErrorState message={history.error} onRetry={() => void history.reload()} />
        : !history.data ? <SkeletonList label="Loading the months" />
        : <ReportTrends reports={history.data} codes={REPORT_HEADLINE} deptName={deptName} />
      )}

      {view === 'standing' && (
        <StandingKpis defs={defs.data ?? []} loading={defs.loading && !defs.data} me={me} isHr={isHr} isBoard={isBoard}
          action={action} deptName={deptName} />
      )}

      {marking && (
        <Drawer label={`Mark ${marking.title}`} onClose={() => setMarking(null)}>
          <MarkForm item={marking} period={period} people={people} action={action} onDone={() => setMarking(null)} />
        </Drawer>
      )}
    </div>
  );
}

function groupBy<T>(list: T[], key: (t: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const t of list) map.set(key(t), [...(map.get(key(t)) ?? []), t]);
  return [...map.entries()];
}

/** Where the month stands in the chain: opens on the 1st, locks after the 5th, reviewed in the last week. */
function MonthLine({ period }: { period: string }) {
  const locked = setLocked(period);
  const open = reviewOpen(period);
  return (
    <p className="month-line">
      {isTrial(period) && <span className="badge-soft">Trial month: nothing counts</span>}
      <span>{locked ? 'Set locked' : `KPIs can be added until ${formatDate(deadline(period, 5))}`}</span>
      <span>{open ? 'Month-end review open' : 'Review opens in the last week'}</span>
      <span>Report due {formatDate(deadline(nextMonth(period), 3))}</span>
    </p>
  );
}

function KpiTile({ item: i, deptName, children }: { item: Item; deptName: (id: string | null) => string; children?: React.ReactNode }) {
  const value = i.metric_code ? formatMetric(i.metric_code, i.live_value) : i.holder_done_at ? 'Done' : 'Not done';
  return (
    <article className={`kpi-tile${i.mark ? ` is-${i.mark}` : ''}`}>
      <div className="kpi-head">
        <span className="kpi-kind">{KIND_LABELS[i.kind]}{i.kpi_id ? '' : ' · this month only'}</span>
        {i.mark ? <Status value={i.mark === 'met' ? 'completed' : 'overdue'} /> : null}
      </div>
      <h3>{i.title}</h3>
      <p className="muted">{i.target}{i.is_mine ? '' : ` · ${deptName(i.department_id)}`}</p>
      <p className="kpi-value">
        <span className="kpi-n">{value}</span>
        {i.metric_code && <span className="subtle">{metricLabel(i.metric_code)} {thresholdText(i.metric_code, i.comparator, i.threshold)}</span>}
      </p>
      {i.metric_code && i.live_value != null && i.threshold != null && <GoalMeter value={i.live_value} goal={i.threshold} good={i.suggested} />}
      {i.suggested && !i.mark && i.kind !== 'tracked' && <p className="subtle">Portal suggests: <strong>{i.suggested === 'met' ? 'Met' : 'Missed'}</strong></p>}
      {i.holder_note && <p className="kpi-note">“{i.holder_note}”</p>}
      {i.holder_link && <p><DriveLink url={i.holder_link} label="Evidence link" canEdit={i.is_mine} /></p>}
      {i.mark && (
        <p className="kpi-mark">
          <strong>{i.mark === 'met' ? 'Met' : 'Missed'}:</strong> {i.mark_reason}
          {i.fix_text && <><br /><span className="subtle">Fix by {formatDate(i.fix_due)}: {i.fix_text}{i.fix_assignment_id ? ' (a task was assigned)' : ''}</span></>}
        </p>
      )}
      {children}
    </article>
  );
}

function HolderForm({ item, action }: { item: Item; action: ReturnType<typeof useAction> }) {
  const [done, setDone] = useState(Boolean(item.holder_done_at));
  const [link, setLink] = useState(item.holder_link ?? '');
  const [note, setNote] = useState(item.holder_note ?? '');
  if (item.mark) return null;
  return (
    <form className="form kpi-form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('update_my_kpi', { p_item_id: item.item_id, p_done: done, p_link: link || null, p_note: note || null }), 'Saved.');
    }}>
      {item.kind === 'checked' && (
        <>
          <label className="check-row"><input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /><span>Done</span></label>
          <Field label="Link (optional)"><input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></Field>
        </>
      )}
      <Field label="One line for your reviewer (optional)"><input type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
      <button type="submit" className="btn btn-secondary" disabled={action.busy}>Save</button>
    </form>
  );
}

function MarkForm({ item, period, people, action, onDone }: {
  item: Item; period: string; people: Reviewee[]; action: ReturnType<typeof useAction>; onDone: () => void;
}) {
  // A fix is due next month, and never in the past (same rule as api.mark_kpi).
  const today = istToday();
  const minDue = today > nextMonth(period) ? today : nextMonth(period);
  const [mark, setMark] = useState<'met' | 'missed'>(item.suggested ?? 'met');
  const [reason, setReason] = useState('');
  const [fix, setFix] = useState('');
  const owners = [{ member_id: item.member_id, display_name: item.display_name },
    ...people.filter((p) => p.member_id !== item.member_id).map((p) => ({ member_id: p.member_id, display_name: p.display_name }))]
    .filter((p, n, all) => all.findIndex((q) => q.member_id === p.member_id) === n);
  const [owner, setOwner] = useState(item.member_id);
  const [due, setDue] = useState(minDue);
  const override = item.suggested && item.suggested !== mark;
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      const ok = await action.run(() => rpc('mark_kpi', {
        p_item_id: item.item_id, p_mark: mark, p_reason: reason,
        p_fix: mark === 'missed' ? fix : null, p_fix_owner: mark === 'missed' ? owner : null, p_fix_due: mark === 'missed' ? due : null
      }), mark === 'met' ? 'Marked Met.' : 'Marked Missed; the fix is now a task.');
      if (ok) onDone();
    }}>
      <h2>{item.title}</h2>
      <p className="muted">{item.display_name} · {item.target}</p>
      <p>
        {item.metric_code ? <>Number: <strong>{formatMetric(item.metric_code, item.live_value)}</strong> {thresholdText(item.metric_code, item.comparator, item.threshold)}. </>
          : <>{item.holder_done_at ? 'Ticked done by the holder. ' : 'Not ticked by the holder. '}</>}
        {item.suggested && <>The portal suggests <strong>{item.suggested === 'met' ? 'Met' : 'Missed'}</strong>.</>}
      </p>
      <fieldset className="checkbox-group">
        <legend>Mark</legend>
        {(['met', 'missed'] as const).map((m) => (
          <label key={m} className="check-row">
            <input type="radio" name="mark" checked={mark === m} onChange={() => setMark(m)} /><span>{m === 'met' ? 'Met' : 'Missed'}</span>
          </label>
        ))}
      </fieldset>
      <Field label={override ? 'Why you differ from the suggestion' : 'One-line reason'}>
        <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={4} maxLength={300} required />
      </Field>
      {mark === 'missed' && (
        <>
          <Field label="The fix"><input type="text" value={fix} onChange={(e) => setFix(e.target.value)} minLength={4} maxLength={300} required /></Field>
          <div className="form-row">
            <Field label="Owner">
              <select value={owner} onChange={(e) => setOwner(e.target.value)}>
                {owners.map((o) => <option key={o.member_id} value={o.member_id}>{o.display_name}</option>)}
              </select>
            </Field>
            <Field label="Fix by"><input type="date" value={due} min={minDue} onChange={(e) => setDue(e.target.value)} required /></Field>
          </div>
          <p className="subtle">The fix becomes a task for its owner, due on this date.</p>
        </>
      )}
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Save the mark</button>
        <button type="button" className="btn btn-secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function ShapeFields({ kind, setKind, metric, setMetric, comparator, setComparator, threshold, setThreshold }: {
  kind: KpiKind; setKind: (k: KpiKind) => void; metric: string; setMetric: (m: string) => void;
  comparator: string; setComparator: (c: string) => void; threshold: string; setThreshold: (t: string) => void;
}) {
  return (
    <div className="form-row">
      <Field label="Kind">
        <select value={kind} onChange={(e) => setKind(e.target.value as KpiKind)}>
          {(Object.keys(KIND_LABELS) as KpiKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
        </select>
      </Field>
      {kind !== 'checked' && (
        <Field label="Number">
          <select value={metric} onChange={(e) => setMetric(e.target.value)} required>
            <option value="">Choose…</option>
            {Object.entries(METRICS).map(([code, m]) => <option key={code} value={code}>{m.label}</option>)}
          </select>
        </Field>
      )}
      {kind === 'counted' && (
        <>
          <Field label="Rule">
            <select value={comparator} onChange={(e) => setComparator(e.target.value)}>
              <option value=">=">At least</option><option value="<=">At most</option>
            </select>
          </Field>
          <Field label="Target number"><input type="number" step="0.1" value={threshold} onChange={(e) => setThreshold(e.target.value)} required /></Field>
        </>
      )}
    </div>
  );
}

function shapeParams(kind: KpiKind, metric: string, comparator: string, threshold: string) {
  return {
    p_metric_code: kind === 'checked' ? null : metric || null,
    p_comparator: kind === 'counted' ? comparator : null,
    p_threshold: kind === 'counted' && threshold !== '' ? Number(threshold) : null
  };
}

function AddMonthKpi({ people, period, action, deptName }: {
  people: Reviewee[]; period: string; action: ReturnType<typeof useAction>; deptName: (id: string | null) => string;
}) {
  const [who, setWho] = useState('');
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<KpiKind>('checked');
  const [metric, setMetric] = useState('');
  const [comparator, setComparator] = useState('>=');
  const [threshold, setThreshold] = useState('');
  const person = people.find((p) => `${p.member_id}|${p.role_code}|${p.department_id ?? ''}` === who);
  return (
    <section className="card" aria-labelledby="add-month-kpi">
      <h2 id="add-month-kpi">Add a KPI for {monthName(period)} only</h2>
      <p className="muted">For one person, this month. It can be removed until the set locks on the 5th.</p>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        if (!person) return;
        const ok = await action.run(() => rpc('add_month_kpi', {
          p_member_id: person.member_id, p_role_code: person.role_code, p_department_id: person.department_id, p_period: period,
          p_title: title, p_target: target, p_kind: kind, ...shapeParams(kind, metric, comparator, threshold)
        }), 'KPI added.');
        if (ok) { setTitle(''); setTarget(''); setThreshold(''); }
      }}>
        <Field label="For">
          <select value={who} onChange={(e) => setWho(e.target.value)} required>
            <option value="">Choose…</option>
            {people.map((p) => {
              const k = `${p.member_id}|${p.role_code}|${p.department_id ?? ''}`;
              return <option key={k} value={k}>{p.display_name} · {roleLabel(p.role_code)}{p.department_id ? ` · ${deptName(p.department_id)}` : ''}</option>;
            })}
          </select>
        </Field>
        <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={160} required /></Field>
        <Field label="Target, in plain words"><input type="text" value={target} onChange={(e) => setTarget(e.target.value)} minLength={4} maxLength={300} required /></Field>
        <ShapeFields {...{ kind, setKind, metric, setMetric, comparator, setComparator, threshold, setThreshold }} />
        <button type="submit" className="btn btn-secondary" disabled={action.busy || !person}>Add KPI</button>
      </form>
    </section>
  );
}

function RemoveMonthKpi({ item, action }: { item: Item; action: ReturnType<typeof useAction> }) {
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn btn-text" onClick={() => setOpen(true)}>Remove</button>;
  return (
    <form className="form kpi-form" onSubmit={(e) => {
      e.preventDefault();
      void action.run(() => rpc('remove_month_kpi', { p_item_id: item.item_id, p_reason: reason }), 'KPI removed.');
    }}>
      <Field label="Why remove it"><input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={4} maxLength={300} required /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-secondary" disabled={action.busy}>Remove KPI</button>
        <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Keep it</button>
      </div>
    </form>
  );
}

function SendReport({ department, name, period, action }: { department: string; name: string; period: string; action: ReturnType<typeof useAction> }) {
  const numbers = useLoad(() => rpc<Record<string, number | null>>('department_numbers', { p_department_id: department, p_period: period }), [department, period]);
  const me = useProfile().member.memberId;
  const [issues, setIssues, clearIssues] = useDraft(`${me}.report.${department}.${period}.issues`, '');
  const [focus, setFocus, clearFocus] = useDraft(`${me}.report.${department}.${period}.focus`, '');
  return (
    <section className="card highlight" aria-labelledby={`send-${department}`}>
      <div className="card-header">
        <h2 id={`send-${department}`}>{name}: report for {monthName(period)}</h2>
        <span className="subtle">Due {formatDate(deadline(nextMonth(period), 3))}</span>
      </div>
      <p className="muted">The numbers are filled in and frozen when you send. Your KPI lines go with them.</p>
      {numbers.data && <Numbers numbers={numbers.data} />}
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        void action.run(() => rpc('send_monthly_report', { p_department_id: department, p_period: period, p_issues_line: issues, p_focus: focus }),
          'Report sent.').then((ok) => { if (ok) { clearIssues(); clearFocus(); } });
      }}>
        <Field label="One line on open issues"><input type="text" value={issues} onChange={(e) => setIssues(e.target.value)} minLength={4} maxLength={300} required /></Field>
        <Field label="Next month's focus"><textarea value={focus} onChange={(e) => setFocus(e.target.value)} rows={3} minLength={4} maxLength={600} required /></Field>
        <button type="submit" className="btn btn-primary" disabled={action.busy}>Send report</button>
      </form>
    </section>
  );
}

/**
 * PDF export without a library: the browser's own print dialog, which every phone and laptop can
 * save as a PDF. Only this report prints (print CSS in app.css, html[data-print-report]), with every
 * number, and the page title becomes the file name.
 */
function printReport(id: string, title: string) {
  const root = document.documentElement, card = document.querySelector(`[data-report="${id}"]`);
  if (!card) return;
  const before = document.title;
  root.setAttribute('data-print-report', ''); card.classList.add('is-printing'); document.title = title;
  const done = () => { root.removeAttribute('data-print-report'); card.classList.remove('is-printing'); document.title = before; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

function Numbers({ numbers, all = false }: { numbers: Record<string, number | null>; all?: boolean }) {
  const codes = all ? Object.keys(METRICS) : REPORT_HEADLINE;
  return (
    <dl className="kpi-numbers">
      {codes.map((c) => (
        <div key={c}><dt>{metricLabel(c)}</dt><dd>{formatMetric(c, numbers[c])}</dd></div>
      ))}
    </dl>
  );
}

function ReportCard({ report: r, name, action }: { report: Report; name: string; action: ReturnType<typeof useAction> }) {
  const [note, setNote] = useState('');
  const [more, setMore] = useState(false);
  const late = r.sent_at.slice(0, 10) > r.due_on;
  return (
    <section className="card report-card" data-report={r.report_id} aria-label={`${name} report, ${monthName(r.period)}`}>
      <div className="card-header">
        <h2>{name}<span className="print-only"> · {monthName(r.period)} report</span></h2>
        {r.reviewed_at ? <Status value="completed" /> : <Status value="pending_review" />}
        <button type="button" className="btn btn-text report-pdf" onClick={() => printReport(r.report_id, `${name} report, ${monthName(r.period)}`)}>Save as PDF</button>
      </div>
      <p className="subtle">
        Sent {formatDate(r.sent_at)} by {r.author_name} ({roleLabel(r.author_role)}){late ? ' · late' : ' · on time'}
      </p>
      <div className="screen-only">
        <Numbers numbers={r.numbers} all={more} />
        <button type="button" className="btn btn-text" onClick={() => setMore((m) => !m)}>{more ? 'Fewer numbers' : 'Every number'}</button>
      </div>
      <div className="print-only"><Numbers numbers={r.numbers} all /></div>
      {r.kpis.length > 0 && (
        <ul className="report-kpis">
          {r.kpis.map((k) => (
            <li key={k.itemId}><strong>{k.title}</strong>{k.kind === 'checked' ? (k.done ? ': done' : ': not done') : ''}{k.note ? ` · ${k.note}` : ''}</li>
          ))}
        </ul>
      )}
      <p><strong>Open issues:</strong> {r.issues_line}</p>
      <p><strong>Next month:</strong> {r.focus}</p>
      {r.reviewed_at && <p className="kpi-mark"><strong>Review by {r.reviewer_name}:</strong> {r.review_note}</p>}
      {r.can_review && (
        <form className="form kpi-form" onSubmit={(e) => {
          e.preventDefault();
          void action.run(() => rpc('review_monthly_report', { p_report_id: r.report_id, p_note: note }), 'Review saved.');
        }}>
          <Field label="Review note"><input type="text" value={note} onChange={(e) => setNote(e.target.value)} minLength={4} maxLength={500} required /></Field>
          <button type="submit" className="btn btn-secondary" disabled={action.busy}>Send review</button>
        </form>
      )}
    </section>
  );
}

function StandingKpis({ defs, loading, me, isHr, isBoard, action, deptName }: {
  defs: Def[]; loading: boolean; me: string; isHr: boolean; isBoard: boolean; action: ReturnType<typeof useAction>;
  deptName: (id: string | null) => string;
}) {
  const [role, setRole] = useState('department_manager');
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<KpiKind>('counted');
  const [metric, setMetric] = useState('');
  const [comparator, setComparator] = useState('>=');
  const [threshold, setThreshold] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const holderRoles = ['department_manager', 'acting_manager', 'department_director', 'division_director', 'hr_admin', 'integrated_operations',
    'integrated_operations_director', 'campaigns_leadership', 'executive_council', 'managing_trustee'];
  if (loading) return <SkeletonList label="Loading standing KPIs" />;
  const shown = defs.filter((d) => d.status === 'proposed' || d.status === 'active');
  return (
    <>
      {isHr && (
        <section className="card" aria-labelledby="propose-kpi">
          <h2 id="propose-kpi">Propose a standing KPI</h2>
          <p className="muted">It is copied into every holder's month once the Council approves it.</p>
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            const ok = await action.run(() => rpc('propose_kpi', {
              p_holder_role: role, p_department_id: null, p_title: title, p_target: target, p_kind: kind,
              ...shapeParams(kind, metric, comparator, threshold)
            }), 'Sent to the Council for approval.');
            if (ok) { setTitle(''); setTarget(''); setThreshold(''); }
          }}>
            <Field label="Role">
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                {holderRoles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
              </select>
            </Field>
            <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={4} maxLength={160} required /></Field>
            <Field label="Target, in plain words"><input type="text" value={target} onChange={(e) => setTarget(e.target.value)} minLength={4} maxLength={300} required /></Field>
            <ShapeFields {...{ kind, setKind, metric, setMetric, comparator, setComparator, threshold, setThreshold }} />
            <button type="submit" className="btn btn-secondary" disabled={action.busy}>Propose</button>
          </form>
        </section>
      )}
      {shown.length === 0 ? <EmptyState title="No standing KPIs yet">HR proposes them; the Council approves them.</EmptyState> : (
        <section className="card" aria-labelledby="standing-list">
          <h2 id="standing-list">Standing KPIs</h2>
          <ul className="standing-list">
            {shown.map((d) => (
              <li key={d.kpi_id}>
                <div>
                  <strong>{d.title}</strong> <Status value={d.status === 'proposed' ? 'pending_approval' : 'active'} />
                  <p className="muted">{roleLabel(d.holder_role)}{d.department_id ? ` · ${deptName(d.department_id)}` : ''} · {d.target}
                    {d.metric_code ? ` · ${metricLabel(d.metric_code)} ${thresholdText(d.metric_code, d.comparator, d.threshold)}` : ''}</p>
                </div>
                {isBoard && d.status === 'proposed' && d.proposed_by_member_id !== me && (
                  <div className="actions">
                    <button type="button" className="btn btn-secondary" disabled={action.busy}
                      onClick={() => void action.run(() => rpc('decide_kpi', { p_kpi_id: d.kpi_id, p_approve: true, p_note: null }), 'Approved.')}>Approve</button>
                    <input type="text" aria-label={`Reason to reject ${d.title}`} placeholder="Reason to reject" value={reasons[d.kpi_id] ?? ''}
                      onChange={(e) => setReasons((r) => ({ ...r, [d.kpi_id]: e.target.value }))} />
                    <button type="button" className="btn btn-text" disabled={action.busy}
                      onClick={() => void action.run(() => rpc('decide_kpi', { p_kpi_id: d.kpi_id, p_approve: false, p_note: reasons[d.kpi_id] ?? '' }), 'Rejected.')}>Reject</button>
                  </div>
                )}
                {isBoard && d.status === 'active' && (
                  <div className="actions">
                    <input type="text" aria-label={`Reason to retire ${d.title}`} placeholder="Reason to retire" value={reasons[d.kpi_id] ?? ''}
                      onChange={(e) => setReasons((r) => ({ ...r, [d.kpi_id]: e.target.value }))} />
                    <button type="button" className="btn btn-text" disabled={action.busy}
                      onClick={() => void action.run(() => rpc('retire_kpi', { p_kpi_id: d.kpi_id, p_reason: reasons[d.kpi_id] ?? '' }), 'Retired.')}>Retire</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** This month's KPIs as a ring: met, missed, and not marked yet. */
function KpiSummary({ items, period }: { items: Item[]; period: string }) {
  const met = items.filter((i) => i.mark === 'met').length, missed = items.filter((i) => i.mark === 'missed').length, open = items.length - met - missed;
  const a = (met / items.length) * 360, b = a + (missed / items.length) * 360;
  return (
    <section className="lid lid--navy kpi-summary" aria-label={`${monthName(period)}: ${met} met, ${missed} missed, ${open} not marked yet`}>
      <div className="ring ring--kpi" style={{ '--a': `${a}deg`, '--b': `${b}deg` } as React.CSSProperties} aria-hidden="true">
        <div><b>{met}/{items.length}</b><small>met</small></div>
      </div>
      <p className="ring-key"><span className="k-ok">{met} met</span><span className="k-late">{missed} missed</span><span className="k-open">{open} to mark by month end</span></p>
    </section>
  );
}

/** Where a measured KPI stands against its goal. */
function GoalMeter({ value, goal, good }: { value: number; goal: number; good: 'met' | 'missed' | null }) {
  const max = Math.max(goal * 1.25, value, 1);
  return (
    <span className={`goal-meter${good === 'met' ? ' is-good' : good === 'missed' ? ' is-short' : ''}`} aria-hidden="true">
      <i style={{ transform: `scaleX(${Math.min(1, value / max)})` }} /><b style={{ left: `${(goal / max) * 100}%` }} />
    </span>
  );
}
