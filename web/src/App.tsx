import type { ComponentType } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { SessionProvider, useSession } from './lib/session';
import { AppShell } from './components/AppShell';
import { LoadingPanel } from './components/States';
import { ConfigMissingScreen, ErrorScreen, NotMemberScreen, SignInScreen } from './pages/AccessScreens';
import { HomePage } from './pages/Home';
import { InboxPage } from './pages/Inbox';
import { ProfilePage } from './pages/Profile';
import { WorkPage } from './pages/Work';
import { OnboardingPage } from './pages/Onboarding';
import { VolunteeringPage } from './pages/Volunteering';
import { ManagementPage } from './pages/Management';
import { MembersPage } from './pages/Members';
import { CouncilPage } from './pages/Council';
import { AdministrationPage } from './pages/Administration';
import { OperationsPage } from './pages/Operations';
import { CampaignsPage } from './pages/Campaigns';
import { FocusPage } from './pages/Focus';
import { WorkspacePage } from './pages/Workspace';
import { DrivesPage } from './pages/Drives';
import { IssuesPage } from './pages/Issues';
import { RequestsPage } from './pages/Requests';
import { WorkflowsPage } from './pages/Workflows';
import { GuidePage } from './pages/Guide';
import { RecordsPage } from './pages/Records';
import { LeavesPage } from './pages/Leaves';
import { ComplaintsPage } from './pages/Complaints';
import { ContributionPage } from './pages/Contribution';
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

const PAGES: Record<string, ComponentType> = {
  '/work': WorkPage, '/onboarding': OnboardingPage, '/volunteering': VolunteeringPage,
  '/management': ManagementPage, '/members': MembersPage, '/administration': AdministrationPage, '/operations': OperationsPage, '/campaigns': CampaignsPage, '/council': CouncilPage, '/focus': FocusPage, '/workspace': WorkspacePage, '/drives': DrivesPage, '/issues': IssuesPage, '/requests': RequestsPage, '/workflows': WorkflowsPage, '/guide': GuidePage, '/records': RecordsPage, '/leaves': LeavesPage, '/complaints': ComplaintsPage, '/contribution': ContributionPage
};

/** Routes only for screens this member may use (same rule as the menu); others fall to "not found". */
function WorkspaceRoutes() {
  const allowed = useNavItems().filter((i) => i.show && PAGES[i.to]);
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/inbox" element={<InboxPage />} />
      <Route path="/profile" element={<ProfilePage />} />
      {allowed.map((i) => { const Page = PAGES[i.to]; return <Route key={i.to} path={i.to} element={<Page />} />; })}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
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
