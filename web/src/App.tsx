import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { SessionProvider, useSession } from './lib/session';
import { AppShell } from './components/AppShell';
import { LoadingPanel } from './components/States';
import { ConfigMissingScreen, ErrorScreen, NotMemberScreen, SignInScreen } from './pages/AccessScreens';
import { HomePage } from './pages/Home';
import { InboxPage } from './pages/Inbox';
import { ProfilePage } from './pages/Profile';

function NotFoundPage() {
  return (
    <div className="page card state">
      <h1>Page not found</h1>
      <p>That page doesn’t exist, or it hasn’t been rebuilt yet.</p>
      <Link className="btn btn-primary" to="/">Go to Home</Link>
    </div>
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
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/inbox" element={<InboxPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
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
