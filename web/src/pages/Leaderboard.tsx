import { useState, type ReactNode } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { useDepartments } from '../lib/useDepartments';
import { Notice, PageHeader } from '../components/Ui';
import { ErrorState } from '../components/States';
import { SkeletonList } from '../components/Skeleton';
import { renderRankImage } from '../lib/rankImage';
import '../styles/leaderboard.css';

type Row = { rank: number; memberId: string; name: string; hours: number; me: boolean };
type Board = {
  month: string; top: Row[]; people: number; mine: { rank: number; hours: number } | null; myHours: number;
  optedOut: boolean; totalHours: number; drives: number;
};

const h = (n: number) => `${Number(n ?? 0).toFixed(2).replace(/\.?0+$/, '')} h`;
const HOUR_MARKS = [10, 25, 50, 100, 250, 500];
const DRIVE_MARKS = [1, 5, 10, 25, 50];

/** This month and the eleven before it, newest first, as the first day of each in India time. */
export function monthChoices(now = new Date()): { value: string; label: string }[] {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return { value: d.toISOString().slice(0, 10), label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
  });
}

/** Monthly boards from verified hours: top ten, your own rank, milestones and a card to share. */
export function LeaderboardPage({ tabs }: { tabs: ReactNode }) {
  const months = monthChoices();
  const { byId } = useDepartments();
  const [month, setMonth] = useState(months[0].value);
  const [dept, setDept] = useState('');
  const board = useLoad(() => rpc<Board>('leaderboard', { p_month: month, p_department: dept || null }), [month, dept], { cacheKey: false });
  const action = useAction(() => void board.reload());
  const [shareError, setShareError] = useState<string | null>(null);
  const d = board.data;
  const monthLabel = months.find((x) => x.value === month)!.label;
  const deptName = dept ? byId[dept]?.name ?? '' : 'All departments';

  const share = async () => {
    if (!d?.mine) return;
    setShareError(null);
    try {
      const file = new File([await renderRankImage({ month: monthLabel, board: deptName, rank: d.mine.rank, hours: h(d.mine.hours) })],
        'project-kitab-rank.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      const url = URL.createObjectURL(file);
      const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setShareError('The image could not be shared. Please try again.');
    }
  };

  return (
    <div className="page box">
      <PageHeader title="Leaderboard" lead="Verified hours only. A new board starts each month." />
      {tabs}
      <div className="lb-filters">
        <label className="field"><span className="field-label">Month</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
        <label className="field"><span className="field-label">Department</span>
          <select value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">All departments</option>
            {Object.values(byId).map((x) => <option key={x.department_id} value={x.department_id}>{x.name}</option>)}
          </select></label>
      </div>
      <Notice notice={action.notice} />
      {shareError && <p className="notice is-error" role="alert">{shareError}</p>}
      {board.error && !d ? <ErrorState message={board.error} onRetry={() => void board.reload()} />
        : !d ? <SkeletonList label="Loading the board" />
        : (
          <>
            <section className="card lb-me" aria-label="Your place">
              <p className="lb-rank">{d.mine ? `#${d.mine.rank}` : '–'}</p>
              <p>{d.mine ? `${h(d.mine.hours)} this month, of ${d.people} on the board`
                : d.optedOut ? `You are not on the board. You have ${h(d.myHours)} this month.`
                : 'No verified hours this month yet.'}</p>
              {d.mine && <button type="button" className="btn btn-primary" onClick={() => void share()}>Share my rank</button>}
              <button type="button" className="btn btn-text" disabled={action.busy}
                onClick={() => void action.run(() => rpc('set_leaderboard_optout', { p_out: !d.optedOut }), d.optedOut ? 'You are back on the board.' : 'You are off the board.')}>
                {d.optedOut ? 'Put me on the board' : 'Take me off the board'}
              </button>
            </section>
            <section aria-labelledby="lb-top">
              <h2 id="lb-top">Top 10</h2>
              {d.top.length === 0 ? <p className="muted">No verified hours yet for this month.</p> : (
                <ol className="lb-list">
                  {d.top.map((r) => (
                    <li key={r.memberId} className={`card${r.me ? ' is-me' : ''}${r.rank <= 3 ? ` is-top${r.rank}` : ''}`}>
                      <span className="lb-place">{r.rank}</span>
                      <span className="lb-name">{r.name}{r.me ? ' (you)' : ''}</span>
                      <b>{h(r.hours)}</b>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section aria-labelledby="lb-miles">
              <h2 id="lb-miles">Your milestones</h2>
              <Marks label="Verified hours" value={d.totalHours} marks={HOUR_MARKS} unit="h" />
              <Marks label="Drives attended" value={d.drives} marks={DRIVE_MARKS} unit="" />
            </section>
          </>
        )}
    </div>
  );
}

function Marks({ label, value, marks, unit }: { label: string; value: number; marks: number[]; unit: string }) {
  const next = marks.find((m) => value < m);
  return (
    <div className="lb-marks">
      <p><b>{label}:</b> {Number(value)}{unit && ` ${unit}`}{next ? ` · next at ${next}` : ''}</p>
      <ul>
        {marks.map((m) => (
          <li key={m} className={value >= m ? 'is-got' : ''}>{m}{unit}<span className="visually-hidden">{value >= m ? ', reached' : ', not yet'}</span></li>
        ))}
      </ul>
    </div>
  );
}
