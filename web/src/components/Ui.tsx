import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { humanize } from '../lib/data';
import { celebrate, shake } from '../lib/motion';
import { SectionTabs } from '../lib/sections';

/**
 * Page heading block shared by every workspace screen: the title, then one plain line saying
 * where you are, then the lead. An optional action sits at the right of the title; it is the
 * page's one gold button.
 */
export function PageHeader({ eyebrow, title, lead, action }: { eyebrow: string; title: string; lead?: string; action?: ReactNode }) {
  // Laptops: the related pages, beside the title.
  const tabs = useContext(SectionTabs);
  const text = (
    <>
      <h1>{title}</h1>
      <p className="page-context">{eyebrow}</p>
      {lead && <p className="lead">{lead}</p>}
    </>
  );
  return action
    ? <header className="page-header page-header-action"><div>{text}</div>{tabs}{action}</header>
    : <header className="page-header"><div>{text}</div>{tabs}</header>;
}

/** The six-status set (DESIGN.md): every status maps to one, shown as a dot plus its word. */
type StatusKey = 'todo' | 'doing' | 'review' | 'changes' | 'done' | 'late';
const STATUS_SET: Record<string, StatusKey> = {
  draft: 'todo', invited: 'todo', assigned: 'todo', not_started: 'todo', requested: 'todo', planned: 'todo', pending: 'review',
  in_progress: 'doing', open: 'doing', in_review: 'doing', sent: 'doing', accepted: 'doing', scheduled: 'doing',
  pending_review: 'review', submitted: 'review', pending_approval: 'review', awaiting_trustee_signoff: 'review', open_for_vote: 'review',
  member_completed_pending_review: 'review',
  changes_requested: 'changes', returned: 'changes', high: 'changes', escalated: 'changes',
  approved: 'done', applied: 'done', active: 'done', linked: 'done', adjusted: 'done', completed: 'done', delivered: 'done',
  resolved: 'done', closed: 'done', dispatched: 'done',
  urgent: 'late', rejected: 'late', cancelled: 'late', declined: 'late', withdrawn: 'late', not_approved: 'late', suspended: 'late', inactive: 'late', overdue: 'late'
};

/** Status shown as a word plus a dot in its colour (colour is never the only signal). */
export function Status({ value }: { value: string | null | undefined }) {
  const key = value ? STATUS_SET[value] : undefined;
  return <span className={`status-pill${key ? ` st-${key}` : ''}`}>{humanize(value)}</span>;
}

/** Labelled form control; the label wraps the control so the whole row is clickable. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/**
 * Outcome of the last action. Screen readers hear it through the live region.
 * Success is shown as the stamped slip (it flies from where the person tapped);
 * an error stays on the page, next to the work, and shakes once so it is noticed.
 * A page that plays its own moment (Home's coin, lib/motion.ts coinToTray) passes
 * `celebratesItself`: the slip is skipped, so the moment never plays twice, and the live
 * region still announces the outcome.
 */
export function Notice({ notice, celebratesItself = false }: {
  notice: { kind: 'ok' | 'error'; text: string } | null;
  celebratesItself?: boolean;
}) {
  const errorRef = useRef<HTMLParagraphElement>(null);
  // Read through a ref, so changing it never replays a notice that was already shown.
  const selfRef = useRef(celebratesItself);
  selfRef.current = celebratesItself;
  useEffect(() => {
    if (!notice) return;
    if (notice.kind === 'ok') { if (!selfRef.current) celebrate(notice.text); }
    else shake(errorRef.current);
  }, [notice]);
  return (
    <div role="status" aria-live="polite">
      {notice && (notice.kind === 'error'
        ? <p ref={errorRef} className="notice notice-error">{notice.text}</p>
        : <span className="visually-hidden">{notice.text}</span>)}
    </div>
  );
}

/** Simple accessible table that scrolls sideways on small screens instead of overflowing. */
export function DataTable({ caption, headers, rows, empty }: {
  caption: string; headers: string[]; rows: ReactNode[][]; empty: string;
}) {
  if (rows.length === 0) return <p className="muted">{empty}</p>;
  return (
    <div className="table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className="data-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead><tr>{headers.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} data-label={headers[j]}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/**
 * Two or three ways to show the same thing (Book / Checklist, Wheel / List). The chosen one
 * carries a tick; every press calls onChange, even on the chosen one, so the page can bring
 * that view into sight (on a phone it often starts below the fold).
 */
/**
 * Tabs for a page that holds more than one view (owner's page merges, 12 Dec 2026). The view lives in
 * ?view= so a link can open a tab; the first tab is the bare address. Hidden when there is only one.
 */
export function PageTabs({ tabs, label = 'Show' }: { tabs: { value: string; label: string }[]; label?: string }) {
  const [params, setParams] = useSearchParams();
  if (tabs.length < 2) return null;
  const value = tabs.find((t) => t.value === params.get('view'))?.value ?? tabs[0].value;
  const choose = (v: string) => {
    const next = new URLSearchParams(params);
    if (v === tabs[0].value) next.delete('view'); else next.set('view', v);
    setParams(next, { replace: true });
  };
  return <ViewSwitch label={label} value={value} options={tabs} onChange={choose} />;
}

/** The tab a page shows: ?view= when it names one of the tabs, else the first. */
export function useTab(tabs: { value: string }[]): string {
  const [params] = useSearchParams();
  return tabs.find((t) => t.value === params.get('view'))?.value ?? tabs[0]?.value ?? '';
}

export function ViewSwitch<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  return (
    <div className="view-switch" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="btn btn-secondary" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {value === o.value && (
            <svg className="tick" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A form folded behind one button until the member opens it, so a list of resolutions, requests
 * or past drives isn't a wall of open text boxes (page-weight pass, 12 Dec 2026). Opening it
 * moves focus to the first field; Cancel folds it again.
 */
export function Reveal({ label, children, primary = false }: { label: string; children: ReactNode; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) ref.current?.querySelector<HTMLElement>('textarea, input, select')?.focus(); }, [open]);
  if (!open) {
    return <div className="actions"><button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-secondary'}`} aria-expanded="false" onClick={() => setOpen(true)}>{label}</button></div>;
  }
  return (
    <div className="reveal" ref={ref}>
      {children}
      <button type="button" className="btn btn-text" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}
