import { useState } from 'react';
import { CenterPanel } from '../components/States';
import { SIGNED_OUT_FLAG } from '../components/AppShell';
import { useSession } from '../lib/session';
import { firstName } from '../lib/labels';

/** Reads (once) the name left by Sign out, so the session ends on a kind note. */
function useFarewell(): string | null {
  const [name] = useState(() => {
    try { const v = sessionStorage.getItem(SIGNED_OUT_FLAG); sessionStorage.removeItem(SIGNED_OUT_FLAG); return v; } catch { return null; }
  });
  return name;
}

export function SignInScreen({ notice }: { notice?: string }) {
  const { signIn } = useSession();
  const [busy, setBusy] = useState(false);
  const farewell = useFarewell();
  return (
    <CenterPanel label="Sign in">
      {farewell ? (
        <p className="farewell" role="status">
          <svg viewBox="0 0 40 40" width="32" height="32" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M13 20.5l4.6 4.6L27.5 15" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          You’ve signed out. See you soon, {firstName(farewell)}.
        </p>
      ) : null}
      <h1>{farewell ? 'Sign in again' : 'Every hand, a book.'}</h1>
      {!farewell && <p className="page-context">Member portal</p>}
      {!farewell && <p className="tagline signin-tagline" lang="hi-Latn">har haath mein kitab</p>}
      <p className="lead">Sign in with the Google account linked to your Project Kitab membership.</p>
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={busy}
        onClick={() => { setBusy(true); void signIn().finally(() => setBusy(false)); }}
      >
        {busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      {notice && <p className="notice notice-error" role="alert">{notice}</p>}
      <p className="fine">Signing in does not by itself grant access. Only members invited by Project Kitab can enter.</p>
    </CenterPanel>
  );
}

export function NotMemberScreen({ email, message }: { email: string; message: string }) {
  const { signOut } = useSession();
  return (
    <CenterPanel label="Access not available">
      <h1>Access not available yet</h1>
      <p className="page-context">Member access</p>
      <p className="lead">{message}</p>
      {email && <p className="identity">Signed in as {email}</p>}
      <p className="notice notice-info">
        If you were invited, make sure you chose the exact Google account the invitation was sent to.
        Otherwise, ask Project Kitab HR to invite you.
      </p>
      <button type="button" className="btn btn-secondary btn-block" style={{ marginTop: 'var(--sp-5)' }} onClick={() => void signOut()}>
        Sign out and use another account
      </button>
    </CenterPanel>
  );
}

export function ErrorScreen({ message }: { message: string }) {
  const { signOut } = useSession();
  return (
    <CenterPanel label="Connection problem">
      <h1>We couldn’t open your workspace</h1>
      <p className="lead" role="alert">{message}</p>
      <div className="stack">
        <button type="button" className="btn btn-primary btn-block" onClick={() => window.location.reload()}>Try again</button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void signOut()}>Sign out</button>
      </div>
    </CenterPanel>
  );
}

export function ConfigMissingScreen() {
  return (
    <CenterPanel label="Setup incomplete">
      <h1>Portal setup is incomplete</h1>
      <p className="lead">
        This copy of the portal was built without its Supabase settings. The technical administrator needs to add
        VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the hosting environment and redeploy.
      </p>
    </CenterPanel>
  );
}
