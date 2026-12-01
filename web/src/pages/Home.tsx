import { Link } from 'react-router-dom';
import { useProfile } from '../lib/session';
import { firstName, primaryRoleLabel, TIER_LABELS } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';

/** Role-aware home: one focal point (welcome), one primary action (next step), supporting facts. */
export function HomePage() {
  const profile = useProfile();
  const { byId } = useDepartments();
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const unread = profile.unreadNotifications;
  const tier = profile.member.tier ? TIER_LABELS[profile.member.tier] : null;

  const next = unread > 0
    ? { title: `You have ${unread} unread ${unread === 1 ? 'update' : 'updates'}`,
        detail: 'Assignments, review outcomes and governance messages addressed to you arrive in your Inbox.',
        to: '/inbox', action: 'Open your Inbox' }
    : { title: 'You’re all caught up',
        detail: 'Check that your profile, departments and role look right. Tell HR if anything is wrong.',
        to: '/profile', action: 'Review your profile' };

  return (
    <div className="page stack">
      <section className="card hero" aria-labelledby="welcome-heading">
        <div className="row">
          <div>
            <p className="eyebrow">Project Kitab · Member workspace</p>
            <h1 id="welcome-heading">Welcome, {firstName(profile.member.displayName)}</h1>
            <div className="pill-row">
              <span className="pill">{roleLabel}</span>
              {tier && <span className="pill">{tier}</span>}
            </div>
          </div>
          <img className="emblem" src="/brand/emblem.png" alt="" width={88} height={88} />
        </div>
      </section>

      <section className="card next-action" aria-labelledby="next-heading">
        <p className="label">Your next step</p>
        <h2 id="next-heading">{next.title}</h2>
        <p className="muted">{next.detail}</p>
        <Link className="btn btn-primary" to={next.to}>{next.action}</Link>
      </section>

      <section aria-label="Summary" className="grid grid-3">
        <div className="card stat">
          <div className="value">{unread}</div>
          <div className="label">Unread updates</div>
        </div>
        <div className="card stat">
          <div className="value">{profile.departments.length}</div>
          <div className="label">
            {profile.departments.length === 1 ? 'Department' : 'Departments'}
            {profile.member.primaryDepartmentId && <> · primary: {departmentName(byId, profile.member.primaryDepartmentId)}</>}
          </div>
        </div>
        <div className="card stat">
          <div className="value">{profile.roles.filter((r) => r.roleCode !== 'regular_member').length || '—'}</div>
          <div className="label">Appointed roles</div>
        </div>
      </section>

      <section className="card" aria-labelledby="coming-heading">
        <h2 id="coming-heading">Still being rebuilt</h2>
        <p className="muted">
          Submitting volunteering hours, Campaigns, HR onboarding review, Integrated Operations, System Health
          and organisation set-up are still being ported. They will appear in your menu as each one is ready.
        </p>
      </section>
    </div>
  );
}
