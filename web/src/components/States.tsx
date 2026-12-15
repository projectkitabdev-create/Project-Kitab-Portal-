import type { ReactNode } from 'react';
import { arrivalPending } from '../lib/arrival';

/** Full-screen panel used before the app shell exists (loading, access). Signing in has its own
    landing page (pages/Landing.tsx). */
/** `mark` gives a gate screen prototype D's small raised tile above the title instead of the wordmark:
 *  "lock" for access, "error" for a failure. */
export function CenterPanel({ children, label, mark }: { children: ReactNode; label: string; mark?: 'lock' | 'error' }) {
  return (
    <main className={`center-screen${mark ? ` center-screen--open is-${mark}` : ''}`} aria-label={label}>
      <img className="watermark" src="/brand/emblem.png" alt="" aria-hidden="true" width={720} height={720} />
      <div className="panel">
        <img className="wordmark" src="/brand/wordmark.png" alt="Project Kitab" width={200} height={56} />
        {children}
      </div>
    </main>
  );
}

export function LoadingPanel({ title, detail }: { title: string; detail: string }) {
  // Straight after a Google sign-in the Lid off arrival is about to play: hold on its dark ground
  // (the colour Arrival opens on) rather than flash a loading panel between the two.
  if (arrivalPending()) {
    return (
      <main className="ar-hold" aria-label={title}>
        <p role="status" className="visually-hidden">{title}. {detail}</p>
      </main>
    );
  }
  return (
    <CenterPanel label={title}>
      <div role="status" aria-live="polite">
        <h1>{title}</h1>
        <BoxLoader />
        <p className="lead">{detail}</p>
      </div>
    </CenterPanel>
  );
}

/** The loading animation: gold coins drop one by one into a small tray and lift out again, the
    same coins finished work becomes on Home. Under reduced motion they only fade in and out. */
export function BoxLoader() {
  return (
    <div className="box-loader" aria-hidden="true">
      <span className="bl-socket"><i /></span>
      <span className="bl-socket"><i /></span>
      <span className="bl-socket"><i /></span>
    </div>
  );
}

/** A book that closes as it appears: the end of a list is a finished chapter. */
function ClosedBook() {
  return (
    <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 12h30a6 6 0 0 1 6 6v34H20a6 6 0 0 1-6-6z" opacity="0.35" />
      <g className="book-cover">
        <path d="M14 12h30a6 6 0 0 1 6 6v34H20a6 6 0 0 1-6-6z" />
        <path d="M14 46a6 6 0 0 1 6-6h30" />
        <path d="M24 22h16M24 29h10" />
      </g>
    </svg>
  );
}

function Alert() {
  return (
    <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="32" cy="32" r="22" />
      <path d="M32 21v14M32 43v.5" strokeWidth="4" />
    </svg>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card state">
      <div className="symbol" aria-hidden="true"><ClosedBook /></div>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card state is-error" role="alert">
      <div className="symbol" aria-hidden="true"><Alert /></div>
      <h2>This page didn’t load</h2>
      <p>{message}</p>
      {onRetry && <button type="button" className="btn btn-secondary" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function SkeletonList({ count = 3, label }: { count?: number; label: string }) {
  return (
    <div role="status" aria-live="polite" className="stack">
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton" aria-hidden="true" />)}
    </div>
  );
}
