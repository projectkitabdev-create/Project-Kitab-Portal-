import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProfile, useSession } from '../lib/session';
import { firstName, primaryRoleLabel, TIER_LABELS } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { useNavItems } from '../components/AppShell';

// ---------------------------------------------------------------- time and season in India
type Phase = 'dawn' | 'day' | 'dusk' | 'night';
type Season = 'monsoon' | 'festive' | 'winter' | 'summer';

function indiaNow(): { hour: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', month: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { hour: get('hour') + get('minute') / 60, month: get('month') };
}
const phaseOf = (h: number): Phase => (h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 16.5 ? 'day' : h >= 16.5 && h < 19.3 ? 'dusk' : 'night');
const seasonOf = (m: number): Season => (m >= 6 && m <= 9 ? 'monsoon' : m === 10 || m === 11 ? 'festive' : m === 12 || m <= 2 ? 'winter' : 'summer');
const greeting = (h: number) => (h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 16.5 ? 'Good afternoon' : 'Good evening');
const PHASE_LABEL: Record<Phase, string> = { dawn: 'Dawn', day: 'Daytime', dusk: 'Dusk', night: 'Night' };
const SEASON_LABEL: Record<Season, string> = { monsoon: 'Monsoon', festive: 'Festival season', winter: 'Winter', summer: 'Summer' };

/** Re-reads the clock every five minutes so the window changes while the page is open. */
function useIndiaClock() {
  const [now, setNow] = useState(indiaNow);
  useEffect(() => { const id = window.setInterval(() => setNow(indiaNow()), 5 * 60 * 1000); return () => window.clearInterval(id); }, []);
  return now;
}

