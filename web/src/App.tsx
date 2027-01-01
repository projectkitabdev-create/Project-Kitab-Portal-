import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { SessionProvider, useSession } from './lib/session';
import { AppShell } from './components/AppShell';
import { CenterPanel, LoadingPanel } from './components/States';
import { PageSkeleton } from './components/Skeleton';
import { rpc } from './lib/data';
import { messageFor } from './lib/errors';
import { installInteractionSounds } from './lib/sound';
import { captureJoinLink, clearJoinCode, pendingJoinCode, type JointState } from './lib/joint';
import { ConfigMissingScreen, ErrorScreen, NotMemberScreen, SignInScreen, VolunteerElsewhereScreen } from './pages/AccessScreens';
import { HomePage } from './pages/Home';
import { PAGES, prefetch } from './lib/routes';
import { useNavItems } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveNotifications } from './lib/liveNotifications';
import { MessageAlerts } from './components/MessageAlerts';
import { UpdateNotice } from './components/UpdateNotice';
import { WhatsNewGate } from './components/WhatsNewGate';
import { markNewsSeen } from './lib/whatsNew';
import { PhoneSetupGate } from './components/PhoneSetup';
import { finishArrival, takeArrival } from './lib/arrival';
import { firstName } from './lib/labels';
import { isApplyPage } from './lib/recruitment';
import { TeamTourGate } from './components/team/TeamTourGate';

// Shown once per member, so its code and styles load only when it is needed.
const PortalIntro = lazy(() => import('./components/intro/PortalIntro').then((m) => ({ default: m.PortalIntro })));
// The public apply page (/apply) and a parent's page: no member session, so nothing of the portal starts.
const ApplyApp = lazy(() => import('./apply/ApplyApp').then((m) => ({ default: m.ApplyApp })));
const applying = isApplyPage();
const Arrival = lazy(() => import('./components/Arrival').then((m) => ({ default: m.Arrival })));
const JointLobby = lazy(() => import('./components/joint/JointLobby').then((m) => ({ default: m.JointLobby })));

// A joint onboarding link (/join/JNT-…) is kept for this tab before anything else runs, so it
// survives the Google sign-in round trip.
captureJoinLink();
// Small press and switch sounds across the portal (on by default; Profile turns them off).
installInteractionSounds();

function NotFoundPage() {
  return (
    <div className="page card state is-notfound">
      <h1>Page not found</h1>
      <p>That page doesn’t exist. Check the address, or go back to Today.</p>
      <Link className="btn btn-primary" to="/">Go to Today</Link>
    </div>
  );
}

/** Fetch a page's code as soon as the pointer or keyboard focus reaches a link to it, and,
    once the browser is idle, the pages a member opens every day. */
function usePrefetchOnIntent() {
  useEffect(() => {
    const onIntent = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (a && a.origin === window.location.origin) prefetch(a.pathname);
    };
    const opts = { passive: true, capture: true } as const;
    for (const type of ['pointerover', 'focusin', 'touchstart']) document.addEventListener(type, onIntent, opts);
    const idle = () => { prefetch('/work'); prefetch('/inbox'); };
    // Older Safari has no requestIdleCallback; a short timer stands in for it there.
    const hasIdle = typeof window.requestIdleCallback === 'function';
    const id = hasIdle ? window.requestIdleCallback(idle, { timeout: 4000 }) : setTimeout(idle, 2500);
    return () => {
      for (const type of ['pointerover', 'focusin', 'touchstart']) document.removeEventListener(type, onIntent, opts);
      if (hasIdle) window.cancelIdleCallback(id as number); else clearTimeout(id);
    };
  }, []);
}

