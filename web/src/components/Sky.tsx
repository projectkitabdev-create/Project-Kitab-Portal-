// The sky behind the sign-in screen (owner decision 4: it left Home and lives here only).
// It follows the time of day and the season in India, over a skyline made of book spines.
// It is a still picture: nothing in it moves on load (DESIGN.md, Motion), and nothing glows.

type Phase = 'dawn' | 'day' | 'dusk' | 'night';
type Season = 'monsoon' | 'festive' | 'winter' | 'summer';

export const phaseOf = (h: number): Phase => (h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 16.5 ? 'day' : h >= 16.5 && h < 19.3 ? 'dusk' : 'night');
export const seasonOf = (m: number): Season => (m >= 6 && m <= 9 ? 'monsoon' : m === 10 || m === 11 ? 'festive' : m === 12 || m <= 2 ? 'winter' : 'summer');
const PHASE_LABEL: Record<Phase, string> = { dawn: 'Dawn', day: 'Daytime', dusk: 'Dusk', night: 'Night' };
const SEASON_LABEL: Record<Season, string> = { monsoon: 'Monsoon', festive: 'Festival season', winter: 'Winter', summer: 'Summer' };

/** The hour (with minutes as a fraction) and month in India right now. */
function indiaHourMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', month: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { hour: get('hour') + get('minute') / 60, month: get('month') };
}

/** A fixed pseudo-random sequence, so the skyline and stars are the same on every visit. */
function seeded(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const SKYLINE = (() => {
  const rnd = seeded(7); const spines: { x: number; w: number; h: number; win: number[] }[] = [];
  let x = 0;
  while (x < 1220) {
    const w = 16 + Math.floor(rnd() * 22); const h = 34 + Math.floor(rnd() * 90); const win: number[] = [];
    if (rnd() > 0.35) for (let y = 160 - h + 10; y < 150; y += 16 + Math.floor(rnd() * 10)) if (rnd() > 0.45) win.push(y);
    spines.push({ x, w, h, win }); x += w;
  }
  return spines;
})();
const STARS = (() => { const rnd = seeded(3); return Array.from({ length: 46 }, () => ({ l: rnd() * 100, t: rnd() * 100 })); })();

/** The whole-screen sky. `at` is for tests and previews; by default it is now, in India. */
export function SignInSky({ at }: { at?: Date }) {
  const { hour, month } = indiaHourMonth(at);
  const phase = phaseOf(hour);
  const season = seasonOf(month);
  const sun = hour >= 5 && hour < 19.3;
  // How far across the sky the sun (or moon) has come, 0 at rise and 1 at set; it peaks halfway.
  const t = sun ? (hour - 5) / 14.3 : ((hour < 5 ? hour + 24 : hour) - 19.3) / 9.7;
  const top = 62 - Math.sin(Math.PI * t) * 46;
  return (
    <div className="scene" data-phase={phase} data-season={season} aria-hidden="true">
      <div className="sky" />
      <div className="stars">{STARS.map((s, i) => <i key={i} style={{ left: `${s.l}%`, top: `${s.t}%` }} />)}</div>
      <span className={sun ? 'celestial' : 'celestial celestial--moon'} style={{ left: `${10 + t * 80}%`, top: `${top}%` }} />
      <svg className="skyline" viewBox="0 0 1200 160" preserveAspectRatio="xMidYMax slice">
        {SKYLINE.map((b) => (
          <g key={b.x}>
            <rect className="spine" x={b.x} y={160 - b.h} width={b.w - 2} height={b.h} rx="2" />
            <rect className="band" x={b.x + 2} y={160 - b.h + 6} width={b.w - 6} height="2" />
            {b.win.map((y) => <rect key={y} className="win" x={b.x + b.w / 2 - 3} y={y} width="4" height="6" rx="1" />)}
          </g>
        ))}
      </svg>
      {season === 'monsoon' && <div className="rain" />}
      {season === 'festive' && <div className="diyas">{Array.from({ length: 9 }, (_, i) => <span key={i} className="diya" style={{ left: `${6 + i * 11}%` }} />)}</div>}
      <span className="scene-note">{PHASE_LABEL[phase]} · {SEASON_LABEL[season]} in India</span>
    </div>
  );
}
