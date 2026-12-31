import { useState } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { DataTable, Notice, PageHeader } from '../components/Ui';
import { EmptyState, ErrorState } from '../components/States';
import { PageSkeleton } from '../components/Skeleton';
import '../styles/hr-tools.css';

type Scores = { enjoy: number; load: number; support: number };
type Round = { roundId: string; openedAt: string; closedAt: string; answers: number; overall: Scores | null; departments: (Scores & { departmentId: string | null; answers: number })[] };
type Pulse = { open: { roundId: string; closesAt: string; answered: boolean } | null; canRead: boolean; canStart: boolean; nextFrom: string | null; rounds: Round[] };
type Key = keyof Scores;

const QUESTIONS: { key: Key; text: string; low: string; high: string }[] = [
  { key: 'enjoy', text: 'How much are you enjoying your work here?', low: 'Not at all', high: 'Very much' },
  { key: 'load', text: 'How heavy is your workload?', low: 'Very light', high: 'Far too heavy' },
  { key: 'support', text: 'Do you get help when you need it?', low: 'Never', high: 'Always' }
];

/** Team pulse: three questions for everyone, group averages for HR and the Council (api.pulse). */
export function PulsePage() {
  const { byId } = useDepartments();
  const { data, error, loading, reload } = useLoad(() => rpc<Pulse>('pulse'), [], { cacheKey: false });
  const action = useAction(reload);
  const [picked, setPicked] = useState<Partial<Scores>>({});
  const [sure, setSure] = useState(false);
  if (error && !data) return <div className="page box"><ErrorState message={error} onRetry={() => void reload()} /></div>;
  if (loading && !data) return <PageSkeleton label="Loading the team pulse" />;
  const d = data!;
  const tooSoon = !!d.nextFrom && new Date(d.nextFrom).getTime() > Date.now();
  const line = (label: string, n: number, s: Scores | null) => [label, n, ...(s ? [s.enjoy, s.load, s.support].map((x) => Number(x).toFixed(1)) : ['Held back', 'Held back', 'Held back'])];
  const answer = () => void action.run(() => rpc('answer_pulse', { p_round_id: d.open!.roundId, p_enjoy: picked.enjoy, p_load: picked.load, p_support: picked.support }), 'Thank you. Your answers are in.');

  return (
    <div className="page box">
      <PageHeader title="Team pulse" lead="Three quick questions on how things are going, shown only as group averages." />
      <Notice notice={action.notice} />
      {d.open && !d.open.answered && (
        <section className="card" aria-labelledby="pulse-answer">
          <h2 id="pulse-answer">How is it going?</h2>
          <p className="muted">Open until {formatDate(d.open.closesAt)}. The portal records that you answered, but not what you said. You cannot change your answers after sending them.</p>
          <form onSubmit={(e) => { e.preventDefault(); answer(); }}>
            {QUESTIONS.map((q) => (
              <fieldset key={q.key} className="choices">
                <legend>{q.text}</legend>
                <div className="pulse-scale">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n}>
                      <input type="radio" name={q.key} required checked={picked[q.key] === n} onChange={() => setPicked((p) => ({ ...p, [q.key]: n }))} />
                      <span>{n}{n === 1 && <span className="visually-hidden">, {q.low}</span>}{n === 5 && <span className="visually-hidden">, {q.high}</span>}</span>
                    </label>
                  ))}
                </div>
                <p className="pulse-ends" aria-hidden="true"><span>{q.low}</span><span>{q.high}</span></p>
              </fieldset>
            ))}
            <button type="submit" className="btn btn-primary" disabled={action.busy}>Send my answers</button>
          </form>
        </section>
      )}
      {d.open?.answered && <section className="card"><h2>You have answered</h2><p className="muted">Thank you. This pulse closes on {formatDate(d.open.closesAt)}.</p></section>}
      {!d.open && !d.canRead && <EmptyState title="No pulse is open">HR starts one from time to time. You will get an update in your Inbox.</EmptyState>}

      {d.canStart && !d.open && (
        <section className="card" aria-labelledby="pulse-start">
          <h2 id="pulse-start">Start a pulse</h2>
          {tooSoon ? <p className="muted">The next one can start on {formatDate(d.nextFrom)}. There are at least 28 days between them.</p> : (
            <>
              <p className="muted">Every active member gets an Inbox update. It stays open for 7 days, and the results show when it closes.</p>
              {sure ? (
                <div className="actions">
                  <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => { setSure(false); void action.run(() => rpc('start_pulse'), 'The pulse is open. Everyone has been asked.'); }}>Yes, ask everyone</button>
                  <button type="button" className="btn btn-secondary" onClick={() => setSure(false)}>Not now</button>
                </div>
              ) : <button type="button" className="btn btn-primary" onClick={() => setSure(true)}>Start a pulse</button>}
            </>
          )}
        </section>
      )}

      {d.canRead && (
        <section className="card" aria-labelledby="pulse-results">
          <h2 id="pulse-results">Results</h2>
          <p className="muted">Averages from 1 to 5. A high workload figure means people feel overloaded. A group shows only when 5 or more people answered, so nobody can be picked out.</p>
          {d.rounds.length === 0 ? <p>No pulse has closed yet.</p> : d.rounds.map((r) => (
            <div key={r.roundId} className="pulse-round">
              <h3>{formatDate(r.openedAt)} to {formatDate(r.closedAt)}</h3>
              <DataTable caption={`Pulse of ${formatDate(r.openedAt)}`} headers={['Group', 'Answers', 'Enjoying it', 'Workload', 'Support']} empty=""
                rows={[line('Everyone', r.answers, r.overall), ...r.departments.map((x) => line(x.departmentId ? departmentName(byId, x.departmentId) : 'No department', x.answers, x))]} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
