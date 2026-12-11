import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { rpc } from '../../lib/data';
import { messageFor } from '../../lib/errors';
import { useProfile, useSession } from '../../lib/session';
import { initials, primaryRoleLabel } from '../../lib/labels';
import { departmentName, useDepartments } from '../../lib/useDepartments';
import { useCanSeeDashboard, useManagedDepartments } from '../../lib/access';
import { useNavItems } from '../AppShell';
import { stopsFor, type Who } from './stops';
import { haptic } from '../../lib/feedback';
import '../../styles/intro.css';

/*
 * The first-sign-in intro, "City at dawn". The portal is a street at night with one building
 * per stop; the camera moves to the next building, a window opens on it, and when a stop is
 * done its windows light up and the sky turns towards sunrise.
 *
 * It cannot be skipped: no Close, Escape does nothing, and Next unlocks only after the stop's
 * one action. Back is always allowed. Each stop is saved on the member's record as they pass
 * it (api.intro_mark_stop), so leaving half-way resumes at the same stop on any device.
 */

// Width and height (as a share of the street) of each building, repeated along the street.
const SHAPES: [number, number][] = [[.62, 96], [.84, 120], [.7, 104], [.95, 132], [.76, 112], [.66, 100], [.88, 124], [.72, 108], [.8, 116], [1, 150]];
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 860px)').matches;

