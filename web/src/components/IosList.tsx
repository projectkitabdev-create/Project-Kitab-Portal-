// iPhone rows and segmented control (prototype 2): a date slip or a count, the title, a chevron.
import { type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import '../styles/ios-today.css';

export type IosRow = {
  key: string; title: string; sub: ReactNode; to: string;
  /** A date slip (day over month), or a gold count. */
  date?: string | null; late?: boolean; count?: number | string; dot?: string;
};

const month = (iso: string) => new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));

/** One well of rows, or a line saying why it is empty. */
export function IosList({ rows, empty }: { rows: IosRow[]; empty?: string }) {
  if (!rows.length) return empty ? <p className="ios-empty">{empty}</p> : null;
  return (
    <ul className="ios-group">
      {rows.map((r) => (
        <li key={r.key}>
          <Link className="ios-row" to={r.to}>
            {r.count !== undefined ? <span className="ios-slip is-count"><b>{r.count}</b></span>
              : <span className={`ios-slip${r.late ? ' is-late' : ''}`}>{r.date ? <><b>{+r.date.slice(8, 10)}</b><small>{month(r.date)}</small></> : <b>–</b>}</span>}
            <span className="ios-t"><b>{r.title}</b><small>{r.dot && <i style={{ '--c': r.dot } as CSSProperties} aria-hidden="true" />}{r.sub}</small></span>
            <span className="ios-chev" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Two or three choices with a thumb that slides to the chosen one. */
export function IosSegmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const at = options.findIndex((o) => o.value === value);
  return (
    <div className="ios-seg" role="group" aria-label={label}>
      <i aria-hidden="true" style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${at * 100}%)` }} />
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}
