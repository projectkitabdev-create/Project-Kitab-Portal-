import { useMemo, useState } from 'react';
import { formatMetric, metricLabel, monthName, METRICS } from '../lib/kpis';
import { ViewSwitch } from './Ui';
import { EmptyState } from './States';

/** One sent report's frozen numbers, as monthly_reports_list returns them. */
export type TrendReport = { department_id: string; period: string; numbers: Record<string, number | null> };

const SHORT = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' });
const shortMonth = (period: string) => SHORT.format(new Date(`${period}T00:00:00Z`));

/**
 * Charts across months: each department's sent reports, one small chart per headline number. The
 * numbers are the frozen ones from each report, so a month that was never reported is a gap, not a
 * zero. One series per chart, so one colour and no legend; the readout above each chart shows the
 * month under the pointer (or the latest), and "Show as a table" gives the same numbers as text.
 */
export function ReportTrends({ reports, codes, deptName }: {
  reports: TrendReport[]; codes: string[]; deptName: (id: string) => string;
}) {
  const departments = useMemo(() => [...new Set(reports.map((r) => r.department_id))].sort((a, b) => deptName(a).localeCompare(deptName(b))), [reports, deptName]);
  const [picked, setPicked] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const dept = picked && departments.includes(picked) ? picked : departments[0];
  if (!dept) return <EmptyState title="No trends yet">Charts appear here once departments have sent their monthly reports.</EmptyState>;

  // The last 12 months up to the newest report, oldest first, with a slot for every month.
  const sent = reports.filter((r) => r.department_id === dept);
  const newest = sent.map((r) => r.period).sort().at(-1)!;
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(`${newest}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - (11 - i));
    return d.toISOString().slice(0, 10);
  });
  const first = months.findIndex((m) => sent.some((r) => r.period === m));
  const shown = months.slice(Math.max(0, first));
  const byMonth = new Map(sent.map((r) => [r.period, r.numbers]));

  return (
    <section className="trends" aria-label={`Trends for ${deptName(dept)}`}>
      <div className="trends-bar">
        {departments.length > 1 && (
          <label className="field trends-pick">
            <span className="field-label">Department</span>
            <select value={dept} onChange={(e) => setPicked(e.target.value)}>
              {departments.map((d) => <option key={d} value={d}>{deptName(d)}</option>)}
            </select>
          </label>
        )}
        <ViewSwitch label="Show as" value={table ? 'table' : 'charts'} onChange={(v) => setTable(v === 'table')}
          options={[{ value: 'charts', label: 'Charts' }, { value: 'table', label: 'Table' }]} />
      </div>
      {sent.length < 2 && <p className="subtle">One report so far: the lines start once {deptName(dept)} has sent a second month.</p>}
      {table ? (
        <div className="table-wrap" tabIndex={0} role="region" aria-label={`${deptName(dept)} numbers by month`}>
          <table className="table trends-table">
            <thead><tr><th scope="col">Number</th>{shown.map((m) => <th key={m} scope="col">{monthName(m)}</th>)}</tr></thead>
            <tbody>
              {codes.map((c) => (
                <tr key={c}><th scope="row">{metricLabel(c)}</th>
                  {shown.map((m) => <td key={m}>{byMonth.has(m) ? formatMetric(c, byMonth.get(m)?.[c]) : 'not sent'}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="trend-grid">
          {codes.map((c) => <TrendChart key={`${dept}-${c}`} code={c} months={shown} values={shown.map((m) => byMonth.get(m)?.[c] ?? null)} />)}
        </div>
      )}
    </section>
  );
}

const W = 300, H = 96, PAD_X = 8, PAD_TOP = 8, PAD_BOTTOM = 8;

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / step) * step;
}

function TrendChart({ code, months, values }: { code: string; months: string[]; values: (number | null)[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const latest = values.reduce<number>((at, v, i) => (v !== null ? i : at), -1);
  const at = hover ?? latest;
  const pct = METRICS[code]?.unit === 'pct';
  const top = pct ? 100 : niceMax(Math.max(0, ...values.filter((v): v is number => v !== null)));
  const n = months.length;
  const x = (i: number) => (n === 1 ? W / 2 : PAD_X + (i * (W - 2 * PAD_X)) / (n - 1));
  const y = (v: number) => PAD_TOP + (1 - v / top) * (H - PAD_TOP - PAD_BOTTOM);

  // A null month breaks the line: each run of reported months is its own segment.
  const runs: { i: number; v: number }[][] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    const run = runs.at(-1);
    if (run && run.at(-1)!.i === i - 1) run.push({ i, v }); else runs.push([{ i, v }]);
  });
  const summary = values.map((v, i) => `${monthName(months[i])}: ${v === null ? 'not sent' : formatMetric(code, v)}`).join('; ');

  return (
    <figure className="trend">
      <figcaption>
        <span className="trend-label">{metricLabel(code)}</span>
        <span className="trend-value">{at >= 0 ? formatMetric(code, values[at]) : '–'}</span>
        <span className="trend-when">{at >= 0 ? monthName(months[at]) : 'No reports'}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="trend-svg" role="img" aria-label={`${metricLabel(code)} by month. ${summary}`}
        onPointerLeave={() => setHover(null)}>
        <line className="trend-grid-line" x1={PAD_X} x2={W - PAD_X} y1={y(0)} y2={y(0)} />
        <line className="trend-grid-line is-faint" x1={PAD_X} x2={W - PAD_X} y1={y(top)} y2={y(top)} />
        {hover !== null && values[hover] !== null && <line className="trend-cross" x1={x(hover)} x2={x(hover)} y1={PAD_TOP} y2={y(0)} />}
        {runs.map((run) => run.length > 1 && (
          <polyline key={run[0].i} className="trend-line" points={run.map((p) => `${x(p.i)},${y(p.v)}`).join(' ')} />
        ))}
        {runs.flat().map((p) => <circle key={p.i} className={`trend-dot${p.i === at ? ' is-on' : ''}`} cx={x(p.i)} cy={y(p.v)} r={p.i === at ? 5 : 4} />)}
        {months.map((m, i) => (
          <rect key={m} className="trend-hit" x={x(i) - (n === 1 ? W / 2 : (W - 2 * PAD_X) / (n - 1) / 2)} y={0}
            width={n === 1 ? W : (W - 2 * PAD_X) / (n - 1)} height={H} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />
        ))}
      </svg>
      <div className="trend-axis" aria-hidden="true">
        <span>{shortMonth(months[0])}</span><span>{pct ? '0–100%' : `0–${formatMetric(code, top)}`}</span><span>{shortMonth(months[n - 1])}</span>
      </div>
    </figure>
  );
}
