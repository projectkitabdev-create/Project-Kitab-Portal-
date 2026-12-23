import { useState } from 'react';
import { useSession } from '../lib/session';
import { messageFor } from '../lib/errors';

/** Profile → Signed-in devices. "Sign out" in the menu leaves this device only; this is for a lost
    phone or a shared computer someone forgot to sign out of. */
export function DevicesSetting() {
  const { signOutEverywhere } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function leave() {
    if (!window.confirm('Sign out of the portal on every phone and computer, including this one?')) return;
    setBusy(true); setError(null);
    try { await signOutEverywhere(); } catch (e) {
      setError(messageFor(e, 'We could not sign out your other devices. Check your connection and try again.'));
      setBusy(false);
    }
  }
  return (
    <section className="card devices-card" aria-labelledby="devices-heading">
      <h2 id="devices-heading">Signed-in devices</h2>
      <p className="push-status">You stay signed in on each device until you sign out there. If you lose a phone, sign out everywhere: other devices close within an hour and stop getting notifications.</p>
      <div className="push-actions">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void leave()}>{busy ? 'Signing out…' : 'Sign out everywhere'}</button>
      </div>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
    </section>
  );
}
