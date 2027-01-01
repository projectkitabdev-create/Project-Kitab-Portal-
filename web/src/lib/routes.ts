import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/* Every page except Home loads on demand, so the first visit downloads only the shell and Home.
   A page's code is fetched early when a pointer or keyboard focus lands on a link to it
   (see usePrefetchOnIntent), so opening it from the menu still feels instant. */

type Loader = () => Promise<ComponentType>;
const page = <M,>(load: () => Promise<M>, pick: (m: M) => ComponentType): Loader => () => load().then(pick);

const LOADERS: Record<string, Loader> = {
  '/inbox': page(() => import('../pages/Inbox'), (m) => m.InboxPage),
  '/profile': page(() => import('../pages/Profile'), (m) => m.ProfilePage),
  '/work': page(() => import('../pages/Work'), (m) => m.WorkPage),
  '/onboarding': page(() => import('../pages/Onboarding'), (m) => m.OnboardingPage),
  '/volunteering': page(() => import('../pages/Volunteering'), (m) => m.VolunteeringPage),
  '/volunteers': page(() => import('../pages/Volunteers'), (m) => m.VolunteersPage),
  '/members': page(() => import('../pages/Members'), (m) => m.MembersPage),
  '/administration': page(() => import('../pages/Administration'), (m) => m.AdministrationPage),
  '/dashboard': page(() => import('../pages/Dashboard'), (m) => m.DashboardPage),
  '/joint-onboarding': page(() => import('../pages/JointOnboarding'), (m) => m.JointOnboardingPage),
  '/campaigns': page(() => import('../pages/Campaigns'), (m) => m.CampaignsPage),
  '/council': page(() => import('../pages/Council'), (m) => m.CouncilPage),
  '/team': page(() => import('../pages/Team'), (m) => m.TeamPage),
  '/focus': page(() => import('../pages/Focus'), (m) => m.FocusPage),
  '/workspace': page(() => import('../pages/Workspace'), (m) => m.WorkspacePage),
  '/drives': page(() => import('../pages/Drives'), (m) => m.DrivesPage),
  '/issues': page(() => import('../pages/Issues'), (m) => m.IssuesPage),
  '/requests': page(() => import('../pages/Requests'), (m) => m.RequestsPage),
  '/workflows': page(() => import('../pages/Workflows'), (m) => m.WorkflowsPage),
  '/manual': page(() => import('../pages/Manual'), (m) => m.ManualPage),
  '/records': page(() => import('../pages/Records'), (m) => m.RecordsPage),
  '/leaves': page(() => import('../pages/Leaves'), (m) => m.LeavesPage),
  '/complaints': page(() => import('../pages/Complaints'), (m) => m.ComplaintsPage),
  '/reports': page(() => import('../pages/Reports'), (m) => m.ReportsPage),
  '/fundraising': page(() => import('../pages/Fundraising'), (m) => m.FundraisingPage),
  '/partners': page(() => import('../pages/Partners'), (m) => m.PartnersPage),
  '/kpis': page(() => import('../pages/MemberKpis'), (m) => m.MemberKpisPage),
  '/press': page(() => import('../pages/Press'), (m) => m.PressPage),
  '/blog': page(() => import('../pages/Blog'), (m) => m.BlogPage),
  '/search': page(() => import('../pages/Search'), (m) => m.SearchPage),
  '/library': page(() => import('../pages/Library'), (m) => m.LibraryPage),
  '/handbook': page(() => import('../pages/Handbook'), (m) => m.HandbookPage),
  '/submissions': page(() => import('../pages/Submissions'), (m) => m.SubmissionsPage),
  '/meetings': page(() => import('../pages/Meetings'), (m) => m.MeetingsPage),
  '/schedule': page(() => import('../pages/Schedule'), (m) => m.SchedulePage),
  '/calendar': page(() => import('../pages/Calendar'), (m) => m.CalendarPage),
  '/insights': page(() => import('../pages/Insights'), (m) => m.InsightsPage),
  '/places': page(() => import('../pages/Places'), (m) => m.PlacesPage),
  '/internships': page(() => import('../pages/Internships'), (m) => m.InternshipsPage),
  '/messages': page(() => import('../pages/Messages'), (m) => m.MessagesPage),
  '/conduct': page(() => import('../pages/Conduct'), (m) => m.ConductPage),
  '/applicants': page(() => import('../pages/Applicants'), (m) => m.ApplicantsPage),
  '/pulse': page(() => import('../pages/Pulse'), (m) => m.PulsePage),
  '/verify': page(() => import('../pages/Verify'), (m) => m.VerifyPage)
};

/** Lazy components, made once per path so React keeps their state between renders. */
export const PAGES: Record<string, LazyExoticComponent<ComponentType>> = Object.fromEntries(
  Object.entries(LOADERS).map(([path, load]) => [path, lazy(() => load().then((C) => ({ default: C })))])
);

const started = new Set<string>();
/** Starts downloading a page's code. Safe to call often: each page is fetched once. */
export function prefetch(path: string): void {
  const load = LOADERS[path];
  if (!load || started.has(path)) return;
  started.add(path);
  load().catch(() => started.delete(path));
}
