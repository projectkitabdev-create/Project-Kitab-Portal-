import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KIND_LABEL, searchRecords, type RecordRow } from '../lib/records';
import { Drawer } from './Drawer';
import { RecordSheet } from './RecordHistory';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { initials, primaryRoleLabel } from '../lib/labels';
import { rubber, springBack } from '../lib/motion';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { useCanSeeAdministration, useCanSeeAllLeaves, useCanSeeCalendar, useCanSeeCampaigns, useCanSeeCouncil, useCanSeeDashboard, useCanSeeIssues, useCanSeePartners, useCanSeeReports, useCanSeeWorkflows, useCanHostJointOnboarding, useCanSeeMembers, useCanSeeOperations, useIsVolunteeringReviewer, useManagedDepartments, inGroup } from '../lib/access';
import { NavIcon } from './NavIcon';
import { useMyPhoto } from '../lib/card';
import { ThemePicker } from './ThemePicker';
import { OfflineBanner } from './OfflineBanner';
import { useMessagesUnread } from '../lib/messagesUnread';

export type NavGroup = 'today' | 'department' | 'you' | 'organisation';
type NavItem = { to: string; label: string; hint: string; icon: string; group: NavGroup; badge?: number; show: boolean };

/** Set just before signing out, so the sign-in screen can close the session warmly. */
export const SIGNED_OUT_FLAG = 'pk-signed-out';
const ORG_KEY = 'pk-nav-organisation';
const readFlag = (key: string) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* private mode */ } };

/**
 * Navigation lists ONLY screens that exist and that the member may use, grouped by purpose
 * (me, my department, the organisation, then help and profile) so each group is short.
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
  const leaves = useCanSeeAllLeaves();
  const dashboard = useCanSeeDashboard();
  const jointHost = useCanHostJointOnboarding();
  const workflows = useCanSeeWorkflows();
  const issues = useCanSeeIssues();
  const reports = useCanSeeReports();
  const partners = useCanSeePartners();
  const calendar = useCanSeeCalendar();
  return [
    { to: '/', label: 'Today', hint: 'Your next step', icon: 'home', group: 'today', show: true },
    { to: '/inbox', label: 'Inbox', hint: 'Updates addressed to you', icon: 'inbox', group: 'today', badge: profile.unreadNotifications, show: true },
    { to: '/messages', label: 'Messages', hint: 'Your teams, campaigns and drive days', icon: 'messages', group: 'today', show: true },
    { to: '/work', label: 'My work', hint: 'Assignments and submissions', icon: 'work', group: 'today', show: can('work.read.self') },
    { to: '/workspace', label: 'Board', hint: 'Your department’s board', icon: 'workspace', group: 'department', show: can('work.read.self') },
    { to: '/onboarding', label: 'Onboarding', hint: 'Your induction checklist', icon: 'onboarding', group: 'you', show: can('onboarding.read.self') },
    { to: '/requests', label: 'Requests', hint: 'Ask another department', icon: 'requests', group: 'department', show: profile.departments.length > 0 },
    { to: '/calendar', label: 'Content calendar', hint: 'The next two weeks of posts', icon: 'calendar', group: 'department', show: calendar },
    { to: '/drives', label: 'Drives', hint: 'Sign up, attendance and hours', icon: 'drives', group: 'department', show: can('volunteer.hours.submit.self') || can('work.assign.all') || profile.capabilities.some((c) => c.code === 'work.assign.department') },
    { to: '/volunteering', label: 'Volunteering', hint: 'Log hours and certificates', icon: 'volunteering', group: 'department', show: can('volunteer.hours.read.self') || reviewer },
    { to: '/internships', label: 'Internships', hint: 'Interns, supervisors and their reports', icon: 'internships', group: 'organisation', show: can('hr.members.read') || managed.length > 0 || inGroup(profile, 'board') },
    { to: '/conduct', label: 'Conduct notes', hint: 'Notes from drives, and HR’s decisions', icon: 'conduct', group: 'organisation', show: can('hr.members.read') || managed.length > 0 || inGroup(profile, 'board') },
    { to: '/contribution', label: 'My contribution', hint: 'Your approved work, hours and milestones', icon: 'contribution', group: 'you', show: true },
    { to: '/guide', label: 'Getting started', hint: 'A tour of the portal', icon: 'guide', group: 'you', show: true },
    { to: '/focus', label: 'Focus', hint: 'A timer with music', icon: 'focus', group: 'today', show: true },
    { to: '/leaves', label: 'Leave', hint: leaves ? 'Ask for leave; see who is away' : 'Ask for time away', icon: 'leaves', group: 'you', show: true },
    { to: '/complaints', label: 'Complaints', hint: 'Tell HR in confidence', icon: 'complaints', group: 'you', show: true },
    { to: '/profile', label: 'My profile', hint: 'Roles and departments', icon: 'profile', group: 'you', show: true },
    { to: '/dashboard', label: 'Dashboard', hint: 'The organisation at a glance', icon: 'dashboard', group: 'organisation', show: dashboard },
    { to: '/joint-onboarding', label: 'Joint onboarding', hint: 'Bring new members in together', icon: 'joint', group: 'organisation', show: jointHost },
    { to: '/workflows', label: 'Workflows', hint: 'Design and approve workflows', icon: 'workflows', group: 'organisation', show: workflows },
    { to: '/reports', label: 'Reports', hint: 'Monthly KPIs and department reports', icon: 'reports', group: 'organisation', show: reports },
    { to: '/partners', label: 'Partners', hint: 'Schools, NGOs and colleges we work with', icon: 'partners', group: 'organisation', show: partners },
    { to: '/places', label: 'Places', hint: 'Where we run drives, and the cities we are opening', icon: 'places', group: 'organisation', show: true },
    { to: '/issues', label: 'Issues', hint: 'The escalation ladder', icon: 'issues', group: 'organisation', show: issues },
    { to: '/management', label: 'Department management', hint: 'Assign and review work', icon: 'management', group: 'organisation', show: can('work.read.all') || can('work.assign.all') || managed.length > 0 },
    { to: '/members', label: 'Members', hint: 'Invite and review members', icon: 'members', group: 'organisation', show: members },
    { to: '/campaigns', label: 'Campaigns', hint: 'Plans and deliverables', icon: 'campaigns', group: 'organisation', show: campaigns },
    { to: '/operations', label: 'Operations', hint: 'What needs attention', icon: 'operations', group: 'organisation', show: operations },
    { to: '/administration', label: 'Administration', hint: 'Structure and role templates', icon: 'administration', group: 'organisation', show: administration },
    { to: '/records', label: 'Records', hint: 'Every item by reference, with history', icon: 'records', group: 'organisation', show: can('work.read.all') || can('hr.audit.read') || managed.length > 0 || campaigns || council || administration || leaves },
    { to: '/council', label: 'Council', hint: 'Votes, policy and decisions', icon: 'council', group: 'organisation', show: council }
  ];
}

export type Persona = 'council' | 'operations' | 'head' | 'volunteer';

/** The four rail links for each persona (DESIGN.md, Navigation; owner decision: four, not five). */
export const RAIL_LINKS: Record<Persona, string[]> = {
  council: ['/', '/work', '/council', '/workspace'],
  operations: ['/', '/work', '/operations', '/requests'],
  head: ['/', '/work', '/workspace', '/management'],
  volunteer: ['/', '/work', '/workspace', '/drives']
};

