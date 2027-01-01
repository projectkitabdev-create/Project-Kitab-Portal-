/**
 * Laptops: pages that belong together, shown as one bar above the page. The shell draws it, not the
 * page, so it stays in one place while pages load and change (owner, 31 Dec 2026). Every page
 * a member may open is in the bar: the marker can only be dragged to what it shows (owner, 1 Jan 2027).
 */
export const SECTIONS: string[][] = [
  ['/work', '/workspace', '/submissions', '/library', '/requests', '/campaigns'],
  ['/messages', '/schedule', '/meetings'],
  ['/drives', '/places', '/volunteering', '/volunteers', '/conduct'],
  ['/members', '/team', '/leaves', '/onboarding', '/kpis', '/internships', '/applicants', '/pulse'],
  ['/partners', '/fundraising', '/calendar', '/insights', '/press', '/blog'],
  ['/dashboard', '/council', '/reports', '/issues', '/workflows', '/records', '/administration'],
  ['/profile', '/handbook', '/complaints', '/manual']
];

/** The section a path is in, or none. /drives/12 belongs with /drives. */
export const sectionOf = (path: string) => SECTIONS.find((s) => s.some((to) => path === to || path.startsWith(`${to}/`))) ?? [];
