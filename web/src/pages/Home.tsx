import { Link } from 'react-router-dom';
import { useProfile } from '../lib/session';
import { firstName, primaryRoleLabel, TIER_LABELS } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { useNavItems } from '../components/AppShell';

/** Greeting by the time of day in India, where the organisation works. */
function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Home, in order of importance: who you are (the title), the ONE next step (the only gold
 * object on the page), then your spaces as large targets, then the facts.
 */
export function HomePage() {
  const profile = useProfile();
  const { byId } = useDepartments();
  const spaces = useNavItems().filter((i) => i.show && i.to !== '/');
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const unread = profile.unreadNotifications;
  const tier = profile.member.tier ? TIER_LABELS[profile.member.tier] : null;
  const appointed = profile.roles.filter((r) => r.roleCode !== 'regular_member').length;

  const next = unread > 0
    ? { title: `${unread} ${unread === 1 ? 'update is' : 'updates are'} waiting for you`,
        detail: 'Assignments, review outcomes and governance messages addressed to you arrive in your Inbox.',
        to: '/inbox', action: 'Open your Inbox' }
    : { title: 'You’re all caught up',
        detail: 'Nothing is waiting for you. Check that your profile, departments and role look right, and tell HR if anything is wrong.',
        to: '/profile', action: 'Review your profile' };

  return (
    <div className="page">
      <section className="hero" aria-labelledby="welcome-heading">
        <div className="row">
          <div>
            <p className="greeting">{greeting()},</p>
            <h1 id="welcome-heading">{firstName(profile.member.displayName)}</h1>
            <div className="pill-row">
              <span className="pill">{roleLabel}</span>
              {tier && <span className="pill">{tier}</span>}
              {profile.member.primaryDepartmentId && <span className="pill">{departmentName(byId, profile.member.primaryDepartmentId)}</span>}
            </div>
          </div>
          <img className="emblem" src="/brand/emblem.png" alt="" width={120} height={120} />
        </div>
      </section>

      <section className="card next-action" aria-labelledby="next-heading">
        <p className="label">Your next step</p>
        <h2 id="next-heading">{next.title}</h2>
        <p className="muted">{next.detail}</p>
        <Link className="btn btn-primary" to={next.to}>{next.action}</Link>
      </section>

      <section className="home-spaces-section" aria-labelledby="spaces-heading">
        <h2 id="spaces-heading" className="visually-hidden">Your spaces</h2>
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

      <section aria-label="Summary" className="grid stat-row">
        <div className="card stat">
          <div className="value">{unread}</div>
          <div className="label">Unread</div>
        </div>
        <div className="card stat">
          <div className="value">{profile.departments.length}</div>
          <div className="label">{profile.departments.length === 1 ? 'Department' : 'Departments'}</div>
        </div>
        <div className="card stat">
          <div className="value">{appointed || 'None'}</div>
          <div className="label">Appointed roles</div>
        </div>
      </section>
    </div>
  );
}
