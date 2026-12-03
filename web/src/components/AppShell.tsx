import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { initials, primaryRoleLabel } from '../lib/labels';
import { reducedMotion, rubber, springBack } from '../lib/motion';
import { useIsVolunteeringReviewer } from '../pages/Volunteering';
import { useManagedDepartments } from '../pages/Management';
import { useCanSeeMembers } from '../pages/Members';
import { useCanSeeCouncil } from '../pages/Council';
import { useCanSeeAdministration } from '../pages/Administration';
import { useCanSeeOperations } from '../pages/Operations';
import { useCanSeeCampaigns } from '../pages/Campaigns';
import { useNextStep } from '../lib/nextStep';
import { NavIcon } from './NavIcon';

export type NavGroup = 'today' | 'department' | 'you' | 'organisation';
type NavItem = { to: string; label: string; hint: string; icon: string; group: NavGroup; badge?: number; show: boolean };

/** Set just before signing out, so the sign-in screen can close the session warmly. */
export const SIGNED_OUT_FLAG = 'pk-signed-out';
const RAIL_KEY = 'pk-nav-rail';
const ORG_KEY = 'pk-nav-organisation';
const readFlag = (key: string) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* private mode */ } };

/**
 * Navigation lists ONLY screens that exist and that the member may use, grouped by purpose
 * (today, your department, you, then running the organisation) so each group is short.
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
    { to: '/', label: 'Home', hint: 'Your next step', icon: 'home', group: 'today', show: true },
    { to: '/inbox', label: 'Inbox', hint: 'Updates addressed to you', icon: 'inbox', group: 'today', badge: profile.unreadNotifications, show: true },
    { to: '/work', label: 'My work', hint: 'Assignments and submissions', icon: 'work', group: 'today', show: can('work.read.self') },
    { to: '/workspace', label: 'Workspace', hint: 'Your department’s board', icon: 'workspace', group: 'department', show: can('work.read.self') },
    { to: '/onboarding', label: 'Onboarding', hint: 'Your induction checklist', icon: 'onboarding', group: 'you', show: can('onboarding.read.self') },
    { to: '/requests', label: 'Requests', hint: 'Ask another department', icon: 'requests', group: 'department', show: profile.departments.length > 0 },
    { to: '/drives', label: 'Drives', hint: 'Sign up, attendance and hours', icon: 'drives', group: 'department', show: can('volunteer.hours.submit.self') || can('work.assign.all') || profile.capabilities.some((c) => c.code === 'work.assign.department') },
    { to: '/volunteering', label: 'Volunteering', hint: 'Log hours and certificates', icon: 'volunteering', group: 'department', show: can('volunteer.hours.read.self') || reviewer },
    { to: '/guide', label: 'Getting started', hint: 'A tour of the portal', icon: 'guide', group: 'you', show: true },
    { to: '/focus', label: 'Focus', hint: 'A timer with music', icon: 'focus', group: 'today', show: true },
    { to: '/profile', label: 'My profile', hint: 'Roles and departments', icon: 'profile', group: 'you', show: true },
    { to: '/workflows', label: 'Workflows', hint: 'Design and approve workflows', icon: 'workflows', group: 'organisation', show: profile.roles.some((r) => ['department_director', 'department_manager', 'acting_manager', 'integrated_operations', 'executive_council', 'managing_trustee', 'hr_admin'].includes(r.roleCode)) },
    { to: '/issues', label: 'Issues', hint: 'The escalation ladder', icon: 'issues', group: 'organisation', show: profile.roles.some((r) => ['department_director', 'department_manager', 'acting_manager', 'integrated_operations', 'integrated_operations_director', 'executive_council', 'managing_trustee', 'hr_admin'].includes(r.roleCode)) },
    { to: '/management', label: 'Department management', hint: 'Assign and review work', icon: 'management', group: 'organisation', show: can('work.read.all') || can('work.assign.all') || managed.length > 0 },
    { to: '/members', label: 'Members', hint: 'Invite and review members', icon: 'members', group: 'organisation', show: members },
    { to: '/campaigns', label: 'Campaigns', hint: 'Plans and deliverables', icon: 'campaigns', group: 'organisation', show: campaigns },
    { to: '/operations', label: 'Operations', hint: 'What needs attention', icon: 'operations', group: 'organisation', show: operations },
    { to: '/administration', label: 'Administration', hint: 'Structure and role templates', icon: 'administration', group: 'organisation', show: administration },
    { to: '/council', label: 'Council', hint: 'Votes, policy and decisions', icon: 'council', group: 'organisation', show: council }
  ];
}

const GROUP_ORDER: NavGroup[] = ['today', 'department', 'you', 'organisation'];
const GROUP_LABELS: Record<NavGroup, string> = { today: 'Today', department: 'Your department', you: 'You', organisation: 'Organisation' };

export function AppShell({ children }: { children: ReactNode }) {
  const profile = useProfile();
  const { signOut } = useSession();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const items = useNavItems().filter((i) => i.show);
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const groups = GROUP_ORDER.map((g) => ({ g, items: items.filter((i) => i.group === g) })).filter((x) => x.items.length);
  const next = useNextStep();

  // Hide menu: on a wide screen the sidebar can fold to a rail of icons, so the page has the
  // room and nothing beside it competes for attention. The choice is remembered.
  const [rail, setRail] = useState(() => readFlag(RAIL_KEY));
  const toggleRail = () => setRail((v) => { writeFlag(RAIL_KEY, !v); return !v; });

  // "Run the organisation" stays folded until opened (remembered), and always opens while
  // you are on one of its pages, so the current page is never hidden.
  const [orgOpen, setOrgOpen] = useState(() => readFlag(ORG_KEY));
  const inOrg = items.some((i) => i.group === 'organisation' && location.pathname.startsWith(i.to));
  const toggleOrg = () => setOrgOpen((v) => { writeFlag(ORG_KEY, !v); return !v; });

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
    <div className={`shell${rail ? ' is-rail' : ''}`}>
      <a className="skip-link" href="#main">Skip to main content</a>

      {menuOpen && <button type="button" className="scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
      <aside ref={sidebarRef} id="site-nav" className={`sidebar${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <img className="wordmark" src="/brand/wordmark.png" alt="Project Kitab" width={160} height={45} />
          <img className="rail-emblem" src="/brand/emblem.png" alt="Project Kitab" width={36} height={36} />
        </div>

        {/* One anchor at the top: the next thing to do, so it is never lost among the links. */}
        {location.pathname !== next.to && (
          <Link className="nav-next" to={next.to} aria-label={`Up next: ${next.short}. ${next.action}`}>
            <span className="nav-next-label">Up next</span>
            <span className="nav-next-title">{next.short}</span>
            <span className="nav-next-action">{next.action}<NavIcon name="next" /></span>
          </Link>
        )}

        <nav aria-label="Primary">
          {groups.map(({ g, items: list }) => {
            const foldable = g === 'organisation';
            const open = !foldable || orgOpen || inOrg || rail;
            return (
              <div key={g} className={`nav-group nav-group-${g}`}>
                {foldable ? (
                  <button type="button" className="nav-group-toggle" aria-expanded={open} aria-controls="nav-list-organisation"
                    onClick={toggleOrg}>
                    <span id={`nav-${g}`}>{GROUP_LABELS[g]}</span>
                    <span className="nav-group-count">{list.length}</span>
                    <svg className="nav-chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg>
                  </button>
                ) : <p className="nav-group-label" id={`nav-${g}`}>{GROUP_LABELS[g]}</p>}
                {open && (
                  <ul className="nav-list" id={`nav-list-${g}`} aria-labelledby={`nav-${g}`}>
                    {list.map((item) => (
                      <li key={item.to}>
                        <NavLink to={item.to} end={item.to === '/'} className="nav-link" aria-label={rail ? item.label : undefined} title={rail ? item.label : undefined}>
                          {({ isActive }) => (
                            <>
                              <NavIcon name={item.icon} />
                              <span className="nav-text">
                                <span className="nav-label">{item.label}</span>
                                {isActive && <small className="nav-hint">{item.hint}</small>}
                              </span>
                              {item.badge ? (
                                <span key={bump} className={`badge${bump ? ' is-bumped' : ''}`} aria-label={`${item.badge} unread`}>{item.badge > 99 ? '99+' : item.badge}</span>
                              ) : null}
                            </>
                          )}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <button type="button" className="nav-rail-toggle" aria-pressed={rail} onClick={toggleRail}
            aria-label={rail ? 'Show the full menu' : 'Hide the menu (icons only)'} title={rail ? 'Show the full menu' : 'Hide the menu'}>
            <NavIcon name={rail ? 'expand' : 'rail'} />
            <span className="nav-text">{rail ? 'Show menu' : 'Hide menu'}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-block sign-out" onClick={handleSignOut}>Sign out</button>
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
          <div>{children}</div>
        </main>
        <footer className="site-footer"><span>Project Kitab ·</span><span className="tagline" lang="hi-Latn">har haath mein kitab</span></footer>
      </div>
    </div>
  );
}
