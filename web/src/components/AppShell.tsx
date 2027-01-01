import { Fragment, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { isLight, onThemeChange, setThemeChoice } from '../lib/theme';
import { usePresenceBeat } from '../lib/presence';
import { KIND_LABEL, searchRecords, type RecordRow } from '../lib/records';
import { Drawer } from './Drawer';
import { RecordSheet } from './RecordHistory';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { initials, primaryRoleLabel } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { useHrDepartments, useCanSeeAdministration, useCanSeeAllLeaves, useCanSeeCalendar, useCanSeeInsights, useCanSeeCampaigns, useCanSeeCouncil, useCanVotePolicy, useCanSeeDashboard, useCanSeeIssues, useCanSeePartners, useCanSeePress, useCanSeeBlog, useCanSeeMemberKpis, useCanSeeReports, useCanSeeWorkflows, useCanSeeLearn, useCanHostJointOnboarding, useCanSeeMembers, useCanPostBanner, useCanSeeOperations, useIsOrgLead, useCanSeePlaces, useManagedDepartments, inGroup } from '../lib/access';
import { useCanSeeFundraising } from '../lib/fundraising';
import { NavIcon } from './NavIcon';
import { OPEN_CHAT, openChat, putDraft, type OpenChat } from '../lib/chatDock';
import { useWide } from '../lib/useWide';
import { IosNew } from './IosNew';
import { PlayerBar, PlayerPanel, PlayerVideo } from './Player';
import { useIosPhone } from '../lib/ios';
import { useMyPhoto } from '../lib/card';
import { OfflineBanner } from './OfflineBanner';
import { PortalBanner } from './PortalBanner';
import { useMessagesUnread } from '../lib/messagesUnread';
import { needsTotal, useNeeds, useNeedsRefresh, type Need } from '../lib/needs';
import { usePins } from '../lib/pins';
import { useCanSeeWorkFiles } from '../lib/memberFiles';
import { prefetch } from '../lib/routes';
import { sectionOf, TABS_SHOWN } from '../lib/sections';
// Loaded when asked for: it brings the Messages card with it.
const StatusDrawer = lazy(() => import('./MessagePresence').then((m) => ({ default: m.StatusDrawer })));
const ChatDock = lazy(() => import('./ChatDock'));

export type NavGroup = 'today' | 'department' | 'you' | 'organisation';
type NavItem = { to: string; label: string; hint: string; icon: string; group: NavGroup; badge?: number; show: boolean; menu?: false };

/** Set just before signing out, so the sign-in screen can close the session warmly. */
export const SIGNED_OUT_FLAG = 'pk-signed-out';

/**
 * Navigation lists ONLY screens that exist and that the member may use, grouped by purpose
 * (me, my department, the organisation, then help and profile) so each group is short.
 * Visibility is a convenience; the database enforces every permission.
 */
export function useNavItems(): NavItem[] {
  const profile = useProfile();
  const { can } = useSession();
  const managed = useManagedDepartments();
  // Banner posters who cannot read members see Members with only the banner card (migration 7200).
  const bannerPoster = useCanPostBanner();
  const workFiles = useCanSeeWorkFiles();
  const members = useCanSeeMembers() || bannerPoster || workFiles;
  const council = useCanSeeCouncil();
  const policyVoter = useCanVotePolicy();
  const administration = useCanSeeAdministration();
  const operations = useCanSeeOperations();
  const campaigns = useCanSeeCampaigns();
  const leaves = useCanSeeAllLeaves();
  const dashboard = useCanSeeDashboard();
  const jointHost = useCanHostJointOnboarding();
  const workflows = useCanSeeWorkflows();
  const volunteers = useCanSeeLearn();
  const issues = useCanSeeIssues();
  const reports = useCanSeeReports();
  const partners = useCanSeePartners();
  const fundraising = useCanSeeFundraising();
  const press = useCanSeePress();
  const blog = useCanSeeBlog();
  const memberKpis = useCanSeeMemberKpis();
  const calendar = useCanSeeCalendar();
  const insights = useCanSeeInsights();
  const places = useCanSeePlaces();
  const hrDepartments = useHrDepartments();
  // Organisation leads, Department HR and department heads follow up submissions (migration 1225).
  const followsUp = useIsOrgLead() || profile.roles.some((r) => r.roleCode === 'department_hr') || inGroup(profile, 'department_head');
  return [
    { to: '/', label: 'Today', hint: 'Your next step', icon: 'home', group: 'today', show: true },
    { to: '/search', label: 'Search', hint: 'Members, tasks, drives, meetings', icon: 'records', group: 'today', show: true },
    { to: '/inbox', label: 'Inbox', hint: 'Updates addressed to you', icon: 'inbox', group: 'today', badge: profile.unreadNotifications, show: true },
    { to: '/schedule', label: 'Calendar', hint: 'Meetings, drives and dates for everyone', icon: 'calendar', group: 'today', show: true },
    { to: '/messages', label: 'Messages', hint: 'Your teams, campaigns and drive days', icon: 'messages', group: 'today', show: true },
    { to: '/work', label: 'My work', hint: 'Assignments and submissions', icon: 'work', group: 'today', show: can('work.read.self') },
    { to: '/workspace', label: 'Board', hint: 'Your department’s board', icon: 'workspace', group: 'department', show: can('work.read.self') },
    { to: '/onboarding', label: 'Onboarding', hint: 'Your induction checklist', icon: 'onboarding', group: 'you', show: can('onboarding.read.self') },
    { to: '/requests', label: 'Requests', hint: 'Ask another department', icon: 'requests', group: 'department', show: profile.departments.length > 0 },
    { to: '/library', label: 'Work library', hint: 'Signed-off work to reuse', icon: 'records', group: 'department', show: true },
    { to: '/submissions', label: 'Submissions', hint: 'What is in, what is waiting', icon: 'records', group: 'department', show: followsUp },
    { to: '/meetings', label: 'Meetings', hint: 'Agendas, minutes and actions', icon: 'calendar', group: 'department', show: true },
    { to: '/calendar', label: 'Content calendar', hint: 'The next two weeks of posts', icon: 'calendar', group: 'department', show: calendar },
    { to: '/insights', label: 'Social insights', hint: 'Reach, interactions and followers', icon: 'reports', group: 'department', show: insights },
    { to: '/drives', label: 'Drives', hint: 'Sign up, attendance and hours', icon: 'drives', group: 'department', show: can('volunteer.hours.submit.self') || can('work.assign.all') || profile.capabilities.some((c) => c.code === 'work.assign.department') },
    { to: '/kpis', label: 'KPIs', hint: 'Your goals for the month', icon: 'reports', group: 'you', show: memberKpis },
    { to: '/volunteering', label: 'Volunteering', hint: 'Your hours, certificates and record', icon: 'volunteering', group: 'department', show: true },
    { to: '/internships', label: 'Internships', hint: 'Interns, supervisors and their reports', icon: 'internships', group: 'organisation', show: can('hr.members.read') || managed.length > 0 || inGroup(profile, 'board') },
    { to: '/applicants', label: 'Applicants', hint: 'People applying to join, and their interviews', icon: 'members', group: 'organisation', show: profile.roles.some((r) => r.roleCode === 'hr_admin' || r.roleCode === 'executive_council') || hrDepartments.length > 0 },
    { to: '/pulse', label: 'Team pulse', hint: 'How people are doing, as group averages', icon: 'volunteering', group: 'organisation', show: can('hr.members.read') || can('admin.members.read') },
    { to: '/conduct', label: 'Conduct notes', hint: 'Notes from drives, and HR’s decisions', icon: 'conduct', group: 'organisation', show: can('hr.members.read') || managed.length > 0 || hrDepartments.length > 0 || inGroup(profile, 'board') },
    { to: '/handbook', label: 'Handbook shelf', hint: 'What every member should read', icon: 'records', group: 'you', show: true },
    { to: '/manual', label: 'Manual', hint: 'A tour of the portal, and how to do each task', icon: 'guide', group: 'you', show: true },
    { to: '/focus', label: 'Focus', hint: 'A timer with music', icon: 'focus', group: 'today', show: true },
    { to: '/leaves', label: 'Leave', hint: leaves ? 'Ask for leave; see who is away' : 'Ask for time away', icon: 'leaves', group: 'you', show: true },
    { to: '/complaints', label: 'Complaints', hint: 'Tell HR in confidence', icon: 'complaints', group: 'you', show: true },
    { to: '/profile', label: 'My profile', hint: 'Roles and departments', icon: 'profile', group: 'you', show: true },
    { to: '/dashboard', label: 'Dashboard', hint: 'The organisation at a glance', icon: 'dashboard', group: 'organisation', show: dashboard || operations },
    { to: '/joint-onboarding', label: 'Joint onboarding', hint: 'Bring new members in together', icon: 'joint', group: 'organisation', show: jointHost, menu: false },
    { to: '/workflows', label: 'Workflows', hint: 'Design and approve workflows', icon: 'workflows', group: 'organisation', show: workflows },
    { to: '/reports', label: 'Reports', hint: 'Monthly KPIs and department reports', icon: 'reports', group: 'organisation', show: reports },
    { to: '/partners', label: 'Partners', hint: 'Schools, NGOs and colleges we work with', icon: 'partners', group: 'organisation', show: partners },
    { to: '/fundraising', label: 'Fundraising', hint: 'Donors, follow-ups and enquiries', icon: 'fundraising', group: 'organisation', show: fundraising },
    { to: '/press', label: 'Press', hint: 'Press releases and the coverage log', icon: 'press', group: 'organisation', show: press },
    { to: '/blog', label: 'Blog', hint: 'Write and publish website blogs', icon: 'blog', group: 'department', show: blog },
    { to: '/places', label: 'Places', hint: 'Where we run drives, and the cities we are opening', icon: 'places', group: 'organisation', show: places },
    { to: '/issues', label: 'Issues', hint: 'The escalation ladder', icon: 'issues', group: 'organisation', show: issues },
    { to: '/members', label: 'Members', hint: workFiles ? 'Each person’s work, leave and activity' : 'Invite and review members', icon: 'members', group: 'organisation', show: members },
    { to: '/volunteers', label: 'Volunteers', hint: 'On-field volunteers, their drives and hours', icon: 'management', group: 'organisation', show: volunteers },
    { to: '/campaigns', label: 'Campaigns', hint: 'Plans and deliverables', icon: 'campaigns', group: 'organisation', show: campaigns },
    { to: '/administration', label: 'Administration', hint: 'Structure and role templates', icon: 'administration', group: 'organisation', show: administration },
    { to: '/records', label: 'Records', hint: 'Every item by reference, with history', icon: 'records', group: 'organisation', show: can('work.read.all') || can('hr.audit.read') || managed.length > 0 || campaigns || council || administration || leaves },
    { to: '/council', label: 'Council', hint: 'Votes, policy and decisions', icon: 'council', group: 'organisation', show: council || policyVoter },
    { to: '/team', label: 'Meet the team', hint: 'Who runs Project Kitab, and what to ask them', icon: 'management', group: 'organisation', show: true }
  ];
}

export type Persona = 'council' | 'operations' | 'head' | 'volunteer';

/**
 * The rail (DESIGN.md, Navigation; owner's pick, Draft C, 9 Dec 2026): All pages, then the same four
 * links for everyone, then what needs you, then the pages you pinned. These are the pins each persona
 * starts with, until they pin or unpin something in All pages.
 */
export const CORE_LINKS = ['/', '/work', '/messages', '/inbox'];
export const DEFAULT_PINS: Record<Persona, string[]> = {
  council: ['/council', '/dashboard'],
  operations: ['/dashboard', '/requests'],
  head: ['/workspace', '/drives'],
  volunteer: ['/workspace', '/drives']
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

/** One press swaps light and dark; Profile also has "Match device". */
function ThemeButton({ className = 'menu-link', labelClass = 'menu-label' }: { className?: string; labelClass?: string }) {
  const light = useSyncExternalStore(onThemeChange, isLight);
  return <button type="button" className={className} onClick={() => setThemeChoice(light ? 'dark' : 'light')}><NavIcon name={light ? 'moon' : 'sun'} /><span className={labelClass}>{light ? 'Dark mode' : 'Light mode'}</span></button>;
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


const pathOf = (to: string) => to.split('?')[0];

/**
 * All pages (Ctrl K, the rail's first button, the phone's last tab): every page you may open, grouped,
 * with a pin beside each on laptops; typing narrows the list and also finds records by reference.
 * No motion on laptops, since it is opened from the keyboard; on phones it rises as a sheet.
 */
function Launcher({ items, open, byKeys, onClose, onRecord, pins, onTogglePin, needs, foot, groupLabel }: {
  items: NavItem[]; open: boolean; byKeys: boolean; onClose: () => void; onRecord: (ref: string) => void;
  pins: string[]; onTogglePin: (to: string) => void; needs: Need[]; foot: ReactNode; groupLabel: (g: NavGroup) => string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const q = query.trim().toLowerCase();
  const found = items.filter((i) => !q || i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q));
  // Without a query the list is grouped; the arrow keys walk it in the order shown.
  const groups = q ? [{ g: null as NavGroup | null, list: found }]
    : GROUP_ORDER.map((g) => ({ g: g as NavGroup | null, list: found.filter((i) => i.group === g) })).filter((x) => x.list.length);
  const ordered = groups.flatMap((x) => x.list);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [searching, setSearching] = useState(false);
  const total = ordered.length + records.length;
  const waiting = (to: string) => needs.find((n) => pathOf(n.to) === to);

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
    if (open && !d.open) {
      setQuery(''); setActive(0);
      // With a mouse, focus goes to the search box so typing starts at once. On a touch screen that
      // pops the keyboard over half the sheet (owner, 12 Dec 2026), so the sheet itself takes focus
      // and the keyboard opens only when the member taps the search box.
      // Opened with Ctrl K there is a keyboard, on a tablet too.
      const typing = byKeys || window.matchMedia('(pointer: fine)').matches;
      const box = d.querySelector<HTMLInputElement>('.finder-field input');
      // showModal focuses the search box; read-only for that moment, it can't call up the keyboard.
      if (box && !typing) box.readOnly = true;
      d.showModal();
      if (typing) box?.focus();
      else { d.focus(); if (box) box.readOnly = false; }
    }
    if (!open && d.open) d.close();
  }, [open, byKeys]);

  const go = (to: string) => { onClose(); navigate(to); };
  const pick = (n: number) => { if (n < ordered.length) go(ordered[n].to); else if (records[n - ordered.length]) { onClose(); onRecord(records[n - ordered.length].ref); } };
  let n = -1;
  return (
    <dialog ref={ref} className="finder launcher" tabIndex={-1} aria-label="All pages: go to a page or find a record" onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="finder-field">
        <NavIcon name="search" />
        <input type="text" value={query} placeholder="Go to a page, or find TSK-0142…" aria-label="Go to a page or find a record" aria-controls="finder-list"
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, total - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === 'Enter' && active < total) { e.preventDefault(); pick(active); }
          }} />
        <kbd className="wide-only">Esc</kbd>
        <button type="button" className="icon-button compact-only" aria-label="Close" onClick={onClose}><NavIcon name="close" /></button>
      </div>
      {total ? (
        <ul className="finder-list" id="finder-list">
          {groups.map(({ g, list }) => (
            <Fragment key={g ?? 'found'}>
              {g && <li className="finder-group" aria-hidden="true">{groupLabel(g)}</li>}
              {list.map((i) => {
                const k = ++n;
                const w = waiting(i.to);
                const pinned = pins.includes(i.to);
                return (
                  <li key={i.to} className="finder-row">
                    <Link className={`finder-item${k === active ? ' is-active' : ''}`} to={i.to} onClick={onClose} onMouseEnter={() => setActive(k)}>
                      <NavIcon name={i.icon} /><span>{i.label}</span><small>{w ? w.reason : i.hint}</small>
                      {w && <span className="badge" aria-hidden="true">{w.count > 99 ? '99+' : w.count}</span>}
                    </Link>
                    {!CORE_LINKS.includes(i.to) && (
                      <button type="button" className={`finder-pin wide-only${pinned ? ' is-on' : ''}`} aria-pressed={pinned}
                        aria-label={`Pin ${i.label} to the rail`} title={pinned ? 'Unpin from the rail' : 'Pin to the rail'}
                        onClick={() => onTogglePin(i.to)}>
                        <NavIcon name="pin" />
                      </button>
                    )}
                  </li>
                );
              })}
            </Fragment>
          ))}
          {records.length > 0 && <li className="finder-group" aria-hidden="true">Records</li>}
          {records.map((r, j) => (
            <li key={r.kind + r.id}>
              <button type="button" className={`finder-item${j + ordered.length === active ? ' is-active' : ''}`} onClick={() => pick(j + ordered.length)} onMouseEnter={() => setActive(j + ordered.length)}>
                <span className="ref">{r.ref}</span><span className="finder-title">{r.title}</span><small>{KIND_LABEL[r.kind]}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="finder-empty">{searching ? 'Searching records…' : `No page or record matches “${query}”.`}</p>}
      <div className="launcher-foot compact-only">{foot}</div>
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
  usePresenceBeat();
  const profile = useProfile();
  const ios = useIosPhone();
  const { signOut } = useSession();
  const [statusOpen, setStatusOpen] = useState(false);
  const { byId } = useDepartments();
  const location = useLocation();
  const [finderOpen, setFinderOpen] = useState(false);
  const [finderByKeys, setFinderByKeys] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [recordRef, setRecordRef] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const items = useNavItems().filter((i) => i.show && i.menu !== false);
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const primaryDept = profile.member.primaryDepartmentId;
  const groupLabel = (g: NavGroup) => (g === 'department' && primaryDept && profile.departments.length === 1 ? departmentName(byId, primaryDept) : GROUP_LABELS[g]);
  const unread = profile.unreadNotifications;
  const workTab = items.find((i) => i.to === '/work') ?? items.find((i) => i.to === '/profile');

  // Laptops (700px and up): the rail. The four links everyone has, then Needs you (from
  // api.my_needs, gone when there is nothing), then the pinned pages. Every page is in All pages.
  useNeedsRefresh();
  const needs = useNeeds();
  const needCount = needsTotal(needs);
  const persona = usePersona();
  const { pins, toggle: togglePin } = usePins(DEFAULT_PINS[persona]);
  const coreLinks = CORE_LINKS.map((to) => items.find((i) => i.to === to)).filter((i): i is NavItem => !!i);
  const needPaths = needs.map((x) => pathOf(x.to));
  const pinned = pins.map((to) => items.find((i) => i.to === to)).filter((i): i is NavItem => !!i && !needPaths.includes(i.to));
  // The board is named for the department when there is one.
  const railLabel = (i: NavItem) => (i.to === '/workspace' && primaryDept && profile.departments.length === 1 ? departmentName(byId, primaryDept) : i.label);
  const yourItems = items.filter((i) => i.group === 'you');
  const onYourPage = yourItems.some((i) => location.pathname.startsWith(i.to));
  const needHere = (to: string) => location.pathname === pathOf(to) && (!to.includes('?') || location.search === `?${to.split('?')[1]}`);

  // On every route change (not the first page load): move focus to the new page so keyboard and
  // screen-reader users land on the content. On first load focus stays at the top, so the first
  // Tab reaches the skip link.
  const firstRender = useRef(true);
  useEffect(() => {
    setFinderOpen(false);
    if (firstRender.current) { firstRender.current = false; return; }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Ctrl K or Cmd K opens All pages from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFinderByKeys(true); setFinderOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function handleSignOut() {
    try { sessionStorage.setItem(SIGNED_OUT_FLAG, profile.member.displayName); } catch { /* private mode */ }
    void signOut();
  }

  const unreadText = unread > 99 ? '99+' : String(unread);
  const msgs = useMessagesUnread();
  const msgText = msgs.unread > 99 ? '99+' : String(msgs.unread);
  const badgeFor = (to: string) => (to === '/messages' && msgs.unread ? { text: msgText, label: `${msgs.unread} unread${msgs.mentions ? `, ${msgs.mentions} mentioning you` : ''}` }
    : to === '/inbox' && unread ? { text: unreadText, label: `${unread} unread` } : null);
  const railLink = (i: NavItem) => {
    const b = badgeFor(i.to);
    return (
      <li key={i.to}>
        <NavLink to={i.to} end={i.to === '/'} className="nav-link rail-link" title={i.hint}>
          <NavIcon name={i.icon} />
          <span className="nav-text"><span className="nav-label">{railLabel(i)}</span></span>
          {b && <><span className="badge" aria-hidden="true">{b.text}</span><span className="visually-hidden">, {b.label}</span></>}
        </NavLink>
      </li>
    );
  };
  // The pages that belong with this one, in one bar above the page (laptops only, by CSS).
  const related = sectionOf(location.pathname).map((to) => items.find((i) => i.to === to)).filter((i): i is NavItem => !!i);
  // Chat beside the page (laptops); elsewhere the conversation opens on the Messages page.
  const wide = useWide();
  const onMessages = location.pathname === '/messages';
  const navigate = useNavigate();
  const [chat, setChat] = useState<{ channelId: string | null; nonce: number } | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const { channelId, draft } = (e as CustomEvent<OpenChat>).detail;
      if (channelId && draft) putDraft(profile.member.memberId, channelId, draft);
      if (wide && !onMessages) setChat({ channelId, nonce: Date.now() });
      else navigate(channelId ? `/messages?c=${encodeURIComponent(channelId)}` : '/messages');
    };
    window.addEventListener(OPEN_CHAT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT, onOpen);
  }, [wide, onMessages, navigate, profile.member.memberId]);
  useEffect(() => { if (onMessages) setChat(null); }, [onMessages]);
  const inMore = related.length > TABS_SHOWN + 1 ? related.slice(TABS_SHOWN) : [];
  const moreHere = inMore.find((i) => location.pathname.startsWith(i.to));
  // Their code is fetched while the browser is idle, so a tab opens without a wait.
  const relatedPaths = related.map((i) => i.to).join(' ');
  useEffect(() => {
    if (!wide || !relatedPaths) return;
    const t = setTimeout(() => relatedPaths.split(' ').forEach(prefetch), 600);
    return () => clearTimeout(t);
  }, [wide, relatedPaths]);
  const sectionTabs = related.length > 1 ? (
    <nav className="section-tabs" aria-label="Related pages">
      {related.filter((i) => !inMore.includes(i)).map((i) => <NavLink key={i.to} to={i.to}>{i.to === '/workspace' ? 'Board' : i.label}</NavLink>)}
      {inMore.length > 0 && <NavMenu id="menu-related" current={!!moreHere} button={moreHere?.label ?? 'More'}><MenuLinks items={inMore} label="More related pages" /></NavMenu>}
    </nav>
  ) : null;
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to main content</a>

      <aside id="site-nav" className="sidebar wide-only" aria-label="Main navigation">
        <div className="sidebar-brand d-brand">
          <img src="/brand/emblem.png" alt="" width={40} height={40} />
          <span><b>Project Kitab</b><small>Member portal</small></span>
        </div>

        {/* The rail: All pages, the four links, Needs you, Pinned; you at the foot. */}
        <button type="button" className="find-button" onClick={() => setFinderOpen(true)} aria-keyshortcuts="Control+K" aria-haspopup="dialog" title="Every page, and records by reference (Ctrl K)">
          <NavIcon name="grid" /><span>All pages</span><kbd>Ctrl K</kbd>
        </button>
        <nav className="rail-nav" aria-label="Main">
          <ul className="nav-list">{coreLinks.map(railLink)}</ul>
          {needs.length > 0 && (
            <>
              <p className="visually-hidden" id="rail-needs">Needs you</p>
              <ul className="nav-list rail-part" aria-labelledby="rail-needs">
                {needs.map((x) => (
                  <li key={x.key}>
                    <Link to={x.to} className="nav-link need-link" title={x.reason} aria-current={needHere(x.to) ? 'page' : undefined}>
                      <NavIcon name={x.icon} />
                      <span className="nav-text"><span className="nav-label">{x.label}</span><small className="visually-hidden">{x.reason}</small></span>
                      <span className="badge" aria-hidden="true">{x.count > 99 ? '99+' : x.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
          {pinned.length > 0 && (
            <>
              <p className="visually-hidden" id="rail-pinned">Pinned</p>
              <ul className={`nav-list${needs.length ? '' : ' rail-part'}`} aria-labelledby="rail-pinned">{pinned.map(railLink)}</ul>
            </>
          )}
          <button type="button" className="nav-link rail-link rail-ghost" onClick={() => setFinderOpen(true)} aria-haspopup="dialog">
            <NavIcon name="pin" /><span className="nav-text"><span className="nav-label">Pin a page</span></span>
          </button>
        </nav>
        <PlayerBar place="rail" onOpen={() => setPlayerOpen(true)} />
        <div className="rail-foot">
          <NavMenu id="menu-you" align="up" current={onYourPage}
            button={<span className="user-chip"><span className="visually-hidden">Your menu: </span><Avatar name={profile.member.displayName} />
              <span className="who"><strong>{profile.member.displayName}</strong><span>{roleLabel}</span></span></span>}>
            <MenuLinks items={yourItems} label={GROUP_LABELS.you} />
            <div className="menu-foot">
              <button type="button" className="menu-link" onClick={() => setStatusOpen(true)}><NavIcon name="edit" /><span className="menu-label">Set your status</span></button>
              <ThemeButton />
              <button type="button" className="menu-link" onClick={handleSignOut}><NavIcon name="signout" /><span className="menu-label">Sign out</span></button>
            </div>
          </NavMenu>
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
        <PortalBanner />
        <OfflineBanner />
        {sectionTabs}
        <main id="main" ref={mainRef} className="main" tabIndex={-1}>
          <div>{children}</div>
        </main>
        {!onMessages && wide && chat === null && (
          <button type="button" className="chat-pill" aria-haspopup="dialog" onClick={() => openChat({ channelId: null })}>
            <NavIcon name="messages" />Chat{msgs.unread > 0 && <span className="msg-count">{msgText}<span className="visually-hidden"> unread</span></span>}
          </button>
        )}
        {chat && <Suspense fallback={null}><ChatDock key={chat.nonce} start={chat.channelId} onClose={() => setChat(null)} /></Suspense>}
        <footer className="site-footer"><span>Project Kitab ·</span><span className="tagline" lang="hi-Latn">har haath mein kitab</span></footer>
      </div>

      {/* Phone: a floating capsule. What needs you is on Today, so Today carries its count; every
          other page is in All pages. */}
      <nav className="tabbar" aria-label="Quick">
        <NavLink className="tab" to="/" end><NavIcon name="home" />Today{needCount > 0 && <><span className="badge" aria-hidden="true">{needCount > 99 ? '99+' : needCount}</span><span className="visually-hidden">, {needCount} waiting for you</span></>}</NavLink>
        {workTab && <NavLink className="tab" to={workTab.to}><NavIcon name={workTab.icon} />{ios && workTab.to === '/work' ? 'Work' : workTab.label}</NavLink>}
        <NavLink className="tab" to="/messages"><NavIcon name="messages" />Messages{msgs.unread > 0 && <><span className="badge" aria-hidden="true">{msgText}</span><span className="visually-hidden">, {msgs.unread} unread</span></>}</NavLink>
        <button type="button" className="tab" aria-haspopup="dialog" aria-expanded={finderOpen} onClick={() => setFinderOpen(true)}>
          <NavIcon name="grid" />{ios ? 'More' : 'All pages'}
        </button>
      </nav>
      {ios && <IosNew />}
      <PlayerBar place="phone" onOpen={() => setPlayerOpen(true)} />
      <PlayerVideo />
      {playerOpen && <PlayerPanel onClose={() => setPlayerOpen(false)} />}

      <Launcher items={items} open={finderOpen} byKeys={finderByKeys} onClose={() => { setFinderOpen(false); setFinderByKeys(false); }} onRecord={setRecordRef}
        pins={pins} onTogglePin={togglePin} needs={needs} groupLabel={groupLabel}
        foot={<><button type="button" className="sidebar-action" onClick={() => { setFinderOpen(false); setPlayerOpen(true); }}><NavIcon name="focus" /><span className="nav-text">Music and videos</span></button>
          <ThemeButton className="sidebar-action" labelClass="nav-text" />
          <button type="button" className="sidebar-action sign-out" onClick={handleSignOut}><NavIcon name="signout" /><span className="nav-text">Sign out</span></button></>} />
      {statusOpen && <Suspense fallback={null}><StatusDrawer onClose={() => setStatusOpen(false)} /></Suspense>}
      {recordRef && (
        <Drawer beside label={`Record ${recordRef}`} onClose={() => setRecordRef(null)}>
          <RecordSheet recordRef={recordRef} onClose={() => setRecordRef(null)} />
        </Drawer>
      )}
    </div>
  );
}
