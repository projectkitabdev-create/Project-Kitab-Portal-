import { Suspense, lazy, useState } from 'react';
import { CenterPanel, LoadingPanel } from '../components/States';
import { SIGNED_OUT_FLAG } from '../components/AppShell';
import { useSession } from '../lib/session';
import { firstName } from '../lib/labels';
import { lastAccount } from '../lib/lastAccount';
import { VOLUNTEER_URL } from '../lib/volunteer';

/** Reads (once) the name left by Sign out, so the session ends on a kind note. */
function useFarewell(): string | null {
  const [name] = useState(() => {
    try { const v = sessionStorage.getItem(SIGNED_OUT_FLAG); sessionStorage.removeItem(SIGNED_OUT_FLAG); return v; } catch { return null; }
  });
  return name;
}

// The landing loads only for people who are signed out, so members never download it.
const Landing = lazy(() => import('./Landing').then((m) => ({ default: m.Landing })));

/** Signed out: the landing (prototype A), with Google sign-in in its top bar and at its end. */
export function SignInScreen({ notice }: { notice?: string }) {
  const { signIn } = useSession();
  const [busy, setBusy] = useState(false);
  const farewell = useFarewell();
  const [last] = useState(lastAccount);
  return (
    <Suspense fallback={<LoadingPanel title="Project Kitab" detail="Opening the member portal." />}>
      <Landing
        busy={busy}
        notice={notice}
        farewell={farewell ? firstName(farewell) : null}
        continueAs={last ? firstName(last.name) : null}
        onSignIn={(another) => { setBusy(true); void signIn(another).finally(() => setBusy(false)); }}
      />
    </Suspense>
  );
}

export function NotMemberScreen({ email, message }: { email: string; message: string }) {
  const { signOut } = useSession();
  return (
    <CenterPanel label="Access not available" mark="lock">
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

/** Someone with a volunteer account, or who may make one, opened the member portal's address. */
export function VolunteerElsewhereScreen({ email }: { email: string }) {
  const { signOut } = useSession();
  return (
    <CenterPanel label="Volunteers have their own page">
      <h1>Volunteers have their own page</h1>
      <p className="lead">This address is for Project Kitab members. On-field volunteers sign in at volunteer.projectkitab.org.</p>
      <div className="stack">
        <a className="btn btn-primary btn-block" href={VOLUNTEER_URL}>Open the volunteer page</a>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void signOut()}>Sign out and use another account</button>
      </div>
      <p className="notice notice-info">If Project Kitab invited you as a member, use the exact Google account the invitation was sent to.</p>
      {email && <p className="identity">Signed in as {email}</p>}
    </CenterPanel>
  );
}

export function ErrorScreen({ message }: { message: string }) {
  const { signOut } = useSession();
  return (
    <CenterPanel label="Connection problem" mark="error">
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
