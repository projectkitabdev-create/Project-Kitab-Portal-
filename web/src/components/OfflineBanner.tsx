import { retryOffline, useOfflineState } from '../lib/offline';

const time = (ms: number) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(new Date(ms));

/**
 * One banner for the whole portal: shown while the device is offline, or while a page is
 * showing data saved earlier because the server could not be reached. The live region is
 * always in the page, so screen readers hear the change politely.
 */
export function OfflineBanner() {
  const { online, staleSince } = useOfflineState();
  const show = !online || staleSince !== null;
  const lead = online ? 'Can’t reach the portal' : 'Offline';
  const detail = staleSince !== null ? `showing what you saw at ${time(staleSince)}` : 'changes need a connection';
  return (
    <div className="offline-slot" role="status" aria-live="polite">
      {show && (
        <div className="offline-banner">
          <span className="offline-dot" aria-hidden="true" />
          <p><strong>{lead}</strong> · {detail}</p>
          <button type="button" className="btn btn-secondary offline-retry" onClick={retryOffline}>Retry</button>
        </div>
      )}
    </div>
  );
}
