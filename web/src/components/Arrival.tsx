import { useEffect, useRef } from 'react';
import { reducedMotion } from '../lib/motion';
import '../styles/arrival.css';

// The arrival (owner's pick: "Lid off", 15 Dec 2026). It plays once, when a member comes back
// from Google sign-in, never on an ordinary open of the portal. The Geometry Box tin from the
// landing drops in with their name on its sticker, a sheen runs across the lid, the lid pops its
// catch and swings away, the four coloured compartments pop in, a ring of dots runs out across the
// screen, and the open tray grows out to the edges to show the portal underneath.
// A click, tap or key press skips to the end. Under reduced motion it is a short fade.
// When it plays: lib/arrival.ts.

const E = 'cubic-bezier(.32,.72,0,1)';
const O = 'cubic-bezier(.23,1,.32,1)';
// Beats, in ms from the start.
const LAND = 0, SHEEN = 420, LIFT = 700, CELLS = 860, WAVE = 960, GROW = 1240, END = 1900;

export function Arrival({ name, onDone }: { name: string; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const $ = <T extends Element>(s: string) => el.querySelector(s) as T;
    const tin = $<HTMLElement>('.ar-tin'), tilt = $<HTMLElement>('.ar-tilt'), lid = $<HTMLElement>('.ar-lid'), tray = $<HTMLElement>('.ar-tray');
    const sweep = $<HTMLElement>('.ar-sweep'), shadow = $<HTMLElement>('.ar-shadow'), win = $<HTMLElement>('.ar-window'), cv = $<HTMLCanvasElement>('.ar-ring');
    const cells = [...el.querySelectorAll<HTMLElement>('.ar-cell')];
    let raf = 0, finished = false;
    const finish = () => { if (!finished) { finished = true; done.current(); } };

    if (reducedMotion()) {
      el.classList.add('is-calm');
      const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 120, easing: 'ease-out', fill: 'forwards' });
      a.finished.then(finish, finish);
      return () => a.cancel();
    }

    const r = tin.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
    const sx = (W / r.width).toFixed(3), sy = (H / r.height).toFixed(3);
    const anims: Animation[] = [
      // The drop: falls in, overshoots a touch, settles; its shadow tightens as it lands.
      tilt.animate([
        { transform: 'translateY(-70px) rotateX(18deg) scale(.94)', opacity: 0 },
        { transform: 'translateY(6px) rotateX(-3deg) scale(1.01)', opacity: 1, offset: .62 },
        { transform: 'translateY(-2px) rotateX(1deg) scale(1)', offset: .82 },
        { transform: 'none', opacity: 1 }], { duration: 560, delay: LAND, easing: 'cubic-bezier(.33,1,.68,1)', fill: 'backwards' }),
      shadow.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1.05)', offset: .62 }, { opacity: 1, transform: 'none' }],
        { duration: 560, delay: LAND, easing: 'ease-out', fill: 'backwards' }),
      shadow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: GROW, fill: 'forwards' }),
      sweep.animate([{ translate: '-100% 0' }, { translate: '100% 0' }], { duration: 520, delay: SHEEN, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'both' }),
      // The catch: the lid lifts a few pixels, then swings down and away off the front.
      lid.animate([
        { transform: 'none', opacity: 1 },
        { transform: 'translateY(-10px) rotateX(7deg)', opacity: 1, offset: .16 },
        { transform: 'translateY(92%) rotateX(-20deg) rotateZ(-2deg)', opacity: 1, offset: .78 },
        { transform: 'translateY(124%) rotateX(-26deg) rotateZ(-3deg)', opacity: 0 }],
        { duration: 640, delay: LIFT, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'both' }),
      // The box answers the lid coming off with a small kick upward.
      tilt.animate([{ transform: 'none' }, { transform: 'translateY(-6px) scale(1.015)', offset: .35 }, { transform: 'none' }],
        { duration: 420, delay: LIFT + 140, easing: 'ease-out', composite: 'add' }),
      ...cells.map((c, i) => c.animate([
        { opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'scale(1.04)', offset: .6 }, { opacity: 1, transform: 'none' }],
        { duration: 380, delay: CELLS + i * 55, easing: O, fill: 'backwards' })),
      // Labels leave first, so the growing tray never shows giant words.
      ...cells.map((c) => c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, delay: GROW, easing: 'ease-out', fill: 'forwards' })),
      // The open tray grows out to the screen's edges; the window in the ground grows with it and
      // shows the portal underneath.
      tray.animate([{ transform: 'none', opacity: 1 }, { opacity: 0, offset: .45 }, { transform: `scale(${sx}, ${sy})`, opacity: 0 }], { duration: 620, delay: GROW, easing: E, fill: 'both' }),
      win.animate([{ transform: 'none', opacity: 1 }, { transform: `scale(${sx}, ${sy})`, opacity: 1, offset: .85 }, { transform: `scale(${sx}, ${sy})`, opacity: 0 }],
        { duration: 660, delay: GROW, easing: E, fill: 'both' }),
    ];

    // A ring of halftone dots runs out from the tin across the screen: the landing's field, one last time.
    const ring = cv.animate([{ opacity: 1 }, { opacity: 1, offset: .7 }, { opacity: 0 }], { duration: 900, delay: WAVE, fill: 'both' });
    anims.push(ring);
    const ctx = cv.getContext('2d');
    if (ctx) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.scale(dpr, dpr);
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, start = r.width * 0.45;
      const maxR = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 60, P = W < 700 ? 10 : 11, BAND = 30;
      const pts: number[] = [];
      for (let row = 0, y = 0; y < H + P; row++, y += P) for (let x = (row & 1) * P / 2; x < W + P; x += P) pts.push(x, y, Math.hypot(x - cx, y - cy));
      const draw = () => {
        raf = 0;
        const raw = (Number(ring.currentTime ?? 1e9) - WAVE) / 900;
        ctx.clearRect(0, 0, W, H);
        if (raw >= 1 || ring.playState === 'finished') return;
        if (raw >= 0) {
          const t = raw, rr = start + (1 - Math.pow(1 - t, 3)) * (maxR - start), fade = 1 - t * 0.6;
          ctx.fillStyle = '#9fe0ec';
          for (let i = 0; i < pts.length; i += 3) {
            const d = pts[i + 2] - rr, b = Math.exp(-(d * d) / (2 * BAND * BAND));
            if (b < 0.04) continue;
            ctx.globalAlpha = b * 0.55 * fade;
            ctx.beginPath(); ctx.arc(pts[i], pts[i + 1], 0.8 + b * 2.4, 0, 6.2832); ctx.fill();
          }
        }
        raf = requestAnimationFrame(draw);
      };
      raf = requestAnimationFrame(draw);
    }

    const skip = () => anims.forEach((a) => { try { a.finish(); } catch { /* gone */ } });
    window.addEventListener('keydown', skip);
    el.addEventListener('pointerdown', skip);
    // Ends when every beat has played (or been skipped); a safety timer covers a stalled tab.
    Promise.allSettled(anims.map((a) => a.finished)).then(finish);
    const safety = window.setTimeout(finish, END + 3000);
    return () => {
      window.removeEventListener('keydown', skip);
      el.removeEventListener('pointerdown', skip);
      window.clearTimeout(safety);
      if (raf) cancelAnimationFrame(raf);
      anims.forEach((a) => a.cancel());
    };
  }, []);

  return (
    <div className="ar" ref={root} aria-hidden="true">
      <div className="ar-window" />
      <canvas className="ar-ring" />
      <div className="ar-tin">
        <div className="ar-shadow" />
        <div className="ar-tilt">
          <div className="ar-tray">
            <div className="ar-cell" style={{ '--c': '#f5b800' } as React.CSSProperties}>Today</div>
            <div className="ar-cell" style={{ '--c': '#5fc0d4' } as React.CSSProperties}>My work</div>
            <div className="ar-cell" style={{ '--c': '#ff8a6b' } as React.CSSProperties}>Drives</div>
            <div className="ar-cell" style={{ '--c': '#b7a6f5' } as React.CSSProperties}>Messages</div>
          </div>
          <div className="ar-lid">
            <span className="ar-sweep" />
            <div className="ar-emboss"><img src="/brand/emblem.png" alt="" width={168} height={168} /><span className="ar-tagline" lang="hi-Latn">har haath mein kitab</span></div>
            <div className="ar-sticker"><b>{name}</b>Member portal</div>
          </div>
        </div>
      </div>
    </div>
  );
}