/** A fixed pseudo-random sequence, so the skyline and stars are the same on every visit. */
function seeded(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

const SKYLINE = (() => {
  const rnd = seeded(7); const spines: { x: number; w: number; h: number; win: number[] }[] = [];
  let x = 0;
  while (x < 620) {
    const w = 16 + Math.floor(rnd() * 22); const h = 40 + Math.floor(rnd() * 105); const win: number[] = [];
    if (rnd() > 0.35) for (let y = 160 - h + 10; y < 150; y += 16 + Math.floor(rnd() * 10)) if (rnd() > 0.45) win.push(y);
    spines.push({ x, w, h, win }); x += w;
  }
  return spines;
})();
const STARS = (() => { const rnd = seeded(3); return Array.from({ length: 34 }, () => ({ l: rnd() * 100, t: rnd() * 100, d: rnd() * 3 })); })();

/** The Home window: the sky follows the time of day in India, over a skyline made of books. */
function HomeScene({ hour, season }: { hour: number; season: Season }) {
  const sun = hour >= 5 && hour < 19.3;
  const t = sun ? (hour - 5) / 14.3 : ((hour < 5 ? hour + 24 : hour) - 19.3) / 9.7;
  const top = 62 - Math.sin(Math.PI * t) * 46;
  return (
    <div className="scene" aria-hidden="true">
      <div className="sky" />
      <div className="stars">{STARS.map((s, i) => <i key={i} style={{ left: `${s.l}%`, top: `${s.t}%`, animationDelay: `${s.d}s` }} />)}</div>
      {/* Horizontal position comes from CSS (--arc), so narrow screens keep the sun clear of the name. */}
      <span className="celestial" style={{ ['--arc' as string]: t.toFixed(3), top: `${top}%` }} />
      <svg className="skyline" viewBox="0 0 600 160" preserveAspectRatio="xMidYMax slice">
        {SKYLINE.map((b) => (
          <g key={b.x}>
            <rect className="spine" x={b.x} y={160 - b.h} width={b.w - 2} height={b.h} rx="2" />
            <rect className="band" x={b.x + 2} y={160 - b.h + 6} width={b.w - 6} height="2" />
            {b.win.map((y) => <rect key={y} className="win" x={b.x + b.w / 2 - 3} y={y} width="4" height="6" rx="1" />)}
          </g>
        ))}
      </svg>
      {season === 'monsoon' && <div className="rain" />}
      {season === 'festive' && <div className="diyas">{Array.from({ length: 9 }, (_, i) => <span key={i} className="diya" style={{ left: `${6 + i * 11}%`, animationDelay: `${i * 0.13}s` }} />)}</div>}
    </div>
  );
}

function Arrow() {
  return (
    <span className="tile-arrow" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7M9 7h8v8" /></svg>
    </span>
  );
}

/**
 * Home: a grid of tiles in order of importance. The window (who you are, when it is), the ONE
 * next step (the only gold object on the page), your most-used spaces, the facts, then your
 * departments in their own colours. Organisation palette everywhere; department colours only
 * on department rows.
 */
export function HomePage() {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const { hour, month } = useIndiaClock();
  const phase = phaseOf(hour); const season = seasonOf(month);
  const spaces = useNavItems().filter((i) => i.show && i.to !== '/');
  const roleLabel = primaryRoleLabel(profile.roles.map((r) => r.roleCode));
  const unread = profile.unreadNotifications;
  const tier = profile.member.tier ? TIER_LABELS[profile.member.tier] : null;
  const appointed = profile.roles.filter((r) => r.roleCode !== 'regular_member').length;
  const workTile = can('work.read.self')
    ? { to: '/work', label: 'My work', title: 'Assignments', detail: 'Start, submit and track your work' }
    : { to: '/profile', label: 'My profile', title: 'Your record', detail: 'Roles, departments and tier' };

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

  return (
    <div className="page page-wide">
      <div className="bento">
        <section className="tile hero-tile" data-phase={phase} aria-labelledby="welcome-heading">
          <HomeScene hour={hour} season={season} />
          <div className="hero-copy">
            <p className="greeting">{greeting(hour)},</p>
            <h1 id="welcome-heading">{firstName(profile.member.displayName)}</h1>
            <div className="pill-row">
              <span className="pill">{roleLabel}</span>
              {tier && <span className="pill">{tier}</span>}
              {profile.member.primaryDepartmentId && <span className="pill">{departmentName(byId, profile.member.primaryDepartmentId)}</span>}
            </div>
          </div>
          <span className="scene-note">{PHASE_LABEL[phase]} · {SEASON_LABEL[season]} in India</span>
        </section>

        <section className="tile tile-gold next-tile span-2" aria-labelledby="next-heading">
          <p className="tile-label">Your next step</p>
          <h2 id="next-heading">{next.title}</h2>
          <p className="tile-sub">{next.detail}</p>
          <Link className="btn btn-ink" to={next.to}>{next.action}</Link>
        </section>

        <Link className="tile tile-teal press" to="/inbox">
          <Arrow />
          <span className="tile-label">Inbox</span>
          <span className="tile-grow" />
          <span className="tile-number">{unread}</span>
          <span className="tile-sub">{unread === 1 ? 'unread update' : 'unread updates'}</span>
        </Link>

        <Link className="tile tile-navy press" to={workTile.to}>
          <Arrow />
          <span className="tile-label">{workTile.label}</span>
          <span className="tile-grow" />
          <span className="tile-title">{workTile.title}</span>
          <span className="tile-sub">{workTile.detail}</span>
        </Link>

        <section className="tile tile-mist" aria-label="Departments">
          <p className="tile-label">{profile.departments.length === 1 ? 'Department' : 'Departments'}</p>
          <span className="tile-grow" />
          <p className="tile-number">{profile.departments.length}</p>
          <p className="tile-sub">you belong to</p>
        </section>

        <section className="tile tile-navy" aria-label="Appointed roles">
          <p className="tile-label">Appointed roles</p>
          <span className="tile-grow" />
          <p className="tile-number">{appointed || 'None'}</p>
          <p className="tile-sub">{appointed ? 'with extra responsibilities' : 'You’re a member'}</p>
        </section>

        <section className="tile span-2 dept-tile" aria-labelledby="depts-heading">
          <p className="tile-label" id="depts-heading">Your departments</p>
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
          ) : <p className="tile-sub">You haven’t been placed in a department yet. HR will add you.</p>}
        </section>
      </div>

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
