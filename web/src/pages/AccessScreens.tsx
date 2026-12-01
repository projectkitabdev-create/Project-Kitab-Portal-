import { useState } from 'react';
import { CenterPanel } from '../components/States';
import { useSession } from '../lib/session';

export function SignInScreen({ notice }: { notice?: string }) {
  const { signIn } = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <CenterPanel label="Sign in">
      <p className="eyebrow">Member portal</p>
      <h1>One organisation. One workspace.</h1>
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
      <p className="eyebrow">Member access</p>
      <h1>Access not available yet</h1>
      <p className="lead">{message}</p>
      {email && <p className="identity">Signed in as {email}</p>}
      <p className="notice notice-info">
        If you were invited, make sure you chose the exact Google account the invitation was sent to.
        Otherwise, ask Project Kitab HR to invite you.
      </p>
      <button type="button" className="btn btn-secondary btn-block" style={{ marginTop: 'var(--sp-4)' }} onClick={() => void signOut()}>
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
