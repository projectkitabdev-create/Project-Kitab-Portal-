import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { reducedMotion } from '../../lib/motion';
import { filled, GROUPS, markSeen, rememberNew, useTeamPhotos, type Seat, type Team, type TeamChange } from '../../lib/team';
import { TeamCard, TeamFace, type Person } from './TeamCard';
import '../../styles/team.css';

/**
 * Meet the team, as a deck (owner's pick: 1 · Lineup, 16 Dec 2026). The first time a member opens
 * the portal it walks the whole team; after that, only what changed since their last visit.
 * Scrolling, a swipe, the arrow keys and the arrow buttons move through it; Skip or Esc closes it, and a skipped
 * tour still counts as seen.
 */
type Step =
  | { t: 'intro'; count: number }
  | { t: 'group'; name: string; blurb: string; kicker: string; people: Person[] }
  | { t: 'person'; p: Person }
  | { t: 'swap'; p: Person; old: Person }
  | { t: 'end' };

const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const asPerson = (s: Seat): Person => ({
  memberId: s.memberId ?? s.seatId, name: s.name ?? '', title: s.title, photoPath: s.photoPath, ask: s.ask, about: s.about, since: s.since
});

function fullDeck(team: Team): Step[] {
  const seats = filled(team);
  const steps: Step[] = [{ t: 'intro', count: new Set(seats.map((s) => s.memberId)).size }];
  for (const g of GROUPS) {
    const people = seats.filter((s) => s.group === g.id).map(asPerson);
    if (!people.length) continue;
    steps.push({ t: 'group', name: g.name, blurb: g.blurb, kicker: `${people.length} ${people.length === 1 ? 'person' : 'people'}`, people });
    people.forEach((p) => steps.push({ t: 'person', p }));
  }
  steps.push({ t: 'end' });
  return steps;
}

/** The changes still true now: a seat that was later removed or handed on again is left out. */
function changeDeck(team: Team): Step[] {
  const bySeat = new Map(filled(team).map((s) => [s.seatId, s]));
  const live = team.changes.filter((c) => bySeat.get(c.seatId)?.memberId === c.memberId);
  const latest = new Map<string, TeamChange>();
  live.forEach((c) => latest.set(c.seatId, c));
  const ordered = GROUPS.flatMap((g) => [...latest.values()].filter((c) => c.group === g.id));
  const pastPhoto = new Map(team.past.map((p) => [p.memberId, p.photoPath]));
  const added = ordered.filter((c) => c.kind === 'add').map((c) => asPerson(bySeat.get(c.seatId)!));
  const steps: Step[] = [];
  if (added.length) {
    steps.push({ t: 'group', name: 'New on the team', kicker: `${added.length} new`, people: added,
      blurb: added.length === 1 ? `${added[0].name.split(' ')[0]} has joined as ${added[0].title}.` : `${added.length} people have joined the team.` });
    added.forEach((p) => steps.push({ t: 'person', p }));
  }
  for (const c of ordered.filter((x) => x.kind === 'replace')) {
    const p = asPerson(bySeat.get(c.seatId)!);
    if (!c.previousMemberId || !c.previousName) { steps.push({ t: 'person', p }); continue; }
    steps.push({ t: 'swap', p, old: { memberId: c.previousMemberId, name: c.previousName, title: c.title, photoPath: pastPhoto.get(c.previousMemberId) ?? null } });
  }
  return steps;
}

