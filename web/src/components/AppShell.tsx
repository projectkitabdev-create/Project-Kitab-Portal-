import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { initials, primaryRoleLabel } from '../lib/labels';
import { installEdgeRubberBand, reducedMotion, rubber, springBack } from '../lib/motion';
import { useIsVolunteeringReviewer } from '../pages/Volunteering';
import { useManagedDepartments } from '../pages/Management';
import { useCanSeeMembers } from '../pages/Members';
import { useCanSeeCouncil } from '../pages/Council';
import { useCanSeeAdministration } from '../pages/Administration';
import { useCanSeeOperations } from '../pages/Operations';
import { useCanSeeCampaigns } from '../pages/Campaigns';

export type NavGroup = 'mine' | 'organisation';
type NavItem = { to: string; label: string; hint: string; group: NavGroup; badge?: number; show: boolean };

/** Set just before signing out, so the sign-in screen can close the session warmly. */
export const SIGNED_OUT_FLAG = 'pk-signed-out';

/**
 * Navigation lists ONLY screens that exist and that the member may use, in two groups
 * (their own things, then the organisation's) so there are fewer choices to scan.
 * Visibility is a convenience; the database enforces every permission.
 */
export function useNavItems(): NavItem[] {
  const profile = useProfile();
  const { can } = useSession();
  const reviewer = useIsVolunteeringReviewer();
  const managed = useManagedDepartments();
  const members = useCanSeeMembers();
  const council = useCanSeeCouncil();
  const administration = useCanSeeAdministration();
  const operations = useCanSeeOperations();
  const campaigns = useCanSeeCampaigns();
  return [
    { to: '/', label: 'Home', hint: 'Your next step', group: 'mine', show: true },
    { to: '/inbox', label: 'Inbox', hint: 'Updates addressed to you', group: 'mine', badge: profile.unreadNotifications, show: true },
    { to: '/work', label: 'My work', hint: 'Assignments and submissions', group: 'mine', show: can('work.read.self') },
    { to: '/workspace', label: 'Workspace', hint: 'Your department’s board', group: 'mine', show: can('work.read.self') },
    { to: '/onboarding', label: 'Onboarding', hint: 'Your induction checklist', group: 'mine', show: can('onboarding.read.self') },
    { to: '/requests', label: 'Requests', hint: 'Ask another department', group: 'mine', show: profile.departments.length > 0 },
    { to: '/drives', label: 'Drives', hint: 'Sign up, attendance and hours', group: 'mine', show: can('volunteer.hours.submit.self') || can('work.assign.all') || profile.capabilities.some((c) => c.code === 'work.assign.department') },
    { to: '/volunteering', label: 'Volunteering', hint: 'Log hours and certificates', group: 'mine', show: can('volunteer.hours.read.self') || reviewer },
    { to: '/guide', label: 'Getting started', hint: 'A tour of the portal', group: 'mine', show: true },
    { to: '/focus', label: 'Focus', hint: 'A timer with music', group: 'mine', show: true },
    { to: '/profile', label: 'My profile', hint: 'Roles and departments', group: 'mine', show: true },
    { to: '/workflows', label: 'Workflows', hint: 'Design and approve workflows', group: 'organisation', show: profile.roles.some((r) => ['department_director', 'department_manager', 'acting_manager', 'integrated_operations', 'executive_council', 'managing_trustee', 'hr_admin'].includes(r.roleCode)) },
    { to: '/issues', label: 'Issues', hint: 'The escalation ladder', group: 'organisation', show: profile.roles.some((r) => ['department_director', 'department_manager', 'acting_manager', 'integrated_operations', 'integrated_operations_director', 'executive_council', 'managing_trustee', 'hr_admin'].includes(r.roleCode)) },
    { to: '/management', label: 'Department management', hint: 'Assign and review work', group: 'organisation', show: can('work.read.all') || can('work.assign.all') || managed.length > 0 },
    { to: '/members', label: 'Members', hint: 'Invite and review members', group: 'organisation', show: members },
    { to: '/campaigns', label: 'Campaigns', hint: 'Plans and deliverables', group: 'organisation', show: campaigns },
    { to: '/operations', label: 'Operations', hint: 'What needs attention', group: 'organisation', show: operations },
    { to: '/administration', label: 'Administration', hint: 'Structure and role templates', group: 'organisation', show: administration },
    { to: '/council', label: 'Council', hint: 'Votes, policy and decisions', group: 'organisation', show: council }
  ];
}

const GROUP_LABELS: Record<NavGroup, string> = { mine: 'Your space', organisation: 'Organisation' };

