import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { rpc } from '../lib/data';
import { currentSubscription, pushSupport, turnOnPush } from '../lib/push';
import { canPromptInstall, isIos, isLater, isPhone, isStandalone, onInstallPromptChange, promptInstall, setLater } from '../lib/phoneSetup';
import { CenterPanel, LoadingPanel } from './States';

type Step = 'checking' | 'install' | 'push' | 'done';

/**
 * Phones only (owner, 12 Dec 2026). Before anything else after signing in:
 *  1. In a phone browser: how to add the portal to the Home Screen, until the member has opened
 *     it from the Home Screen once (recorded by api.mark_app_installed, migration 7100).
 *  2. In the installed app: "Turn on notifications", until this device has them on.
 * "Not now" skips a step for this visit only. Faults fail open: the portal always opens.
 */
export function PhoneSetupGate({ children }: { children: ReactNode }) {
  const [step, setStep] = useState<Step>(() => (isPhone() ? 'checking' : 'done'));

  useEffect(() => {
    if (step !== 'checking') return;
    let live = true;
    const decide = async (): Promise<Step> => {
      if (isStandalone()) {
        void rpc('mark_app_installed').catch(() => { /* offline: next launch */ });
        return (await needsPush()) ? 'push' : 'done';
      }
      if (isLater('install')) return 'done';
      const { data, error } = await supabase.from('app_installs').select('member_id').maybeSingle();
      return error || data ? 'done' : 'install';
    };
    decide().then((s) => { if (live) setStep(s); }, () => { if (live) setStep('done'); });
    return () => { live = false; };
  }, [step]);

  if (step === 'checking') return <LoadingPanel title="Connecting your workspace" detail="Opening the portal." />;
  if (step === 'install') return <InstallScreen onLater={() => { setLater('install'); setStep('done'); }} />;
  if (step === 'push') return <PushScreen onDone={() => setStep('done')} onLater={() => { setLater('push'); setStep('done'); }} />;
  return <>{children}</>;
}

/** Notifications can be turned on here and are not on yet (and the member did not say "Not now"). */
async function needsPush(): Promise<boolean> {
  if (isLater('push') || pushSupport() !== 'ready') return false;
  if (Notification.permission !== 'granted') return true;
  try { return !(await currentSubscription()); } catch { return false; }
}

const ShareIcon = () => (
  <svg className="setup-glyph" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3v12M8 7l4-4 4 4" /><path d="M7 10H5.5A1.5 1.5 0 0 0 4 11.5v8A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H17" />
  </svg>
);
const MenuIcon = () => (
  <svg className="setup-glyph" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
    <circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" />
  </svg>
);

function InstallScreen({ onLater }: { onLater: () => void }) {
  const ios = isIos();
  const canPrompt = useSyncExternalStore(onInstallPromptChange, canPromptInstall);
  const [installed, setInstalled] = useState(false);
  const install = async () => { if ((await promptInstall()) === 'accepted') setInstalled(true); };

  return (
    <CenterPanel label="Add the portal to your Home Screen">
      <h1>Add the portal to your Home Screen</h1>
      <p className="lead">It opens full screen like an app, stays signed in, and can send you notifications.</p>
      {installed ? (
        <p className="setup-done" role="status">Installed. Open <strong>Kitab Portal</strong> from your Home Screen and sign in there.</p>
      ) : ios ? (
        <ol className="setup-steps">
          <li>Tap <span className="setup-key"><ShareIcon /> Share</span> in your browser’s toolbar.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
          <li>Open <strong>Kitab Portal</strong> from your Home Screen and sign in there.</li>
        </ol>
      ) : canPrompt ? (
        <div className="stack">
          <button type="button" className="btn btn-primary setup-wide" onClick={() => void install()}>Install the app</button>
          <p className="setup-note">Then open <strong>Kitab Portal</strong> from your Home Screen and sign in there.</p>
        </div>
      ) : (
        <ol className="setup-steps">
          <li>Tap <span className="setup-key"><MenuIcon /> the menu</span> at the top right of your browser.</li>
          <li>Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>, then <strong>Install</strong>.</li>
          <li>Open <strong>Kitab Portal</strong> from your Home Screen and sign in there.</li>
        </ol>
      )}
      <button type="button" className="btn btn-text setup-later" onClick={onLater}>Not now, continue in the browser</button>
      <p className="fine">You’ll see this each time you sign in on a phone browser, until you’ve opened the portal from your Home Screen once.</p>
    </CenterPanel>
  );
}

function PushScreen({ onDone, onLater }: { onDone: () => void; onLater: () => void }) {
  const [blocked, setBlocked] = useState(() => Notification.permission === 'denied');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnOn = async () => {
    setBusy(true); setError(null);
    try { await turnOnPush(); onDone(); }
    catch (e) {
      if (e instanceof Error && e.message === 'PUSH_PERMISSION_DENIED') setBlocked(true);
      else if (!(e instanceof Error && e.message === 'PUSH_PERMISSION_DISMISSED')) setError('Notifications could not be turned on. Check your connection and try again.');
      setBusy(false);
    }
  };

  return (
    <CenterPanel label="Turn on notifications">
      <h1>Turn on notifications</h1>
      <p className="lead">Hear about a new task, a message that mentions you, or a decision on your request, even when the portal is closed. A notification shows only its title and first line.</p>
      {blocked ? (
        <p className="setup-done" role="status">
          Notifications are blocked for the portal on this phone. {isIos()
            ? <>Open <strong>Settings</strong>, tap <strong>Notifications</strong>, then <strong>Kitab Portal</strong>, and turn on <strong>Allow Notifications</strong>.</>
            : <>Press and hold the <strong>Kitab Portal</strong> icon, tap <strong>App info</strong>, then <strong>Notifications</strong>, and turn them on.</>}
        </p>
      ) : (
        <button type="button" className="btn btn-primary setup-wide" disabled={busy} onClick={() => void turnOn()}>{busy ? 'Turning on…' : 'Turn on notifications'}</button>
      )}
      {error && <p className="setup-error" role="alert">{error}</p>}
      <button type="button" className="btn btn-text setup-later" onClick={onLater}>{blocked ? 'Continue' : 'Not now'}</button>
      <p className="fine">You can change this any time in Profile, under Notifications.</p>
    </CenterPanel>
  );
}
