import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { initials, primaryRoleLabel } from '../lib/labels';
import { useIsVolunteeringReviewer } from '../pages/Volunteering';
import { useManagedDepartments } from '../pages/Management';
import { useCanSeeMembers } from '../pages/Members';
import { useCanSeeCouncil } from '../pages/Council';
import { useCanSeeAdministration } from '../pages/Administration';
import { useCanSeeOperations } from '../pages/Operations';
import { useCanSeeCampaigns } from '../pages/Campaigns';

type NavItem = { to: string; label: string; badge?: number; show: boolean };

/**
 * Navigation lists ONLY screens that exist and that the member may use.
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
    { to: '/', label: 'Home', show: true },
    { to: '/inbox', label: 'Inbox', badge: profile.unreadNotifications, show: true },
    { to: '/work', label: 'My work', show: can('work.read.self') },
    { to: '/onboarding', label: 'Onboarding', show: can('onboarding.read.self') },
    { to: '/volunteering', label: 'Volunteering', show: can('volunteer.hours.read.self') || reviewer },
    { to: '/management', label: 'Department management', show: can('work.read.all') || can('work.assign.all') || managed.length > 0 },
    { to: '/members', label: 'Members', show: members },
    { to: '/administration', label: 'Administration', show: administration },
    { to: '/operations', label: 'Operations', show: operations },
    { to: '/campaigns', label: 'Campaigns', show: campaigns },
    { to: '/council', label: 'Council', show: council },
    { to: '/profile', label: 'My profile', show: true }
  ];
}

export function AppShell({ children }: { children: ReactNode }) {
  const profile = useProfile();
  const { signOut } = useSession();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const items = useNavItems().filter((i) => i.show);
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));

  // On every route change (not the first page load): close the mobile menu and move
  // focus to the new page so keyboard and screen-reader users land on the content.
  // On first load focus stays at the top, so the first Tab reaches the skip link.
  const firstRender = useRef(true);
  useEffect(() => {
    setMenuOpen(false);
    if (firstRender.current) { firstRender.current = false; return; }
    mainRef.current?.focus();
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

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to main content</a>

      {menuOpen && <button type="button" className="scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
      <aside id="site-nav" className={`sidebar${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
        <img className="wordmark" src="/brand/wordmark.png" alt="Project Kitab" width={168} height={47} />
        <nav aria-label="Primary">
          <ul className="nav-list">
            {items.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/'} className="nav-link">
                  <span>{item.label}</span>
                  {item.badge ? (
                    <span className="badge" aria-label={`${item.badge} unread`}>{item.badge > 99 ? '99+' : item.badge}</span>
                  ) : null}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar-footer">
          <button type="button" className="btn btn-secondary btn-block" onClick={() => void signOut()}>Sign out</button>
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
          {children}
        </main>
        <footer className="site-footer">Project Kitab · Har Haath Mein Kitab</footer>
      </div>
    </div>
  );
}