/** Who the shell is laid out for. With more than one role, the first match wins in this order. */
export function usePersona(): Persona {
  const council = useCanSeeCouncil();
  const operations = useCanSeeOperations();
  const managed = useManagedDepartments();
  return council ? 'council' : operations ? 'operations' : managed.length > 0 ? 'head' : 'volunteer';
}

/**
 * A disclosure menu in the top bar (a button that shows a panel of links), as the site
 * navigation pattern: not an ARIA menu. Escape, a click elsewhere, leaving it with Tab or
 * following a link closes it.
 */
function NavMenu({ id, current, align, label, button, children }: {
  id: string; current?: boolean; align?: 'end' | 'up'; label?: string; button: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); opener.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="menu" ref={wrap}
      onBlur={(e) => { if (open && e.relatedTarget && !wrap.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button ref={opener} type="button" className={`menu-button${current ? ' is-current' : ''}`} aria-expanded={open} aria-controls={id}
        aria-label={label} onClick={() => setOpen((v) => !v)}>
        {button}
        <svg className="nav-chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div id={id} className={`menu-panel${align ? ` is-${align}` : ''}`}
          onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>
          {children}
        </div>
      )}
    </div>
  );
}

function MenuLinks({ items, label }: { items: NavItem[]; label?: string }) {
  return (
    <ul className="menu-list" aria-label={label}>
      {items.map((i) => (
        <li key={i.to}>
          <NavLink className="menu-link" to={i.to}>
            <NavIcon name={i.icon} />
            <span><span className="menu-label">{i.label}</span><small>{i.hint}</small></span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

const GROUP_ORDER: NavGroup[] = ['today', 'department', 'organisation', 'you'];
const GROUP_LABELS: Record<NavGroup, string> = { today: 'Me', department: 'Your department', you: 'Help and profile', organisation: 'Organisation' };

/** Ctrl K (or the search field) opens a plain list of the pages you can use; type to narrow it. */
function PageFinder({ items, open, onClose, onRecord }: { items: NavItem[]; open: boolean; onClose: () => void; onRecord: (ref: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const q = query.trim().toLowerCase();
  const found = items.filter((i) => !q || i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q));
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [searching, setSearching] = useState(false);
  const total = found.length + records.length;

  // Records are found by reference or title, through RLS, a moment after typing stops.
  useEffect(() => {
    if (q.length < 2) { setRecords([]); setSearching(false); return; }
    let live = true;
    setSearching(true);
    const t = setTimeout(() => {
      void searchRecords(q).then((r) => { if (live) { setRecords(r); setSearching(false); } });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setQuery(''); setActive(0); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);

  const go = (to: string) => { onClose(); navigate(to); };
  const pick = (n: number) => { if (n < found.length) go(found[n].to); else if (records[n - found.length]) { onClose(); onRecord(records[n - found.length].ref); } };
  return (
    <dialog ref={ref} className="finder" aria-label="Go to a page or find a record" onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="finder-field">
        <NavIcon name="search" />
        <input type="text" autoFocus value={query} placeholder="Go to a page, or find TSK-0142…" aria-label="Go to a page or find a record" aria-controls="finder-list"
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, total - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && active < total) { e.preventDefault(); pick(active); }
          }} />
        <kbd>Esc</kbd>
      </div>
      {total ? (
        <ul className="finder-list" id="finder-list">
          {found.map((i, n) => (
            <li key={i.to}>
              <Link className={`finder-item${n === active ? ' is-active' : ''}`} to={i.to} onClick={onClose} onMouseEnter={() => setActive(n)}>
                <NavIcon name={i.icon} /><span>{i.label}</span><small>{i.hint}</small>
              </Link>
            </li>
          ))}
          {records.length > 0 && <li className="finder-group" aria-hidden="true">Records</li>}
          {records.map((r, n) => (
            <li key={r.kind + r.id}>
              <button type="button" className={`finder-item${n + found.length === active ? ' is-active' : ''}`} onClick={() => pick(n + found.length)} onMouseEnter={() => setActive(n + found.length)}>
                <span className="ref">{r.ref}</span><span className="finder-title">{r.title}</span><small>{KIND_LABEL[r.kind]}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="finder-empty">{searching ? 'Searching records…' : `No page or record matches “${query}”.`}</p>}
    </dialog>
  );
}

/** The round icon in the menu: your card photo, or your initials when there isn't one. */
function Avatar({ name }: { name: string }) {
  const photo = useMyPhoto();
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photo]);
  return (
    <span className={`avatar${photo && !broken ? ' has-photo' : ''}`} aria-hidden="true">
      {photo && !broken ? <img src={photo} alt="" onError={() => setBroken(true)} /> : initials(name)}
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const profile = useProfile();
  const { signOut } = useSession();
  const { byId } = useDepartments();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const [recordRef, setRecordRef] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const items = useNavItems().filter((i) => i.show);
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const primaryDept = profile.member.primaryDepartmentId;
  const groupLabel = (g: NavGroup) => (g === 'department' && primaryDept && profile.departments.length === 1 ? departmentName(byId, primaryDept) : GROUP_LABELS[g]);
  const groups = GROUP_ORDER.map((g) => ({ g, items: items.filter((i) => i.group === g) })).filter((x) => x.items.length);
  const unread = profile.unreadNotifications;
  const workTab = items.find((i) => i.to === '/work') ?? items.find((i) => i.to === '/profile');

  // Laptops (700px and up): the rail holds the persona's four links; everything else is under
  // your name at the rail's foot, grouped, and every page is in Ctrl K.
  const persona = usePersona();
  const railTo = RAIL_LINKS[persona];
  const railLinks = railTo.map((to) => items.find((i) => i.to === to)).filter((i): i is NavItem => !!i);
  const yourItems = items.filter((i) => !railTo.includes(i.to) && i.to !== '/inbox' && i.to !== '/messages');
  const yourGroups = GROUP_ORDER.map((g) => ({ g, items: yourItems.filter((i) => i.group === g) })).filter((x) => x.items.length);
  // The board is named for the department when there is one; Department management is Reviews in the rail.
  const railLabel = (i: NavItem) => (i.to === '/workspace' && primaryDept && profile.departments.length === 1 ? departmentName(byId, primaryDept) : i.to === '/management' ? 'Reviews' : i.label);
  const onYourPage = yourItems.some((i) => (i.to === '/' ? location.pathname === '/' : location.pathname.startsWith(i.to)));

  // Organisation stays folded until opened (remembered), and always opens while you are on one
  // of its pages, so the current page is never hidden.
  const [orgOpen, setOrgOpen] = useState(() => readFlag(ORG_KEY));
  const inOrg = items.some((i) => i.group === 'organisation' && location.pathname.startsWith(i.to));
  const toggleOrg = () => setOrgOpen((v) => { writeFlag(ORG_KEY, !v); return !v; });

  // On every route change (not the first page load): close the phone menu and move focus to
  // the new page so keyboard and screen-reader users land on the content. On first load focus
  // stays at the top, so the first Tab reaches the skip link.
  const firstRender = useRef(true);
  useEffect(() => {
    setMenuOpen(false);
    if (firstRender.current) { firstRender.current = false; return; }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Ctrl K or Cmd K opens the page finder from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFinderOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Escape closes the phone menu and returns focus to the More button.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenuOpen(false); moreButtonRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  // Drag the drawer shut (follows the finger); dragging further open rubber-bands.
  useEffect(() => {
    const el = sidebarRef.current;
    if (!el || !menuOpen) return;
    let startX = 0; let dx = 0; let dragging = false; let startAt = 0;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      startX = e.clientX; dx = 0; dragging = true; startAt = performance.now();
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
      // A quick flick closes it too, not only a long drag.
      const flick = dx < -8 && Math.abs(dx) / Math.max(1, performance.now() - startAt) > 0.11;
      if (dx < -width * 0.3 || flick) { el.style.transform = ''; setMenuOpen(false); return; }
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

  function handleSignOut() {
    try { sessionStorage.setItem(SIGNED_OUT_FLAG, profile.member.displayName); } catch { /* private mode */ }
    void signOut();
  }

  const unreadText = unread > 99 ? '99+' : String(unread);
  const msgs = useMessagesUnread();
  const msgText = msgs.unread > 99 ? '99+' : String(msgs.unread);
  const msgLabel = msgs.unread ? `Messages, ${msgs.unread} unread${msgs.mentions ? `, ${msgs.mentions} mentioning you` : ''}` : 'Messages';
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to main content</a>

      <button type="button" className={`scrim${menuOpen ? ' is-open' : ''}`} aria-label="Close menu" aria-hidden={!menuOpen}
        tabIndex={menuOpen ? 0 : -1} onClick={() => setMenuOpen(false)} />
      <aside ref={sidebarRef} id="site-nav" className={`sidebar${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <img className="wordmark" src="/brand/wordmark.png" alt="Project Kitab" width={142} height={40} />
          <small>IT AM portal</small>
        </div>

        {/* Laptop rail: find, the four links, then the bell and you at the foot. */}
        <button type="button" className="find-button wide-only" onClick={() => setFinderOpen(true)} aria-keyshortcuts="Control+K" title="Find a page or record (Ctrl K)">
          <NavIcon name="search" /><span>Find…</span><kbd>Ctrl K</kbd>
        </button>
        <nav className="rail-nav wide-only" aria-label="Main">
          <ul className="nav-list">
            {railLinks.map((i) => (
              <li key={i.to}>
                <NavLink to={i.to} end={i.to === '/'} className="nav-link rail-link" title={i.hint}>
                  <NavIcon name={i.icon} />
                  <span className="nav-text"><span className="nav-label">{railLabel(i)}</span></span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="rail-foot wide-only">
          <Link className="icon-button rail-bell rail-messages" to="/messages" aria-label={msgLabel} title="Messages">
            <NavIcon name="messages" />
            {msgs.unread > 0 && <span className="badge" aria-hidden="true">{msgText}</span>}
          </Link>
          <Link className="icon-button rail-bell" to="/inbox" aria-label={unread ? `Inbox, ${unread} unread` : 'Inbox'} title="Inbox">
            <NavIcon name="bell" />
            {unread > 0 && <span className="badge" aria-hidden="true">{unreadText}</span>}
          </Link>
          <NavMenu id="menu-you" align="up" current={onYourPage}
            button={<span className="user-chip"><span className="visually-hidden">Your menu: </span><Avatar name={profile.member.displayName} />
              <span className="who"><strong>{profile.member.displayName}</strong><span>{roleLabel}</span></span></span>}>
            {yourGroups.map(({ g, items: list }) => (
              <div key={g} className="menu-group">
                <p className="menu-group-label">{groupLabel(g)}</p>
                <MenuLinks items={list} label={groupLabel(g)} />
              </div>
            ))}
            <div className="menu-foot">
              <ThemePicker />
              <button type="button" className="menu-link" onClick={handleSignOut}><NavIcon name="signout" /><span className="menu-label">Sign out</span></button>
            </div>
          </NavMenu>
        </div>

        <nav className="drawer-nav compact-only" aria-label="Primary">
          {groups.map(({ g, items: list }) => {
            const foldable = g === 'organisation';
            const open = !foldable || orgOpen || inOrg;
            return (
              <div key={g} className={`nav-group nav-group-${g}`}>
                {foldable ? (
                  <button type="button" className="nav-group-toggle" aria-expanded={open} aria-controls="nav-list-organisation"
                    onClick={toggleOrg}>
                    <span id={`nav-${g}`}>{groupLabel(g)}</span>
                    <span className="nav-group-count">{list.length}</span>
                    <svg className="nav-chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                ) : <p className="nav-group-label" id={`nav-${g}`}>{groupLabel(g)}</p>}
                {open && (
                  <ul className="nav-list" id={`nav-list-${g}`} aria-labelledby={`nav-${g}`}>
                    {list.map((item) => (
                      <li key={item.to}>
                        <NavLink to={item.to} end={item.to === '/'} className="nav-link" title={item.hint}>
                          <NavIcon name={item.icon} />
                          <span className="nav-text"><span className="nav-label">{item.label}</span></span>
                          {item.badge ? <span className="badge" aria-label={`${item.badge} unread`}>{item.badge > 99 ? '99+' : item.badge}</span> : null}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-footer compact-only">
          <ThemePicker />
          <button type="button" className="sidebar-action sign-out" onClick={handleSignOut}>
            <NavIcon name="signout" />
            <span className="nav-text">Sign out</span>
          </button>
          <p className="sidebar-secure">Secure member workspace</p>
        </div>
      </aside>

      <div className="shell-body">
        <header className="topbar compact-only">
          <Link className="topbar-brand" to="/" aria-label="Project Kitab, Today">
            <img src="/brand/wordmark.png" alt="" width={107} height={30} />
          </Link>
          <Link className="icon-button" to="/inbox" aria-label={unread ? `Inbox, ${unread} unread` : 'Inbox'} title="Inbox">
            <NavIcon name="bell" />
            {unread > 0 && <span className="badge" aria-hidden="true">{unreadText}</span>}
          </Link>
          <Link className="user-chip" to="/profile">
            <span className="visually-hidden">My profile: </span>
            <Avatar name={profile.member.displayName} />
            <span className="who"><strong>{profile.member.displayName}</strong><span>{roleLabel}</span></span>
          </Link>
        </header>
        <OfflineBanner />
        <main id="main" ref={mainRef} className="main" tabIndex={-1}>
          <div>{children}</div>
        </main>
        <footer className="site-footer"><span>Project Kitab ·</span><span className="tagline" lang="hi-Latn">har haath mein kitab</span></footer>
      </div>

      {/* Phone: a floating capsule with the four places people go most; More opens the full menu. */}
      <nav className="tabbar" aria-label="Quick">
        <NavLink className="tab" to="/" end><NavIcon name="home" />Today</NavLink>
        {workTab && <NavLink className="tab" to={workTab.to}><NavIcon name={workTab.icon} />{workTab.label}</NavLink>}
        {/* Messages takes this place on phones (spec docs/MESSAGING.md); the Inbox stays on the bell above. */}
        <NavLink className="tab" to="/messages"><NavIcon name="messages" />Messages{msgs.unread > 0 && <><span className="badge" aria-hidden="true">{msgText}</span><span className="visually-hidden">, {msgs.unread} unread</span></>}</NavLink>
        <button ref={moreButtonRef} type="button" className="tab" aria-expanded={menuOpen} aria-controls="site-nav" onClick={() => setMenuOpen((v) => !v)}>
          <NavIcon name="more" />More
        </button>
      </nav>

      <PageFinder items={items} open={finderOpen} onClose={() => setFinderOpen(false)} onRecord={setRecordRef} />
      {recordRef && (
        <Drawer label={`Record ${recordRef}`} onClose={() => setRecordRef(null)}>
          <RecordSheet recordRef={recordRef} onClose={() => setRecordRef(null)} />
        </Drawer>
      )}
    </div>
  );
}
