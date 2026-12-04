import { Suspense, useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { SessionProvider, useSession } from './lib/session';
import { AppShell } from './components/AppShell';
import { LoadingPanel, SkeletonList } from './components/States';
import { ConfigMissingScreen, ErrorScreen, NotMemberScreen, SignInScreen } from './pages/AccessScreens';
import { HomePage } from './pages/Home';
import { PAGES, prefetch } from './lib/routes';
import { useNavItems } from './components/AppShell';

function NotFoundPage() {
  return (
    <div className="page card state">
      <h1>Page not found</h1>
      <p>That page doesn’t exist, or it hasn’t been rebuilt yet.</p>
      <Link className="btn btn-primary" to="/">Go to Home</Link>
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
  const allowed = useNavItems().filter((i) => i.show && PAGES[i.to] && i.to !== '/inbox' && i.to !== '/profile');
  const Verify = PAGES['/verify'];
  usePrefetchOnIntent();
  const Inbox = PAGES['/inbox'];
  const Profile = PAGES['/profile'];
  return (
    <Suspense fallback={<div className="page"><SkeletonList label="Opening the page" /></div>}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/verify/:memberId" element={<Verify />} />
        {allowed.map((i) => { const Page = PAGES[i.to]; return <Route key={i.to} path={i.to} element={<Page />} />; })}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

function Gate() {
  const { state } = useSession();
  switch (state.status) {
    case 'config-missing': return <ConfigMissingScreen />;
    case 'loading': return <LoadingPanel title="Connecting your workspace" detail="Verifying your Project Kitab membership." />;
    case 'signed-out': return <SignInScreen notice={state.notice} />;
    case 'not-member': return <NotMemberScreen email={state.email} message={state.message} />;
    case 'error': return <ErrorScreen message={state.message} />;
    case 'ready':
      return (
        <AppShell>
          <WorkspaceRoutes />
        </AppShell>
      );
  }
}

export function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Gate />
      </SessionProvider>
    </BrowserRouter>
  );
}
