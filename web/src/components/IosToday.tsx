// The Today page as iPhone shows it (owner, 25 Dec 2026): a large title, four counts and grouped
// lists, in the portal's own colours and type. Home.tsx does the reading; this only lays it out.
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import '../styles/ios-today.css';

export type IosRow = { key: string; title: string; sub: ReactNode; val?: string; late?: boolean; to: string; onClick?: (e: MouseEvent) => void; icon?: 'drive' | 'need' | 'onboarding'; flip?: string };
export type IosCount = { key: string; n: number; label: string; tone: 'late' | 'week' | 'review' | 'done'; onClick: () => void; on: boolean };

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ICON = {
  drive: svg(<><path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>),
  need: svg(<path d="M5 12.5l4.2 4.2L19 7" />),
  onboarding: svg(<><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M8 12h8M8 16h5" /></>)
};
const NEW = [
  { to: '/volunteering', label: 'Log volunteering hours' },
  { to: '/leaves', label: 'Ask for leave' },
  { to: '/complaints', label: 'Raise a complaint' }
];
const Chevron = () => <span className="ios-chev" aria-hidden="true" />;

function IosItems({ rows }: { rows: IosRow[] }) {
  return rows.map((r) => (
    <li key={r.key} data-flip={r.flip}>
      <Link className={`ios-row${r.icon ? ' has-icon' : ''}`} to={r.to} onClick={r.onClick}>
        {r.icon && <span className={`ios-icon is-${r.icon}`}>{ICON[r.icon]}</span>}
        <span className="ios-t"><b>{r.title}</b><small>{r.sub}</small></span>
        {r.val && <span className={`ios-val${r.late ? ' is-late' : ''}`}>{r.val}</span>}
        <Chevron />
      </Link>
    </li>
  ));
}

/** One grouped list, or a line saying why it is empty. */
export function IosList({ rows, empty }: { rows: IosRow[]; empty: string }) {
  return rows.length ? <ul className="ios-group"><IosItems rows={rows} /></ul> : <p className="ios-empty">{empty}</p>;
}

/** A row of two or three choices with a thumb that slides to the chosen one. */
export function IosSegmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const at = options.findIndex((o) => o.value === value);
  return (
    <div className="ios-seg" role="group" aria-label={label}>
      <i aria-hidden="true" style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${at * 100}%)` }} />
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function IosToday({ date, counts, sections, ready, empty, before }: {
  date: string; counts: IosCount[]; sections: { title: string; rows: IosRow[] }[]; ready: boolean; empty: string; before?: ReactNode;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const shown = sections.filter((s) => s.rows.length > 0);
  return (
    <>
      <header>
      <div className="ios-title">
        <h1 id="welcome-heading">Today</h1>
        <button type="button" className="ios-new" aria-haspopup="dialog" onClick={() => sheet.current?.showModal()}>New</button>
      </div>
      <p className="ios-date">{date}</p>
      </header>
      {counts.length > 0 && (
        <div className="ios-counts" role="group" aria-label="Your work at a glance">
          {counts.map((c) => (
            <button key={c.key} type="button" className={`ios-count is-${c.tone}`} aria-pressed={c.on} onClick={c.onClick}><b>{ready ? c.n : '–'}</b><span>{c.label}</span></button>
          ))}
        </div>
      )}
      {before}
      {shown.map((s) => (
        <section key={s.title} aria-label={s.title}>
          <h2 className="ios-head">{s.title}</h2>
          <ul className="ios-group">
            <IosItems rows={s.rows} />
          </ul>
        </section>
      ))}
      {!shown.length && <p className="ios-empty">{ready ? empty : 'Loading your work…'}</p>}
      <dialog ref={sheet} className="ios-sheet" aria-label="New" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div className="ios-sheet-in">
          <span className="sheet-grip" aria-hidden="true" />
          <h2>New</h2>
          <ul className="ios-group">{NEW.map((n) => <li key={n.to}><Link className="ios-row" to={n.to}><span className="ios-t"><b>{n.label}</b></span><Chevron /></Link></li>)}</ul>
          <button type="button" className="btn btn-primary" onClick={() => sheet.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </>
  );
}
