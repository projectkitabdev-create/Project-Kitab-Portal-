import { useState } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { DataTable, Field, Notice } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones, SkeletonList } from '../components/Skeleton';

type Overview = {
  access: 'manage' | 'read' | 'totals'; approved: number; asking: number; consentOpen: number; active: number; hours: number; held: number; coming: number;
  regions: { region: string; held: number; coming: number; volunteers: number }[];
  next: { driveId: string; title: string; region: string; startsAt: string; volunteers: number; taken: number; capacity: number | null; waitlist: number }[];
  rating: number | null; ratings: number;
  feedback: { title: string; on: string; rating: number; wentWell: string; improve: string }[];
};

/** How on-field volunteering is going, over the last 90 days. No names and no contact details. */
export function VolunteerOverview() {
  const load = useLoad(() => rpc<Overview>('volunteer_overview'), []);
  const o = load.data;
  if (load.error && !o) return <ErrorState message={load.error} onRetry={() => void load.reload()} />;
  if (!o) return <PageBones label="Loading the overview" />;
  const stats: [string, number, string][] = [
    ['Approved volunteers', o.approved, o.asking ? `${o.asking} waiting for an answer` : 'Nobody is waiting'],
    ['Went on a drive', o.active, 'In the last 90 days'],
    ['Hours given', o.hours, 'In the last 90 days'],
    ['Drives coming up', o.coming, `${o.held} held in the last 90 days`]
  ];
  return (
    <div className="vol-overview">
      <div className="stats">
        {stats.map(([label, n, hint]) => (
          <div className="stat" key={label}><span className="stat-n">{n.toLocaleString('en-IN')}</span><span className="stat-label">{label}</span><span className="stat-hint">{hint}</span></div>
        ))}
      </div>
      {o.consentOpen > 0 && <p className="notice notice-info">{o.consentOpen === 1 ? '1 approved volunteer under 18 is' : `${o.consentOpen} approved volunteers under 18 are`} still waiting for a parent’s consent.</p>}
      <section aria-labelledby="vo-next">
        <h2 id="vo-next">Who is going on drives</h2>
        <DataTable caption="Coming drives" empty="No drives are planned." headers={['Drive', 'Region', 'When', 'Volunteers going', 'Places taken', 'Waitlist']}
          rows={o.next.map((d) => [d.title, d.region, formatDateTime(d.startsAt), d.volunteers, d.capacity === null ? `${d.taken}, no limit` : `${d.taken} of ${d.capacity}`, d.waitlist])} />
      </section>
      <section aria-labelledby="vo-regions">
        <h2 id="vo-regions">Regions</h2>
        <DataTable caption="Drives and volunteers by region, last 90 days" empty="No drives in the last 90 days." headers={['Region', 'Drives held', 'Drives coming up', 'Volunteers who came']}
          rows={o.regions.map((r) => [r.region, r.held, r.coming, r.volunteers])} />
      </section>
      <section aria-labelledby="vo-feedback">
        <h2 id="vo-feedback">What volunteers say</h2>
        {o.ratings > 0 && <p>{o.rating} out of 5, from {o.ratings} {o.ratings === 1 ? 'answer' : 'answers'} in the last 90 days.</p>}
        {o.feedback.length === 0 ? <EmptyState title="Nothing yet">Comments appear here after a drive, without names.</EmptyState> : (
          <ul className="sub-list">
            {o.feedback.map((f, i) => (
              <li className="card sub-row" key={i}>
                <div className="sub-head"><div><h3>{f.title}</h3><p className="subtle">{formatDate(f.on)}</p></div><span className="sub-state">{f.rating} out of 5</span></div>
                {f.wentWell && <p className="sub-text">Went well: {f.wentWell}</p>}
                {f.improve && <p className="sub-text">Could be better: {f.improve}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

type Report = {
  reportId: string; name: string; title: string; startsAt: string; endsAt: string; arrivedAt: string | null; leftAt: string | null; message: string;
  hoursBefore: number; status: 'open' | 'changed' | 'kept'; hoursAfter: number | null; reply: string | null; askedAt: string; decidedBy: string | null;
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** "Report a mistake in my hours", answered by Volunteer Management heads and HR. */
export function HoursReports({ onAnswered }: { onAnswered: () => void }) {
  const list = useLoad(() => rpc<Report[]>('volunteer_hours_reports'), [], { cacheKey: false });
  const action = useAction(async () => { await list.reload(); onAnswered(); });
  if (list.error) return <ErrorState message={list.error} onRetry={() => void list.reload()} />;
  if (!list.data) return <SkeletonList label="Loading hours reports" />;
  return (
    <>
      <Notice notice={action.notice} />
      {list.data.length === 0 ? <EmptyState title="No reports">When a volunteer says their hours are wrong, it appears here.</EmptyState> : (
        <ul className="sub-list">
          {list.data.map((r) => <ReportRow key={r.reportId} r={r} busy={action.busy}
            answer={(hours, reply) => action.run(() => rpc('answer_hours_report', { p_report_id: r.reportId, p_hours: hours, p_reply: reply }), hours === null ? 'Hours kept.' : 'Hours corrected.')} />)}
        </ul>
      )}
    </>
  );
}

function ReportRow({ r, busy, answer }: { r: Report; busy: boolean; answer: (hours: number | null, reply: string) => Promise<boolean> }) {
  const longest = (Date.parse(r.endsAt) - Date.parse(r.startsAt)) / 3_600_000;
  const [mode, setMode] = useState<'change' | 'keep' | null>(null);
  const [hours, setHours] = useState(String(Math.floor(longest * 4) / 4));
  const [reply, setReply] = useState('');
  return (
    <li className="card sub-row">
      <div className="sub-head">
        <div><h2>{r.name}</h2><p className="subtle">{r.title}, {formatDate(r.startsAt)}, {clock(r.startsAt)} to {clock(r.endsAt)}</p></div>
        <span className="sub-state">{r.status === 'open' ? 'To answer' : r.status === 'changed' ? 'Corrected' : 'Kept'}</span>
      </div>
      <p className="sub-text">{r.message}</p>
      <p className="subtle">Recorded: {r.arrivedAt ? `${clock(r.arrivedAt)} to ${r.leftAt ? clock(r.leftAt) : 'no end time'}` : 'marked absent'}, {r.hoursBefore} {r.hoursBefore === 1 ? 'hour' : 'hours'} counted.</p>
      {r.status !== 'open' && <p className="subtle">{r.decidedBy ?? 'The team'}: {r.status === 'changed' ? `now ${r.hoursAfter} hours.` : 'no change.'} {r.reply}</p>}
      {r.status === 'open' && (mode ? (
        <form onSubmit={(e) => { e.preventDefault(); void answer(mode === 'change' ? Number(hours) : null, reply); }}>
          {mode === 'change' && <Field label="Correct hours" hint="In quarters, such as 1.75"><input type="number" min={0} max={longest + 0.5} step={0.25} value={hours} onChange={(e) => setHours(e.target.value)} required /></Field>}
          <Field label={mode === 'change' ? 'Reply (optional)' : 'Why do they stay the same?'} hint="The volunteer sees this.">
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} minLength={mode === 'keep' ? 5 : 0} maxLength={300} rows={2} required={mode === 'keep'} />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>{mode === 'change' ? 'Save the hours' : 'Send'}</button>
            <button type="button" className="btn btn-secondary" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => setMode('change')}>Correct the hours</button>
          <button type="button" className="btn btn-secondary" onClick={() => setMode('keep')}>Keep as they are</button>
        </div>
      ))}
    </li>
  );
}
