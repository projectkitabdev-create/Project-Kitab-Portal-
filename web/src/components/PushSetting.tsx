import { useCallback, useEffect, useState } from 'react';
import { rpc, useAction } from '../lib/data';
import { currentSubscription, pushSupport, turnOffPush, turnOnPush } from '../lib/push';
import { Notice } from './Ui';

/**
 * Profile → Notifications: push for THIS device. A notification on the lock screen shows
 * only its title and "Open the portal"; the details stay in the Inbox.
 */
export function PushSetting() {
  const support = pushSupport();
  const [on, setOn] = useState<boolean | null>(null);
  const [blocked, setBlocked] = useState(false);
  const check = useCallback(async () => {
    setBlocked(typeof Notification !== 'undefined' && Notification.permission === 'denied');
    try { setOn(Boolean(await currentSubscription())); } catch { setOn(false); }
  }, []);
  useEffect(() => { if (support === 'ready') void check(); }, [support, check]);
  const { busy, notice, run } = useAction(check);

  return (
    <section className="card push-card" aria-labelledby="push-heading">
      <h2 id="push-heading">Notifications</h2>
      {support === 'ready' && (
        <>
          <p className="push-status">
            {on === null ? 'Checking this device…'
              : on ? 'On for this device. New updates appear here even when the portal is closed.'
              : blocked ? 'Blocked for this site. Allow notifications in your browser’s site settings, then turn them on here.'
              : 'Get a notification on this device when something new reaches your Inbox. It shows the title and the first line; for a message, who sent it.'}
          </p>
          <div className="push-actions">
            {on ? (
              <>
                <button type="button" className="btn btn-secondary" disabled={busy}
                  onClick={() => void run(() => rpc('send_test_push'), 'Test sent. It should arrive in a few seconds.')}>Send a test</button>
                <button type="button" className="btn btn-secondary" disabled={busy}
                  onClick={() => void run(turnOffPush, 'Notifications are off for this device.')}>Turn off</button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" disabled={busy || on === null}
                onClick={() => void run(turnOnPush, 'Notifications are on for this device.')}>Turn on for this device</button>
            )}
          </div>
          <Notice notice={notice} />
        </>
      )}
      {support === 'ios-install' && (
        <>
          <p className="push-status">On iPhone and iPad, notifications work once the portal is on your Home Screen:</p>
          <ol>
            <li>Tap the Share button in Safari.</li>
            <li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
            <li>Open the portal from the new icon and come back to this card.</li>
          </ol>
        </>
      )}
      {support === 'unsupported' && <p className="push-status">This browser can’t show notifications. Your Inbox still has every update.</p>}
      {support === 'not-configured' && <p className="push-status">Notifications aren’t switched on for the portal yet. Your Inbox still has every update.</p>}
    </section>
  );
}
