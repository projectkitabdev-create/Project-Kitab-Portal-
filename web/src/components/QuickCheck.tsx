import { useState } from 'react';
import { formatDate, rpc, useAction, useLoad } from '../lib/data';
import { Notice } from './Ui';
import { ErrorState } from './States';
import '../styles/hr-tools.css';

type Check = { passedAt: string | null; questions: { position: number; question: string; options: string[] }[] };
type Result = { right: number; total: number; passedAt: string | null; results: { position: number; right: boolean; why: string }[] };

/** Five questions once every stamp is in. It never holds up the induction, and can be tried again. */
export function QuickCheck() {
  const { data, error, reload } = useLoad(() => rpc<Check>('quick_check'), []);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [result, setResult] = useState<Result | null>(null);
  const action = useAction(async () => undefined);
  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data?.questions?.length) return null;
  const all = data.questions;
  const passedAt = result?.passedAt ?? data.passedAt;
  const send = () => void action.run(async () => {
    setResult(await rpc<Result>('answer_quick_check', { p_answers: all.map((q) => picked[q.position]) }));
  }, 'Answers checked.');
  return (
    <section className="card quick-check" aria-labelledby="quick-check-heading">
      <h2 id="quick-check-heading">Quick check</h2>
      <p className="muted">{passedAt ? `Passed on ${formatDate(passedAt)}.` : 'Five questions on what matters most. HR sees whether you passed, not your answers, and you can try again.'}</p>
      <Notice notice={action.notice} />
      {(!passedAt || result) && (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          {all.map((q) => {
            const r = result?.results.find((x) => x.position === q.position);
            return (
              <fieldset key={q.position} className="choices">
                <legend>{q.question}</legend>
                {q.options.map((o, i) => (
                  <label key={o} className="check-row">
                    <input type="radio" name={`q${q.position}`} required checked={picked[q.position] === i + 1} disabled={!!result}
                      onChange={() => setPicked((p) => ({ ...p, [q.position]: i + 1 }))} />
                    <span>{o}</span>
                  </label>
                ))}
                {r && <p className={r.right ? 'choice-note is-right' : 'choice-note'}><strong>{r.right ? 'Right.' : 'Not quite.'}</strong> {r.why}</p>}
              </fieldset>
            );
          })}
          {!result && <button type="submit" className="btn btn-primary" disabled={action.busy}>Check my answers</button>}
          {result && (
            <div className="actions">
              <p><strong>{result.right} of {result.total} right.</strong></p>
              {result.right < result.total && <button type="button" className="btn btn-secondary" onClick={() => setResult(null)}>Try again</button>}
            </div>
          )}
        </form>
      )}
    </section>
  );
}
