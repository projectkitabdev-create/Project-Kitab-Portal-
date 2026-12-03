import { useEffect, useRef, type ReactNode } from 'react';
import { humanize } from '../lib/data';
import { celebrate, shake } from '../lib/motion';

/**
 * Page heading block shared by every workspace screen: the title in tall caps, then a legend
 * saying where you are (never above the title), then the lead. An optional action sits at the
 * right of the title; it is the page's one gold button.
 */
export function PageHeader({ eyebrow, title, lead, action }: { eyebrow: string; title: string; lead?: string; action?: ReactNode }) {
  const text = (
    <>
      <h1>{title}</h1>
      <p className="page-context">{eyebrow}</p>
      {lead && <p className="lead">{lead}</p>}
    </>
  );
  return action
    ? <header className="page-header page-header-action"><div>{text}</div>{action}</header>
    : <header className="page-header">{text}</header>;
}

const TONES: Record<string, 'good' | 'warn' | 'bad'> = {
  approved: 'good', applied: 'good', active: 'good', linked: 'good', adjusted: 'good', completed: 'good',
  pending_review: 'warn', submitted: 'warn', pending_approval: 'warn', awaiting_trustee_signoff: 'warn', open_for_vote: 'warn',
  invited: 'warn', changes_requested: 'warn', in_progress: 'warn', member_completed_pending_review: 'warn', high: 'warn', urgent: 'bad',
  rejected: 'bad', cancelled: 'bad', not_approved: 'bad', suspended: 'bad', inactive: 'bad'
};

/** Status shown as text plus a tone (colour is never the only signal). */
export function Status({ value }: { value: string | null | undefined }) {
  const tone = value ? TONES[value] : undefined;
  return <span className={`status-pill${tone ? ` tone-${tone}` : ''}`}>{humanize(value)}</span>;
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
 */
export function Notice({ notice }: { notice: { kind: 'ok' | 'error'; text: string } | null }) {
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!notice) return;
    if (notice.kind === 'ok') celebrate(notice.text);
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
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/**
 * Two or three ways to show the same thing (Book / Checklist, Wheel / List). The chosen one
 * carries a tick; every press calls onChange, even on the chosen one, so the page can bring
 * that view into sight (on a phone it often starts below the fold).
 */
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
