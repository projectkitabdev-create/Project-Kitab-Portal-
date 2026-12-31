import { Suspense, lazy, useState } from 'react';
import { supabase } from '../lib/supabase';
import { rpc, rows, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { formatDateTime } from '../lib/labels';
import type { JointState } from '../lib/joint';
import { PageHeader } from '../components/Ui';
import { ErrorState, LoadingPanel } from '../components/States';
import { SkeletonList } from '../components/Skeleton';

const JointLobby = lazy(() => import('../components/joint/JointLobby').then((m) => ({ default: m.JointLobby })));

type OpenSession = { session_id: string; created_at: string; expires_at: string };

/* Joint onboarding, for Integrated Operations and every role above it: open a session, share
   its link, and start everyone's first visit to the portal together. */
export function JointOnboardingPage() {
  const { data, error, loading, reload } = useLoad(() => rows<OpenSession>(
    supabase.from('joint_sessions').select('session_id, created_at, expires_at').eq('status', 'open')
      .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1)), []);
  const [lobby, setLobby] = useState<JointState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const open = data?.[0];

  async function openLobby() {
    setBusy(true); setFailed('');
    try { setLobby(await rpc<JointState>('joint_session_open')); }
    catch (e) { setFailed(messageFor(e, 'The session could not be opened.')); }
    finally { setBusy(false); }
  }
  const close = () => { setLobby(null); void reload(); };

  return (
    <div className="page box">
      <PageHeader title="Joint onboarding"
        lead="Bring new members into the portal together. Everyone opens one link, waits on the same street, and goes in at the same moment when you start." />
      {error && !data ? <ErrorState message={error} onRetry={() => void reload()} />
        : loading && !data ? <SkeletonList label="Loading your sessions" count={1} />
        : (
          <section className="card joint-card" aria-labelledby="joint-how">
            <h2 id="joint-how">How it works</h2>
            <ol className="joint-steps">
              <li><strong>Open a session.</strong> You get one link, good for 24 hours.</li>
              <li><strong>Send the link</strong> to the people joining. They sign in with their Google account and wait together; each one lights a window on the street.</li>
              <li><strong>Start together</strong> when everyone is there. Every screen counts down 3, 2, 1, the sun comes up, and they go into the portal. Anyone who opens the link up to 10 minutes later still goes in.</li>
            </ol>
            <p className="muted">
              {open ? `Your session has been open since ${formatDateTime(open.created_at)}.` : 'You have no open session.'}
            </p>
            <div className="joint-actions">
              <button type="button" className="btn btn-primary" onClick={() => void openLobby()} disabled={busy}>
                {open ? 'Open the lobby' : 'Open a session'}
              </button>
            </div>
            {failed && <p className="notice notice-error" role="alert">{failed}</p>}
          </section>
        )}
      {lobby && (
        <Suspense fallback={<LoadingPanel title="Opening the lobby" detail="Lighting the street." />}>
          <JointLobby initial={lobby} onEntered={close} onClose={close} />
        </Suspense>
      )}
    </div>
  );
}
