import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile } from '../lib/session';
import { rows, useLoad } from '../lib/data';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { reducedMotion } from '../lib/motion';
import * as music from '../lib/music';
import { stopPlayer } from '../lib/player';
import { haptic, onSoundsChange, setSoundsOn, soundsOn } from '../lib/feedback';

type Task = { assignment_id: string; title: string; department_id: string };
type Prefs = { mood: music.MoodId; seconds: number };

const PREFS_KEY = 'pk-focus';
// The UI checks need a session short enough to finish; real members never see this option.
const TEST_BUILD = import.meta.env.MODE === 'uicheck';
const LENGTHS: { seconds: number; label: string }[] = [
  { seconds: 15 * 60, label: '15 min' }, { seconds: 25 * 60, label: '25 min' }, { seconds: 45 * 60, label: '45 min' },
  ...(TEST_BUILD ? [{ seconds: 3, label: 'Test: 3 s' }] : [])
];

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>;
    return { mood: music.isMood(p.mood) ? p.mood : 'library', seconds: LENGTHS.some((l) => l.seconds === p.seconds) ? p.seconds! : 25 * 60 };
  } catch { return { mood: 'library', seconds: 25 * 60 }; }
}
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const spoken = (s: number) => (s < 60 ? `${s} seconds` : `${Math.round(s / 60)} minutes`);

/**
 * Focus: a timer with music composed live in the browser (Library, Monsoon, Night Train) and a
 * scene for each mood. Opened from a task ("Focus on this task", in that department's colour) or
 * from the menu. The timer runs even if audio is blocked; the end of a session rings a chime in key.
 */
