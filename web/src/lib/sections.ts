import { createContext, type ReactNode } from 'react';

/**
 * Laptops: pages that belong together, shown as tabs beside the page title (owner, 25 Dec 2026).
 * The rail stays as it is; these only save a trip through All pages. The first four a member may
 * open are tabs, the rest sit under More.
 */
export const SECTIONS: string[][] = [
  ['/work', '/workspace', '/submissions', '/library', '/requests', '/campaigns'],
  ['/messages', '/schedule', '/meetings'],
  ['/drives', '/places', '/volunteering', '/volunteers', '/conduct'],
  ['/members', '/team', '/leaves', '/onboarding', '/kpis', '/internships'],
  ['/partners', '/fundraising', '/calendar', '/insights', '/press', '/blog'],
  ['/dashboard', '/council', '/reports', '/issues', '/workflows', '/records', '/administration'],
  ['/profile', '/handbook', '/complaints', '/manual']
];
export const TABS_SHOWN = 4;

/** The section a path is in, or none. /drives/12 belongs with /drives. */
export const sectionOf = (path: string) => SECTIONS.find((s) => s.some((to) => path === to || path.startsWith(`${to}/`))) ?? [];

/** The shell fills this in; the page header shows it. */
export const SectionTabs = createContext<ReactNode>(null);