/** Routes only for screens this member may use (same rule as the menu); others fall to "not found". */
function WorkspaceRoutes() {
  const allowed = useNavItems().filter((i) => i.show && PAGES[i.to] && i.to !== '/inbox' && i.to !== '/profile' && i.to !== '/internships' && i.to !== '/conduct' && i.to !== '/pulse' && i.to !== '/applicants');
  const Verify = PAGES['/verify'];
  usePrefetchOnIntent();
  const Inbox = PAGES['/inbox'];
  const Profile = PAGES['/profile'];
  const Internships = PAGES['/internships'];
  const Conduct = PAGES['/conduct'];
  const Pulse = PAGES['/pulse'];
  const Applicants = PAGES['/applicants'];
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname}>
      <Suspense fallback={<PageSkeleton label="Opening the page" />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/internships" element={<Internships />} />
          <Route path="/conduct" element={<Conduct />} />
          <Route path="/pulse" element={<Pulse />} />
          {/* Any member can be an interviewer, so the page opens for all; the server decides what it shows. */}
          <Route path="/applicants" element={<Applicants />} />
          <Route path="/verify/:memberId" element={<Verify />} />
          {/* Pages folded into others (12 Dec 2026): old links and bookmarks still land. */}
          <Route path="/operations" element={<Navigate to="/dashboard?view=operations" replace />} />
          <Route path="/management" element={<Navigate to="/workspace?view=review" replace />} />
          <Route path="/guide" element={<Navigate to="/manual" replace />} />
          <Route path="/contribution" element={<Navigate to="/volunteering?view=record" replace />} />
          {allowed.map((i) => { const Page = PAGES[i.to]; return <Route key={i.to} path={i.to} element={<Page />} />; })}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

function Gate() {
  const { state } = useSession();
  switch (state.status) {
    case 'config-missing': return <ConfigMissingScreen />;
    case 'loading': return <LoadingPanel title="Connecting your workspace" detail="Verifying your Project Kitab membership." />;
    case 'signed-out': return <SignInScreen notice={state.notice} />;
    case 'not-member': return <NotMemberScreen email={state.email} message={state.message} />;
    case 'volunteer': return <VolunteerElsewhereScreen email={state.email} />;
    case 'error': return <ErrorScreen message={state.message} />;
    case 'ready':
      return <PhoneSetupGate><IntroGate /></PhoneSetupGate>;
  }
}

/**
 * Every member walks through the portal intro once, on their first sign-in, before the
 * portal opens. If their progress cannot be read, the portal opens anyway: a network fault
 * must never lock anyone out.
 */
function IntroGate() {
  const { state: session } = useSession();
  // Just back from Google sign-in: the Lid off arrival plays over the portal as it opens. Not after
  // the first-time intro or a joint lobby, which are their own welcome.
  const [arrive, setArrive] = useState(takeArrival);
  const [intro, setIntro] = useState<{ status: 'loading' } | { status: 'open'; stopsDone: string[] } | { status: 'done' }>({ status: 'loading' });
  // A joint onboarding lobby comes first: from the link just opened, or one the member is
  // already waiting in (so a reload goes back to it). Like the intro, a fault fails open.
  const [joint, setJoint] = useState<{ status: 'loading' } | { status: 'none' } | { status: 'lobby'; state: JointState } | { status: 'error'; message: string }>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    const code = pendingJoinCode();
    const call = code ? rpc<JointState>('joint_session_join', { p_session_id: code }) : rpc<JointState | null>('joint_session_current');
    call.then((s) => { if (live) setJoint(s?.sessionId && s.status !== 'ended' ? { status: 'lobby', state: s } : { status: 'none' }); },
      (e) => { if (live) setJoint(code ? { status: 'error', message: messageFor(e, 'That joint onboarding link could not be opened.') } : { status: 'none' }); })
      .finally(() => clearJoinCode());
    return () => { live = false; };
  }, []);
  const endArrival = useCallback(() => { finishArrival(); setArrive(false); }, []);
  const leaveLobby = useCallback(() => setJoint({ status: 'none' }), []);
  useEffect(() => {
    let live = true;
    supabase.from('portal_intro').select('stops_done, completed_at').maybeSingle()
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { setIntro({ status: 'done' }); return; }
        const row = data as { stops_done: string[] | null; completed_at: string | null } | null;
        setIntro(row?.completed_at ? { status: 'done' } : { status: 'open', stopsDone: row?.stops_done ?? [] });
      }, () => { if (live) setIntro({ status: 'done' }); });
    return () => { live = false; };
  }, []);
  useEffect(() => { if (intro.status === 'open' || joint.status === 'lobby') { finishArrival(); setArrive(false); } }, [intro.status, joint.status]);
  if (intro.status === 'loading' || joint.status === 'loading') return <LoadingPanel title="Connecting your workspace" detail="Opening the portal." />;
  if (joint.status === 'lobby') {
    return (
      <Suspense fallback={<LoadingPanel title="Connecting your workspace" detail="Opening the lobby." />}>
        <JointLobby initial={joint.state} onEntered={leaveLobby} />
      </Suspense>
    );
  }
  if (joint.status === 'error') {
    return (
      <CenterPanel label="Joint onboarding">
        <h1>Joint onboarding</h1>
        <p>{joint.message}</p>
        <button type="button" className="btn btn-primary" onClick={leaveLobby}>Go into the portal</button>
      </CenterPanel>
    );
  }
  if (intro.status === 'open') {
    return (
      <Suspense fallback={<LoadingPanel title="Connecting your workspace" detail="Opening the portal." />}>
        <PortalIntro stopsDone={intro.stopsDone} onFinished={() => { markNewsSeen(); setIntro({ status: 'done' }); }} />
      </Suspense>
    );
  }
  return (
    <AppShell>
      <LiveNotifications />
      <MessageAlerts />
      <WorkspaceRoutes />
      {!arrive && <TeamTourGate />}
      {!arrive && <WhatsNewGate />}
      {arrive && (
        <Suspense fallback={<div className="ar-pre" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: '#071721' }} />}>
          <Arrival name={session.status === 'ready' ? firstName(session.profile.member.displayName) : 'Member'} onDone={endArrival} />
        </Suspense>
      )}
    </AppShell>
  );
}

export function App() {
  if (applying) return <Suspense fallback={null}><ApplyApp /></Suspense>;
  return (
    <BrowserRouter>
      <SessionProvider>
        <Gate />
      </SessionProvider>
      <UpdateNotice />
    </BrowserRouter>
  );
}
