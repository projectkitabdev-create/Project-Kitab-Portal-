import type { ReactNode } from 'react';

/** Full-screen centred panel used before the app shell exists (sign-in, loading, access). */
export function CenterPanel({ children, label }: { children: ReactNode; label: string }) {
  return (
    <main className="center-screen" aria-label={label}>
      <div className="panel">
        <img className="wordmark" src="/brand/wordmark.png" alt="Project Kitab" width={220} height={62} />
        {children}
      </div>
    </main>
  );
}

export function LoadingPanel({ title, detail }: { title: string; detail: string }) {
  return (
    <CenterPanel label={title}>
      <div role="status" aria-live="polite">
        <h1>{title}</h1>
        <div className="spinner" aria-hidden="true" />
        <p className="lead">{detail}</p>
      </div>
    </CenterPanel>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="card state">
      <div className="symbol" aria-hidden="true">✓</div>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card state" role="alert">
      <div className="symbol" aria-hidden="true">!</div>
      <h2>Something didn’t load</h2>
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