export function AppShell({ children }: { children: ReactNode }) {
  const profile = useProfile();
  const { signOut } = useSession();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const ribbonRef = useRef<HTMLSpanElement>(null);
  const items = useNavItems().filter((i) => i.show);
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const groups = (['mine', 'organisation'] as NavGroup[]).map((g) => ({ g, items: items.filter((i) => i.group === g) })).filter((x) => x.items.length);

  // On every route change (not the first page load): close the mobile menu and move
  // focus to the new page so keyboard and screen-reader users land on the content.
  // On first load focus stays at the top, so the first Tab reaches the skip link.
  const firstRender = useRef(true);
  useEffect(() => {
    setMenuOpen(false);
    if (firstRender.current) { firstRender.current = false; return; }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Escape closes the mobile menu and returns focus to its button.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenuOpen(false); menuButtonRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  // Pulling the page past its top or bottom on a phone stretches and springs back.
  useEffect(() => (contentRef.current ? installEdgeRubberBand(contentRef.current) : undefined), []);

  // The bookmark ribbon follows the current page: leading edge first, trailing edge a beat later.
  const lastTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    const nav = navRef.current; const ribbon = ribbonRef.current;
    if (!nav || !ribbon) return;
    const place = () => {
      const active = nav.querySelector<HTMLElement>('.nav-link[aria-current="page"]');
      if (!active) { ribbon.classList.remove('is-ready'); return; }
      const box = nav.getBoundingClientRect(); const r = active.getBoundingClientRect();
      const top = r.top - box.top + 8; const bottom = box.bottom - r.bottom + 8;
      const prev = lastTop.current;
      const down = prev !== null && top > prev;
      ribbon.style.setProperty('--rb-top-delay', down ? '60ms' : '0ms');
      ribbon.style.setProperty('--rb-bottom-delay', down || prev === null ? '0ms' : '60ms');
      ribbon.style.top = `${top}px`;
      ribbon.style.bottom = `${bottom}px`;
      ribbon.classList.add('is-ready');
      lastTop.current = top;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [location.pathname, items.length]);

  // Drag the drawer shut (follows the finger); dragging further open rubber-bands.
  useEffect(() => {
    const el = sidebarRef.current;
    if (!el || !menuOpen) return;
    let startX = 0; let dx = 0; let dragging = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      startX = e.clientX; dx = 0; dragging = true;
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      dx = e.clientX - startX;
      if (Math.abs(dx) < 8) return;
      el.classList.add('is-dragging');
      el.style.transform = `translateX(${dx < 0 ? dx : rubber(dx, 40)}px)`;
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      const width = el.getBoundingClientRect().width;
      if (dx < -width * 0.3) { el.style.transform = ''; setMenuOpen(false); return; }
      if (Math.abs(dx) >= 8) springBack(el, `translateX(${dx < 0 ? dx : rubber(dx, 40)}px)`);
      else el.style.transform = '';
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [menuOpen]);

  // The unread badge gives a small bump when the count changes (not on first paint).
  const unread = profile.unreadNotifications;
  const prevUnread = useRef(unread);
  const [bump, setBump] = useState(0);
  useEffect(() => {
    if (prevUnread.current !== unread && !reducedMotion()) setBump((n) => n + 1);
    prevUnread.current = unread;
  }, [unread]);

  function handleSignOut() {
    try { sessionStorage.setItem(SIGNED_OUT_FLAG, profile.member.displayName); } catch { /* private mode */ }
    void signOut();
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to main content</a>

      {menuOpen && <button type="button" className="scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
      <aside ref={sidebarRef} id="site-nav" className={`sidebar${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
        <img className="wordmark" src="/brand/wordmark.png" alt="Project Kitab" width={160} height={45} />
        <nav ref={navRef} aria-label="Primary" style={{ position: 'relative' }}>
          <span ref={ribbonRef} className="nav-ribbon" aria-hidden="true" />
          {groups.map(({ g, items: list }) => (
            <div key={g} className="nav-group">
              {groups.length > 1 && <p className="nav-group-label" id={`nav-${g}`}>{GROUP_LABELS[g]}</p>}
              <ul className="nav-list" aria-labelledby={groups.length > 1 ? `nav-${g}` : undefined}>
                {list.map((item) => (
                  <li key={item.to}>
                    <NavLink to={item.to} end={item.to === '/'} className="nav-link">
                      <span>{item.label}</span>
                      {item.badge ? (
                        <span key={bump} className={`badge${bump ? ' is-bumped' : ''}`} aria-label={`${item.badge} unread`}>{item.badge > 99 ? '99+' : item.badge}</span>
                      ) : null}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button type="button" className="btn btn-secondary btn-block" onClick={handleSignOut}>Sign out</button>
        </div>
      </aside>

      <div>
        <header className="topbar">
          <button
            ref={menuButtonRef}
            type="button"
            className="btn btn-secondary menu-button"
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className="bars" aria-hidden="true"><span /></span>
            Menu
          </button>
          <img className="brand-compact" src="/brand/emblem.png" alt="" width={36} height={36} />
          <div className="user-chip">
            <div className="who">
              <strong>{profile.member.displayName}</strong>
              <span>{roleLabel}</span>
            </div>
            <div className="avatar" aria-hidden="true">{initials(profile.member.displayName)}</div>
          </div>
        </header>
        <main id="main" ref={mainRef} className="main" tabIndex={-1}>
          <div ref={contentRef}>{children}</div>
        </main>
        <footer className="site-footer"><span>Project Kitab ·</span><span className="tagline" lang="hi-Latn">har haath mein kitab</span></footer>
      </div>
    </div>
  );
}