export function TeamTour({ team, mode, onDone }: { team: Team; mode: 'full' | 'changes'; onDone: () => void }) {
  const steps = useMemo(() => (mode === 'full' ? fullDeck(team) : changeDeck(team)), [team, mode]);
  const urls = useTeamPhotos(steps.flatMap((s) => s.t === 'person' ? [s.p.photoPath] : s.t === 'swap' ? [s.p.photoPath, s.old.photoPath] : s.t === 'group' ? s.people.map((p) => p.photoPath) : []));
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const dir = useRef(1);
  const leaving = useRef(false);
  const calm = reducedMotion();
  const version = team.version;
  const label = mode === 'full' ? 'Meet the team' : 'What’s new on the team';

  // Nothing still true to show (every change was undone since): count it seen and step aside.
  useEffect(() => { if (!steps.length) { void markSeen(version).catch(() => undefined); onDone(); } }, [steps.length, version, onDone]);

  const leave = useCallback((toPage: boolean) => {
    if (leaving.current) return;
    leaving.current = true;
    rememberNew(steps.flatMap((s) => (s.t === 'person' || s.t === 'swap') && mode === 'changes' ? [s.p.memberId] : []));
    void markSeen(version).catch(() => undefined);
    const finish = () => { onDone(); if (toPage) navigate('/team'); };
    const el = root.current;
    if (!el || calm) { finish(); return; }
    el.animate([{ transform: 'none' }, { transform: 'translateY(-100%)' }], { duration: 520, easing: EASE, fill: 'forwards' }).finished.then(finish, finish);
  }, [steps, mode, version, onDone, navigate, calm]);

  const go = useCallback((to: number) => {
    if (to < 0) return;
    if (to >= steps.length) { leave(true); return; }
    dir.current = to > i ? 1 : -1;
    setI(to);
  }, [i, steps.length, leave]);

  // The slide: the new card rises in from the side it is coming from.
  useEffect(() => {
    const el = slot.current;
    if (!el) return;
    const d = dir.current;
    const kf = calm ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${d * 40}%) scale(.97)`, opacity: 0 }, { transform: 'none', opacity: 1 }];
    const a = el.animate(kf, { duration: calm ? 160 : 480, easing: EASE });
    if (!calm) {
      el.querySelectorAll<HTMLElement>('.tm-swap-old .tm-card').forEach((c) => c.animate(
        [{ transform: 'none', filter: 'saturate(1)', opacity: 1 }, { transform: 'translateY(14px) scale(.92) rotate(-2deg)', filter: 'saturate(.2)', opacity: .55 }],
        { duration: 520, delay: 600, easing: EASE, fill: 'forwards' }));
      el.querySelectorAll<HTMLElement>('.tm-swap-new .tm-card').forEach((c) => c.animate(
        [{ transform: 'translateY(50%) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 600, delay: 850, easing: EASE, fill: 'backwards' }));
    }
    return () => a.cancel();
  }, [i, calm]);

  // The card leans toward the pointer, eased so it never jumps. Fine pointers only.
  useEffect(() => {
    const card = slot.current?.querySelector<HTMLElement>('.tm-swap-new .tm-card, .tm-slot > .tm-card');
    if (!card || calm || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
    const step = () => {
      raf = 0; x += (tx - x) * 0.12; y += (ty - y) * 0.12;
      card.style.transform = `rotateY(${x * 6}deg) rotateX(${-y * 5}deg)`;
      if (Math.abs(tx - x) + Math.abs(ty - y) > 0.002) raf = requestAnimationFrame(step);
    };
    const move = (e: PointerEvent) => {
      const r = card.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2; ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      if (!raf) raf = requestAnimationFrame(step);
    };
    window.addEventListener('pointermove', move);
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(raf); card.style.transform = ''; };
  }, [i, calm]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (!calm) el.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 560, easing: EASE });
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [calm]);

  const startX = useRef<number | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  // Scrolling moves one step at a time: the next step waits until the slide has landed, and a
  // card taller than the screen scrolls itself first, moving on only from its top or bottom edge.
  const lock = useRef(0);
  const wheel = useRef(0);
  const atEdge = (down: boolean) => {
    const el = slot.current;
    if (!el || el.scrollHeight <= el.clientHeight + 2) return true;
    return down ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 2;
  };
  const step = (by: 1 | -1) => {
    const now = performance.now();
    if (now < lock.current) return;
    if (by === 1 && i === steps.length - 1) return; // the last step leaves only by its button
    lock.current = now + 700;
    go(i + by);
  };
  if (!steps.length) return null;
  const s = steps[i];
  const last = i === steps.length - 1;
  const live = s.t === 'person' || s.t === 'swap' ? `${s.p.name}, ${s.p.title}` : `${label}, ${i + 1} of ${steps.length}`;

  return (
    <div ref={root} className="tm-tour" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
      onWheel={(e) => {
        const down = e.deltaY > 0;
        if (Math.abs(e.deltaY) < Math.abs(e.deltaX) || !atEdge(down)) { wheel.current = 0; return; }
        wheel.current += e.deltaY;
        if (Math.abs(wheel.current) > 40) { wheel.current = 0; step(down ? 1 : -1); }
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); go(i + 1); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); go(i - 1); }
        else if (e.key === 'Escape') leave(false);
      }}>
      <div className="tm-tour-top">
        <div className="tm-brand"><img src="/brand/emblem.png" alt="" /><span><b>{label}</b><small>Project Kitab</small></span></div>
        <div className="tm-dots" aria-hidden="true">
          {steps.map((_, k) => <i key={k} className={k === i ? 'on' : k < i ? 'done' : ''} />)}
        </div>
        <button type="button" className="btn btn-text tm-skip" onClick={() => leave(false)}>Skip</button>
      </div>
      <div className="tm-stage"
        onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={(e) => {
          const s0 = touch.current; touch.current = null;
          if (!s0) return;
          const dx = e.changedTouches[0].clientX - s0.x, dy = e.changedTouches[0].clientY - s0.y;
          if (Math.abs(dx) > Math.abs(dy)) { if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); }
          else if (Math.abs(dy) > 50 && atEdge(dy < 0)) step(dy < 0 ? 1 : -1);
        }}
        onPointerDown={(e) => { startX.current = e.pointerType === 'mouse' ? e.clientX : null; }}
        onPointerUp={(e) => {
          if (startX.current === null) return;
          const dx = e.clientX - startX.current; startX.current = null;
          if (Math.abs(dx) > 50) go(i + (dx < 0 ? 1 : -1));
        }}>
        <div ref={slot} key={i} className={`tm-slot${s.t === 'swap' ? ' is-swap' : ''}`}>
          {s.t === 'intro' && (
            <div className="tm-intro">
              <p className="tm-k">Welcome to the portal</p>
              <h1 className="tm-display">Meet the team.</h1>
              <p>{s.count} {s.count === 1 ? 'person runs' : 'people run'} Project Kitab. Here is who they are, and what to ask each of them.</p>
            </div>
          )}
          {s.t === 'group' && (
            <div className="tm-gtitle">
              <p className="tm-k tm-gold">{s.kicker}</p>
              <h1 className="tm-display">{s.name}</h1>
              <p>{s.blurb}</p>
              <div className="tm-faces">{s.people.map((p) => <TeamFace key={p.memberId} person={p} url={p.photoPath ? urls[p.photoPath] : undefined} />)}</div>
            </div>
          )}
          {s.t === 'person' && <TeamCard person={s.p} url={s.p.photoPath ? urls[s.p.photoPath] : undefined} isNew={mode === 'changes'} />}
          {s.t === 'swap' && (
            <div>
              <div className="tm-swap">
                <div className="tm-swap-old"><TeamCard person={s.old} url={s.old.photoPath ? urls[s.old.photoPath] : undefined} /><p className="tm-k tm-swap-label">Past team</p></div>
                <div className="tm-swap-new"><TeamCard person={s.p} url={s.p.photoPath ? urls[s.p.photoPath] : undefined} isNew /></div>
              </div>
              <p className="tm-caption"><b>{s.p.name}</b> takes over as {s.p.title} from <b>{s.old.name}</b>. Thank you, {s.old.name.split(' ')[0]}.</p>
            </div>
          )}
          {s.t === 'end' && (
            <div className="tm-intro">
              <p className="tm-k">That is everyone</p>
              <h1 className="tm-display">Now you know us.</h1>
              <p>The team has its own page, under Organisation, whenever you need a name.</p>
            </div>
          )}
        </div>
      </div>
      <div className="tm-tour-foot">
        <p className="tm-k" aria-live="polite">{live}</p>
        {last
          ? <button type="button" className="btn btn-primary" onClick={() => go(i + 1)}>Go to the team page</button>
          : <p className="tm-scroll-cue" aria-hidden="true"><span className="tm-mouse"><i /></span>{i === 0 ? 'Scroll or swipe to begin' : 'Scroll for the next one'}</p>}
        <span className="tm-steppers">
          <button type="button" className="btn btn-secondary tm-stepper" aria-label="Back" onClick={() => go(i - 1)} disabled={i === 0}>↑</button>
          <button type="button" className="btn btn-secondary tm-stepper" aria-label="Next" onClick={() => go(i + 1)} disabled={last}>↓</button>
        </span>
      </div>
    </div>
  );
}

