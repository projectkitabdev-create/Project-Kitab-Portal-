import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { firstName, primaryRoleLabel, TIER_LABELS } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { useNavItems } from '../components/AppShell';

/** The hour in India, re-read every five minutes so the greeting follows the day. */
function indiaHour(): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') + get('minute') / 60;
}
function useIndiaHour() {
  const [hour, setHour] = useState(indiaHour);
  useEffect(() => { const id = window.setInterval(() => setHour(indiaHour()), 5 * 60 * 1000); return () => window.clearInterval(id); }, []);
  return hour;
}
const greeting = (h: number) => (h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 16.5 ? 'Good afternoon' : 'Good evening');

function Arrow() {
  return (
    <svg className="tile-arrow" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" aria-hidden="true">
      <path d="M7 17L17 7M9 7h8v8" />
    </svg>
  );
}

/**
 * Home: the desk. Your name in tall caps with the one next step at its right (the only gold
 * button), then the counts laid out as overlapping sheets that step down the light table, then
 * your departments as a ruled register. Department colours appear only as small swatches.
 */
export function HomePage() {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const hour = useIndiaHour();
  const spaces = useNavItems().filter((i) => i.show && i.to !== '/');
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const unread = profile.unreadNotifications;
  const tier = profile.member.tier ? TIER_LABELS[profile.member.tier] : null;
  const appointed = profile.roles.filter((r) => r.roleCode !== 'regular_member').length;
  const workTile = can('work.read.self')
    ? { to: '/work', label: 'My work', detail: 'Start, submit and track your work' }
    : { to: '/profile', label: 'My profile', detail: 'Roles, departments and tier' };

  const next = unread > 0
    ? { title: `${unread} ${unread === 1 ? 'update is' : 'updates are'} waiting for you`,
        detail: 'Assignments, review outcomes and governance messages addressed to you arrive in your Inbox.',
        to: '/inbox', action: 'Open your Inbox' }
    : { title: 'You’re all caught up',
        detail: 'Nothing is waiting for you. Check that your profile, departments and role look right, and tell HR if anything is wrong.',
        to: '/profile', action: 'Review your profile' };

  const departments = [...profile.departments].sort((a, b) =>
    (a === profile.member.primaryDepartmentId ? -1 : 0) - (b === profile.member.primaryDepartmentId ? -1 : 0)
    || departmentName(byId, a).localeCompare(departmentName(byId, b)));
  const context = [roleLabel, tier, profile.member.primaryDepartmentId ? departmentName(byId, profile.member.primaryDepartmentId) : null]
    .filter(Boolean).join(' · ');

  return (
    <div className="page page-wide">
      <header className="page-header page-header-action">
        <div>
          <h1 className="home-title" id="welcome-heading">{greeting(hour)}, <span className="accent-word">{firstName(profile.member.displayName)}</span></h1>
          <p className="page-context">{context}</p>
        </div>
        <Link className="btn btn-primary" to={next.to}>{next.action}</Link>
      </header>

      <div className="desk">
        <section className="tile next-tile" aria-labelledby="next-heading">
          <h2 id="next-heading">{next.title}</h2>
          <p className="tile-sub">{next.detail}</p>
        </section>

        <Link className="tile press" to="/inbox">
          <span className="tile-head"><span className="tile-label">Inbox</span><Arrow /></span>
          <span className="tile-grow" />
          <span className="tile-number">{unread}</span>
          <span className="tile-sub">{unread === 1 ? 'unread update' : 'unread updates'}</span>
        </Link>

        <Link className="tile press" to={workTile.to}>
          <span className="tile-head"><span className="tile-label">{workTile.label}</span><Arrow /></span>
          <span className="tile-grow" />
          <span className="tile-sub">{workTile.detail}</span>
        </Link>

        <Link className="tile press" to="/workspace">
          <span className="tile-head"><span className="tile-label">{profile.departments.length === 1 ? 'Department' : 'Departments'}</span><Arrow /></span>
          <span className="tile-grow" />
          <span className="tile-number">{profile.departments.length}</span>
          <span className="tile-sub">you belong to · open the board</span>
        </Link>

        <Link className="tile press" to="/profile">
          <span className="tile-head"><span className="tile-label">Appointed roles</span><Arrow /></span>
          <span className="tile-grow" />
          <span className="tile-number">{appointed || 'None'}</span>
          <span className="tile-sub">{appointed ? 'with extra responsibilities' : 'You’re a member'}</span>
        </Link>
      </div>

      <section aria-labelledby="depts-heading">
        <h2 className="section-title" id="depts-heading">Your departments</h2>
        {departments.length ? (
          <ul className="dept-rows">
            {departments.map((id) => (
              <li key={id} className="dept-row" style={{ ['--c' as string]: departmentColour(byId, id) }}>
                <span className="spine-chip" aria-hidden="true" />
                <span>
                  <strong>{departmentName(byId, id)}</strong>
                  <small>{id === profile.member.primaryDepartmentId ? 'Your primary department' : 'Member'}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="muted">You haven’t been placed in a department yet. HR will add you.</p>}
      </section>

      <section className="home-spaces-section" aria-labelledby="spaces-heading">
        <h2 id="spaces-heading" className="section-title">Your spaces</h2>
        <ul className="home-spaces">
          {spaces.map((s) => (
            <li key={s.to}>
              <Link className="space-link press" to={s.to}>
                <strong>{s.label}</strong>
                <span>{s.to === '/inbox' && unread > 0 ? <span className="count">{unread} unread</span> : s.hint}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
