import type { Num } from './registry';

/** Four numbers that matter to this person. Coral means one needs attention. */
export function Numbers({ list }: { list: Num[] }) {
  if (!list.length) return null;
  return (
    <dl className="td-numbers" aria-label="Your numbers">
      {list.slice(0, 4).map((x) => (
        <div key={x.label} className={x.tone ? `is-${x.tone}` : ''}>
          <dt>{x.label}</dt><dd>{x.n}</dd>{x.note && <dd className="note">{x.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