export function FocusPage() {
  const profile = useProfile();
  const { byId } = useDepartments();
  const [params] = useSearchParams();
  const taskId = params.get('task');
  const { data: task } = useLoad(async () => {
    if (!taskId) return null;
    const found = await rows<Task>(supabase.from('work_assignments').select('assignment_id, title, department_id')
      .eq('assignment_id', taskId).eq('member_id', profile.member.memberId).limit(1));
    return found[0] ?? null;
  }, [taskId, profile.member.memberId]);

  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [remaining, setRemaining] = useState(prefs.seconds);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [sounds, setSounds] = useState(soundsOn);
  const [announce, setAnnounce] = useState('');
  const endAt = useRef(0);
  const interval = useRef<number | null>(null);
  const roomRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLAnchorElement>(null);
  const moodRef = useRef(prefs.mood); moodRef.current = prefs.mood;

  const total = prefs.seconds;
  const savePrefs = (p: Prefs) => { setPrefs(p); try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ } };

  // The page has its own music, so the player on every page gives way to it.
  useEffect(() => { stopPlayer(); music.setVolume(0.7); }, []);
  useEffect(() => { music.setMood(prefs.mood); }, [prefs.mood]);
  useEffect(() => onSoundsChange(setSounds), []);

  const stopClock = () => { if (interval.current !== null) { window.clearInterval(interval.current); interval.current = null; } };
  const finish = useCallback(() => {
    stopClock(); setRunning(false); setRemaining(0); setDone(true);
    music.pause(); void music.chime();
    haptic('success');
    setAnnounce('Session complete.');
  }, []);
  const startClock = useCallback(() => {
    stopClock();
    interval.current = window.setInterval(() => {
      const left = Math.max(0, (endAt.current - Date.now()) / 1000);
      setRemaining(left);
      if (left <= 0) finish();
    }, 250);
  }, [finish]);

  const toggle = () => {
    if (running) {
      stopClock(); setRunning(false); setRemaining(Math.max(0, (endAt.current - Date.now()) / 1000)); music.pause();
      setAnnounce('Paused.');
      return;
    }
    const from = remaining <= 0 ? total : remaining;
    setDone(false); setRemaining(from); setRunning(true);
    endAt.current = Date.now() + from * 1000;
    startClock();
    // The timer never waits for audio: a blocked or missing audio device still gets a working timer.
    music.play().catch(() => { /* audio blocked */ });
    setAnnounce(`Session started: ${spoken(Math.round(from))}.`);
  };
  const chooseLength = (seconds: number) => {
    savePrefs({ ...prefs, seconds }); setDone(false); setRemaining(seconds);
    if (running) endAt.current = Date.now() + seconds * 1000;
  };
  const again = () => { setDone(false); setRemaining(total); };

  // Leaving the page ends the session quietly.
  useEffect(() => () => { stopClock(); music.pause(); }, []);
  useEffect(() => { if (done) doneRef.current?.focus(); }, [done]);

  // Space starts and pauses, unless the member is on a control that uses Space itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat) return;
      const t = e.target as HTMLElement;
      if (t.closest('button, a, input, select, textarea')) return;
      e.preventDefault(); document.getElementById('focus-play')?.click();
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The scene behind the timer, one per mood, drawn on a canvas sized to the room.
  // Paused while the tab is hidden; a single still frame with reduced motion.
  useEffect(() => {
    const room = roomRef.current; const c = canvasRef.current; const g = c?.getContext('2d');
    if (!room || !c || !g) return;
    let w = 0; let h = 0; let d = 1; let raf = 0; let last = performance.now();
    const size = () => { d = Math.min(1.5, window.devicePixelRatio || 1); w = c.width = Math.round(room.clientWidth * d); h = c.height = Math.round(room.clientHeight * d); };
    const motes = Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 2 + 0.6, v: Math.random() * 0.3 + 0.1, p: Math.random() * 6 }));
    const rain = Array.from({ length: 180 }, () => ({ x: Math.random(), y: Math.random(), v: Math.random() * 0.8 + 0.7, l: Math.random() * 18 + 10 }));
    const bokeh = Array.from({ length: 12 }, () => ({ x: Math.random(), y: 0.65 + Math.random() * 0.35, r: Math.random() * 40 + 20, c: Math.random() > 0.5 ? '242,194,0' : '108,198,212' }));
    const streaks = Array.from({ length: 36 }, () => ({ x: Math.random(), y: 0.3 + Math.random() * 0.55, v: Math.random() * 1.2 + 0.4, l: Math.random() * 160 + 40, c: Math.random() > 0.6 ? '108,198,212' : '242,194,0' }));
    const frame = (now: number) => {
      const dt = Math.min(50, now - last) / 16.7; last = now;
      const amp = music.level();
      glowRef.current?.style.setProperty('transform', `scale(${(1 + amp * 0.35).toFixed(3)})`);
      const m = moodRef.current;
      const bg = g.createLinearGradient(0, 0, 0, h);
      if (m === 'library' || m === 'still') { bg.addColorStop(0, '#0f3f4d'); bg.addColorStop(1, '#061a2b'); }
      else if (m === 'monsoon') { bg.addColorStop(0, '#0b2f3b'); bg.addColorStop(1, '#04121e'); }
      else { bg.addColorStop(0, '#061a2b'); bg.addColorStop(1, '#030c15'); }
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      if (m === 'library' || m === 'still') {   // a reading lamp and dust in its light
        const lamp = g.createRadialGradient(w / 2, -h * 0.1, 10, w / 2, h * 0.2, h * 0.9);
        lamp.addColorStop(0, `rgba(255,216,61,${0.22 + amp * 0.1})`); lamp.addColorStop(1, 'rgba(255,216,61,0)');
        g.fillStyle = lamp; g.fillRect(0, 0, w, h);
        for (const p of motes) {
          p.y -= p.v * 0.0006 * dt; p.x += Math.sin(now / 2000 + p.p) * 0.0002 * dt; if (p.y < 0) p.y = 1;
          g.fillStyle = `rgba(255,236,170,${0.22 + 0.22 * Math.sin(now / 900 + p.p)})`; g.beginPath(); g.arc(p.x * w, p.y * h, p.s * d, 0, 7); g.fill();
        }
      } else if (m === 'monsoon') {   // rain over the lights of the city
        for (const b of bokeh) {
          const gr = g.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, b.r * d);
          gr.addColorStop(0, `rgba(${b.c},.16)`); gr.addColorStop(1, `rgba(${b.c},0)`);
          g.fillStyle = gr; g.fillRect(b.x * w - b.r * d, b.y * h - b.r * d, b.r * 2 * d, b.r * 2 * d);
        }
        g.strokeStyle = 'rgba(201,224,224,.3)'; g.lineWidth = 1.1 * d;
        for (const r of rain) { r.y += r.v * 0.014 * dt; if (r.y > 1.05) { r.y = -0.05; r.x = Math.random(); } g.beginPath(); g.moveTo(r.x * w, r.y * h); g.lineTo(r.x * w - 3 * d, r.y * h + r.l * d); g.stroke(); }
      } else {   // the night train: lights streaking past the window
        g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(0, h * 0.82, w, 2 * d);
        for (const s of streaks) {
          s.x -= s.v * 0.004 * dt; if (s.x < -0.3) { s.x = 1.1; s.y = 0.3 + Math.random() * 0.55; }
          const gr = g.createLinearGradient(s.x * w, 0, s.x * w + s.l * d, 0); gr.addColorStop(0, `rgba(${s.c},.5)`); gr.addColorStop(1, `rgba(${s.c},0)`);
          g.fillStyle = gr; g.fillRect(s.x * w, s.y * h, s.l * d, 2 * d);
        }
      }
      if (!reducedMotion() && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const restart = () => { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); };
    size(); restart();
    const ro = new ResizeObserver(() => { size(); restart(); }); ro.observe(room);
    const onVis = () => { if (!document.hidden) restart(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  // A new mood repaints the still frame when motion is reduced.
  useEffect(() => { if (reducedMotion()) window.dispatchEvent(new Event('resize')); }, [prefs.mood]);

  const accent = task ? departmentColour(byId, task.department_id) : 'var(--kitab-teal-300)';
  const C = 2 * Math.PI * 94;
  const moodLabel = music.MOOD_LIST.find((m) => m.id === prefs.mood)?.label ?? '';
  const back = task ? { to: `/work?task=${encodeURIComponent(task.assignment_id)}`, label: 'Back to the task' } : { to: '/', label: 'Back home' };

  return (
    <div className="page box page-wide">
      <section ref={roomRef} className="focus-room" data-theme="dark" data-mood={prefs.mood} style={{ '--accent': accent } as CSSProperties} aria-labelledby="focus-heading">
        <canvas ref={canvasRef} className="focus-scene" aria-hidden="true" />
        <p className="visually-hidden" aria-live="polite">{announce}</p>
        <div className="focus-top">
          <Link className="btn btn-text focus-back" to={back.to}><span aria-hidden="true">←</span> {back.label}</Link>
          <h1 id="focus-heading" className="focus-title">Focus</h1>
        </div>

        <div className="focus-center">
          <p className="focus-task">{task ? <>Focusing on: <strong>{task.title}</strong> · {departmentName(byId, task.department_id)}</> : 'Free focus'}</p>
          <div className="dial">
            <div ref={glowRef} className="dial-glow" />
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <circle className="dial-track" cx="100" cy="100" r="94" />
              <circle className="dial-value" cx="100" cy="100" r="94" strokeDasharray={C} strokeDashoffset={C * (1 - remaining / total)} />
            </svg>
            <span className="dial-time" role="timer" aria-label={`${fmt(Math.ceil(remaining))} remaining`}>{fmt(Math.ceil(remaining))}</span>
            <span className="dial-mood">{running ? moodLabel : done ? 'Done' : 'Ready'}</span>
          </div>
        </div>

        <div className="focus-controls">
          <div className="chips" role="group" aria-label="Music">
            {music.MOOD_LIST.map((m) => (
              <button key={m.id} type="button" className="chip" aria-pressed={prefs.mood === m.id} onClick={() => savePrefs({ ...prefs, mood: m.id })}>{m.label}</button>
            ))}
          </div>
          <button id="focus-play" type="button" className="focus-play" onClick={toggle}
            aria-label={running ? 'Pause the session and music' : remaining < total && remaining > 0 ? 'Resume the session and music' : 'Start the session and music'}>
            {running
              ? <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.5" fill="currentColor" /><rect x="14" y="5" width="4" height="14" rx="1.5" fill="currentColor" /></svg>
              : <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor" /></svg>}
          </button>
          <div className="chips" role="group" aria-label="Session length">
            {LENGTHS.map((l) => (
              <button key={l.seconds} type="button" className="chip" aria-pressed={prefs.seconds === l.seconds} onClick={() => chooseLength(l.seconds)}>{l.label}</button>
            ))}
          </div>
          <div className="focus-settings">
            <label className="focus-volume">Volume
              <input type="range" min="0" max="1" step="0.05" value={volume}
                onChange={(e) => { const v = Number(e.target.value); setVolume(v); music.setVolume(v); }} />
            </label>
            <label className="focus-toggle">
              <input type="checkbox" checked={sounds} onChange={(e) => setSoundsOn(e.target.checked)} />
              <span>Sounds in the portal (the task wheel ticks)</span>
            </label>
          </div>
          <p className="focus-note">{music.audioSupported()
            ? 'The music is composed live in your browser as you listen. Nothing is downloaded.'
            : 'This browser can’t play the music, but the timer works.'}</p>
        </div>

        {done && (
          <div className="focus-done" role="group" aria-labelledby="done-heading">
            <div className="focus-done-card">
              <span className="focus-done-seal" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="34" height="34"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <h2 id="done-heading">Session complete</h2>
              <p>You focused for {spoken(total)}. Stretch, drink some water.</p>
              <div className="actions">
                <Link ref={doneRef} className="btn btn-primary" to={back.to}>{back.label}</Link>
                <button type="button" className="btn btn-secondary" onClick={again}>Another session</button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
