import { useEffect, useState } from 'react';
import { useNews } from '../lib/whatsNew';
import { closeUpdated, updateNow, useUpdate } from '../lib/pwa';

const SHOW_MS = 8000;

/** Says that a new version is ready, and, once it is in, that the portal was updated. Top of the
    screen, clear of the message pop-ups and the tab bar. When updates go in: lib/pwa.ts. */
export function UpdateNotice() {
  const { ready, going, updated: isNew } = useUpdate();
  // What's new says it instead, when there is something to tell.
  const updated = !useNews().length && isNew;
  const [later, setLater] = useState(false);
  const [held, setHeld] = useState(false);

  // An update often goes in while the tab is away: count the seconds only once it is looked at.
  useEffect(() => {
    if (!updated || held) return;
    let t = 0;
    const run = () => { clearTimeout(t); if (document.visibilityState === 'visible') t = window.setTimeout(closeUpdated, SHOW_MS); };
    run();
    document.addEventListener('visibilitychange', run);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', run); };
  }, [updated, held]);

  const hold = {
    onPointerEnter: () => setHeld(true), onPointerLeave: () => setHeld(false),
    onFocus: () => setHeld(true), onBlur: () => setHeld(false)
  };
  return (
    <div className="update-slot" role="status" aria-live="polite">
      {ready && !later ? (
        <div className="update-note">
          <p><strong>{going ? 'Updating the portal…' : 'An update is ready'}</strong><span>It goes in by itself when you pause.</span></p>
          <button type="button" className="btn btn-text" onClick={() => setLater(true)} disabled={going}>Later</button>
          <button type="button" className="btn btn-primary" onClick={updateNow} disabled={going}>Update now</button>
        </div>
      ) : updated && !ready ? (
        <div className="update-note is-done" {...hold}>
          <p><strong>The portal was updated</strong><span>You have the latest version.</span></p>
          <button type="button" className="btn btn-text" onClick={closeUpdated}>Close</button>
        </div>
      ) : null}
    </div>
  );
}