export function PortalIntro({ stopsDone, onFinished }: { stopsDone: string[]; onFinished: () => void }) {
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const managed = useManagedDepartments();
  const dashboard = useCanSeeDashboard();
  const records = useNavItems().some((i) => i.to === '/records' && i.show);

  const who: Who = useMemo(() => {
    const name = profile.member.displayName || 'Member';
    return {
      name, first: name.split(/\s+/)[0], initials: initials(name),
      role: primaryRoleLabel(profile.roles.map((r) => r.roleCode)),
      department: profile.member.primaryDepartmentId ? departmentName(byId, profile.member.primaryDepartmentId) : 'your department'
    };
  }, [profile, byId]);

  // Fixed on first render so the street does not rebuild when a hook settles later.
  const [stops] = useState(() => stopsFor(who, {
    work: can('work.read.self'), team: managed.length > 0, dashboard,
    requests: profile.departments.length > 0, records
  }));
  const n = stops.length;

  const [done, setDone] = useState(() => new Set(stopsDone));
  const [index, setIndex] = useState(() => {
    const first = stops.findIndex((s) => !stopsDone.includes(s.id));
    return first < 0 ? n - 1 : first;
  });
  const [phase, setPhase] = useState<'arriving' | 'leaving' | 'still'>('arriving');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [live, setLive] = useState('');
  const [entering, setEntering] = useState(false);

  const stop = stops[index];
  const isDone = (i: number) => !stops[i].Practice || done.has(stops[i].id);
  const ready = isDone(index);

  // The camera: centre the current building on screen.
  const city = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const lastWidth = useRef(0);
  const aim = useCallback((i: number) => {
    const el = city.current;
    const b = el?.children[i] as HTMLElement | undefined;
    if (!el || !b) return;
    const zoom = phone() ? 1 : 1.12;
    const centre = b.offsetLeft + b.offsetWidth / 2;
    el.style.transform = `translateX(${window.innerWidth / 2 - centre * zoom}px) scale(${zoom})`;
  }, []);
  useLayoutEffect(() => { aim(index); }, [aim, index]);
  useEffect(() => {
    lastWidth.current = window.innerWidth;
    const onResize = () => {
      if (Math.abs(window.innerWidth - lastWidth.current) < 40) return; // phone URL bars resize height, not width
      lastWidth.current = window.innerWidth;
      aim(index);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [aim, index]);

  // No way out: Escape does nothing while the intro is open.
  useEffect(() => {
    const block = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('keydown', block, true);
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', block, true); html.style.overflow = before; };
  }, []);

  // Each new stop: focus its title so screen readers start there.
  useEffect(() => {
    if (phase !== 'arriving') return;
    title.current?.focus({ preventScroll: true });
    if (phone()) document.querySelector('.pi')?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    const t = setTimeout(() => setPhase('still'), reduced() ? 240 : 560);
    return () => clearTimeout(t);
  }, [index, phase]);

  const markDone = useCallback((id: string) => {
    setDone((prev) => { if (prev.has(id)) return prev; const next = new Set(prev); next.add(id); return next; });
    setLive('Done. Next is ready.');
    haptic('success');
  }, []);

  const go = (i: number) => {
    setError(''); setLive('');
    setPhase('leaving');
    setTimeout(() => { setIndex(i); setPhase('arriving'); }, reduced() ? 180 : 420);
  };

  const next = async () => {
    if (!ready || saving) return;
    setSaving(true); setError('');
    try {
      await rpc('intro_mark_stop', { p_stop: stop.id });
      if (stop.last) {
        await rpc('intro_complete');
        setEntering(true);
        setTimeout(onFinished, reduced() ? 300 : 1000);
        return;
      }
      setDone((prev) => new Set(prev).add(stop.id));
      go(index + 1);
    } catch (e) {
      setError(messageFor(e, 'That could not be saved. Check your connection and press it again.'));
    } finally {
      setSaving(false);
    }
  };

  // Lit windows: stops done, and every stop before this one. The sky follows how far along you are.
  const lit = (i: number) => entering || i < index || (i === index && isDone(i) && Boolean(stops[i].Practice));
  const p = entering ? 1 : n > 1 ? index / (n - 1) : 1;
  const solo = !stop.Practice;
  const Practice = stop.Practice;
  const nextLabel = index === 0 ? 'Begin' : stop.last ? 'Enter the portal' : 'Next';

  return (
    <div className="pi" style={{ '--p': p } as CSSProperties} role="dialog" aria-modal="true" aria-label="Welcome to the Project Kitab portal">
      <div className="pi-sky" aria-hidden="true" />
      <div className="pi-dawn" aria-hidden="true" />
      <div className="pi-stars" aria-hidden="true" />
      <div className="pi-sun" aria-hidden="true" />
      <div className="pi-street" aria-hidden="true">
        <div className="pi-city" ref={city}>
          {stops.map((s, i) => {
            const [w, h] = SHAPES[i % SHAPES.length];
            return (
              <div key={s.id} className={`pi-bldg${lit(i) ? ' is-lit' : ''}${i === index ? ' is-here' : ''}`}
                style={{ width: `${Math.round(w * 120)}px`, height: `${Math.min(100, h * 0.78 * (100 / 150))}%` }}>
                <span className="pi-sign">{s.kicker}</span>
                <span className="pi-door" />
              </div>
            );
          })}
        </div>
        <div className="pi-ground" />
      </div>

      <div className="pi-stage">
        <section className={`pi-panel${solo ? ' is-solo' : ''}${phase === 'leaving' ? ' is-leaving' : phase === 'arriving' ? ' is-arriving' : ''}`}
          aria-labelledby="pi-title" key={stop.id}>
          <div className="pi-narr">
            <p className="pi-kicker">{stop.kicker}<span className="pi-vh">, stop {index + 1} of {n}</span></p>
            <h1 className="pi-title" id="pi-title" tabIndex={-1} ref={title}>{stop.title}</h1>
            <p className="pi-body">{stop.body}</p>
            {stop.task && <p className={`pi-try${ready ? ' is-done' : ''}`}><span>{stop.task}</span></p>}
            {error && <p className="pi-error" role="alert">{error}</p>}
            <div className="pi-nav">
              {index > 0 && !stop.last && (
                <button type="button" className="pi-btn pi-btn-quiet" onClick={() => go(index - 1)} disabled={saving || phase === 'leaving'}>Back</button>
              )}
              <button type="button" className="pi-btn pi-btn-gold" onClick={next} disabled={!ready || saving || phase === 'leaving'}
                aria-disabled={!ready || undefined}>
                {saving ? 'Saving…' : nextLabel}
              </button>
              <span className="pi-count" aria-hidden="true">{index + 1} / {n}</span>
            </div>
            <p className="pi-vh" role="status">{live}</p>
          </div>
          {Practice && (
            <div className="pi-mock-slot">
              <Practice who={who} done={() => markDone(stop.id)} />
            </div>
          )}
        </section>
      </div>
      <div className={`pi-daylight${entering ? ' is-going' : ''}`} aria-hidden="true" />
    </div>
  );
}
