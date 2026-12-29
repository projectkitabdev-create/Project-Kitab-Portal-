import { useEffect, useRef, type CSSProperties } from 'react';
import { startDotField } from '../components/landing/dotField';
import '../styles/landing.css';

// The signed-out landing (owner's pick: prototype A, 15 Dec 2026). Members who are already signed
// in never see it; it stands in front of Google sign-in for a first sign-in or after signing out.
// One authored moment: the Geometry Box tin tilts toward the cursor, and scrolling slides its lid
// down and away to show four compartments, each a link to the section that explains it. A gold
// "Sign in with Google" button stays in the top bar the whole way for anyone who just wants in.

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type Props = {
  busy: boolean; onSignIn: (another?: boolean) => void; notice?: string; farewell?: string | null;
  /** First name of the account last used on this device. */
  continueAs?: string | null;
};

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6C44.1 38 46.5 31.8 46.5 24.5z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-5 2.3-8.2 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

const ICONS = {
  today: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  work: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></>,
  drive: <><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  msg: <path d="M4 5h16v11H9l-5 4z" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
};
function Icon({ name }: { name: keyof typeof ICONS }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;
}

function SignInButton({ busy, onSignIn, big, name }: { busy: boolean; onSignIn: () => void; big?: boolean; name?: string | null }) {
  return (
    <button type="button" className={big ? 'lp-gbtn lp-gbtn--big' : 'lp-gbtn'} disabled={busy} onClick={onSignIn}>
      <span className="lp-g"><GoogleG /></span><span className="lp-gname">{busy ? 'Opening Google…' : name ? `Continue as ${name}` : 'Sign in with Google'}</span>
    </button>
  );
}

const tint = (c: string) => ({ '--c': c }) as CSSProperties;

export function Landing({ busy, onSignIn, notice, farewell, continueAs }: Props) {
  const signIn = () => onSignIn();
  const other = continueAs && (
    <button type="button" className="lp-other" disabled={busy} onClick={() => onSignIn(true)}>Not {continueAs}? Use another account</button>
  );
  const field = useRef<HTMLCanvasElement>(null);
  const topBar = useRef<HTMLElement>(null);
  const hero = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const lid = useRef<HTMLDivElement>(null);
  const sheen = useRef<HTMLSpanElement>(null);
  const hint = useRef<HTMLParagraphElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => (field.current ? startDotField(field.current, calm) : undefined), []);

  // The tin: tilt toward the pointer, lid off with scroll, compartments in. Transforms go straight
  // onto each moving element, so a frame restyles only the box, the lid, the hint and four cells.
  useEffect(() => {
    const heroEl = hero.current, boxEl = box.current, lidEl = lid.current, sheenEl = sheen.current, hintEl = hint.current, top = topBar.current;
    if (!heroEl || !boxEl || !lidEl || !sheenEl || !hintEl || !top) return;
    const stickEl = heroEl.firstElementChild as HTMLElement; // its height holds still while a phone's address bar slides
    const cells = [...boxEl.querySelectorAll<HTMLAnchorElement>('.lp-cell')];
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    let mx = 0, my = 0, tmx = 0, tmy = 0, raf = 0, open: boolean | null = null;

    const frame = () => {
      raf = 0;
      mx += (tmx - mx) * 0.14; my += (tmy - my) * 0.14;
      top.classList.toggle('is-stuck', window.scrollY > 24);
      const p = clamp((window.scrollY - heroEl.offsetTop) / Math.max(1, heroEl.offsetHeight - stickEl.offsetHeight));
      const still = calm();
      const l = still ? (p > 0.2 ? 1 : 0) : ease(clamp(p / 0.5));
      if (still) {
        lidEl.style.transition = 'opacity .3s ease'; lidEl.style.transform = 'none'; lidEl.style.opacity = l ? '0' : '1';
        boxEl.style.transform = 'none';
        cells.forEach((c) => { c.style.transition = 'opacity .3s ease'; c.style.transform = 'none'; c.style.opacity = l ? '1' : '0'; });
      } else {
        lidEl.style.transition = '';
        lidEl.style.opacity = String(1 - clamp((l - 0.82) / 0.18));
        lidEl.style.transform = `translateZ(30px) translateY(${(l * 116).toFixed(2)}%) rotateX(${(-l * 16).toFixed(2)}deg)`;
        cells.forEach((c, i) => {
          const q = ease(clamp((p - 0.26 - i * 0.06) / 0.26));
          c.style.transition = 'background .12s ease'; c.style.opacity = q.toFixed(3); c.style.transform = `scale(${(0.94 + q * 0.06).toFixed(4)})`;
        });
        const k = 1 - l * 0.75; // the tilt calms as the box opens, so the compartments can be read
        boxEl.style.transform = `rotateX(${(10 - my * 14 * k).toFixed(2)}deg) rotateY(${(-8 + mx * 18 * k).toFixed(2)}deg)`;
      }
      hintEl.style.opacity = String(1 - clamp(p * 5));
      // Compartments take focus and clicks only once the lid is off.
      const isOpen = l > 0.9;
      if (isOpen !== open) { open = isOpen; cells.forEach((c) => { c.tabIndex = isOpen ? 0 : -1; c.style.pointerEvents = isOpen ? '' : 'none'; }); }
      if (!still && Math.abs(tmx - mx) + Math.abs(tmy - my) > 0.002) ask();
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const onMove = (e: PointerEvent) => {
      tmx = e.clientX / window.innerWidth - 0.5; tmy = e.clientY / window.innerHeight - 0.5;
      const r = lidEl.getBoundingClientRect();
      sheenEl.style.background = `radial-gradient(460px circle at ${(e.clientX - r.left).toFixed(0)}px ${(e.clientY - r.top).toFixed(0)}px,rgba(255,255,255,.14),transparent 60%)`;
      ask();
    };
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
    if (fine) window.addEventListener('pointermove', onMove, { passive: true });
    frame();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', ask);
      window.removeEventListener('resize', ask);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  // Each example settles into place once, the first time it scrolls into view, and leans a few
  // degrees toward the pointer while the pointer is over it.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { threshold: 0.25 });
    el.querySelectorAll('.lp-show').forEach((s) => io.observe(s));
    const offs: (() => void)[] = [];
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      el.querySelectorAll<HTMLElement>('.lp-tilt').forEach((t) => {
        const move = (e: PointerEvent) => {
          if (calm()) return;
          const r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
          t.style.transition = 'transform .12s linear';
          t.style.transform = `perspective(1100px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg)`;
        };
        const leave = () => { t.style.transition = ''; t.style.transform = ''; };
        t.addEventListener('pointermove', move); t.addEventListener('pointerleave', leave);
        offs.push(() => { t.removeEventListener('pointermove', move); t.removeEventListener('pointerleave', leave); });
      });
    }
    return () => { io.disconnect(); offs.forEach((f) => f()); };
  }, []);

  // "Open the box" scrolls to the point where the lid is off, rather than jumping past the moment.
  const openBox = (e: React.MouseEvent) => {
    e.preventDefault();
    const h = hero.current;
    if (h) window.scrollTo({ top: h.offsetTop + (h.offsetHeight - window.innerHeight) * 0.78, behavior: calm() ? 'auto' : 'smooth' });
  };
  // Compartment links scroll to their section without changing the address.
  const jump = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div className="lp" data-theme="dark" ref={root}>
      <header className="lp-top" ref={topBar}>
        <span className="lp-brand"><img src="/brand/emblem.png" alt="" width={34} height={34} /><span><b>Project Kitab</b><small>Member portal</small></span></span>
        <span className="lp-hint">Here to get on with it?</span>
        <SignInButton busy={busy} onSignIn={signIn} name={continueAs} />
      </header>

      <canvas className="lp-field" ref={field} aria-hidden="true" />
      <main aria-label="Sign in">
        <section className="lp-hero" ref={hero} aria-labelledby="lp-h">
          <div className="lp-stick">
            <div className="lp-copy">
              {farewell && (
                <p className="lp-note" role="status">
                  <svg viewBox="0 0 40 40" width="22" height="22" aria-hidden="true"><circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M13 20.5l4.6 4.6L27.5 15" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  You’ve signed out. See you soon, {farewell}.
                </p>
              )}
              {notice && <p className="lp-note is-error" role="alert">{notice}</p>}
              <h1 className="lp-display" id="lp-h">Everything you do for Kitab, <em>in one box.</em></h1>
              <p>Your work and its dates, the drives you’re going to, your team’s messages and your hours. Open it and have a look.</p>
              <a className="lp-cue" href="#lp-f1" onClick={openBox}><Icon name="down" />Open the box</a>
              {other}
            </div>
            <div className="lp-stage">
              <div className="lp-box" ref={box}>
                <nav className="lp-tray" aria-label="What’s in the box">
                  <a className="lp-cell" href="#lp-f1" onClick={jump('lp-f1')} style={tint('var(--lp-gold)')}><span className="lp-ic"><Icon name="today" /></span><b>Today</b><span className="lp-sub">What’s due, and where to start</span></a>
                  <a className="lp-cell" href="#lp-f2" onClick={jump('lp-f2')} style={tint('var(--lp-teal)')}><span className="lp-ic"><Icon name="work" /></span><b>My work</b></a>
                  <a className="lp-cell" href="#lp-f3" onClick={jump('lp-f3')} style={tint('var(--lp-coral)')}><span className="lp-ic"><Icon name="drive" /></span><b>Drives</b></a>
                  <a className="lp-cell" href="#lp-f4" onClick={jump('lp-f4')} style={tint('var(--lp-violet)')}><span className="lp-ic"><Icon name="msg" /></span><b>Messages</b></a>
                </nav>
                <div className="lp-lid" ref={lid} aria-hidden="true">
                  <span className="lp-sheen" ref={sheen} />
                  <div className="lp-emboss"><img src="/brand/emblem.png" alt="" width={168} height={168} /><span className="lp-tagline" lang="hi-Latn">har haath mein kitab</span></div>
                  <div className="lp-sticker"><b>Your box</b>Member portal</div>
                </div>
              </div>
              <p className="lp-open-hint" ref={hint} aria-hidden="true"><Icon name="down" />Scroll to lift the lid</p>
            </div>
          </div>
        </section>

        <div className="lp-feats">
          <section className="lp-feat" id="lp-f1" aria-labelledby="lp-f1h">
            <div className="lp-say" style={tint('var(--lp-gold)')}><span className="lp-tab"><Icon name="today" /></span><h2 className="lp-display" id="lp-f1h">Today tells you where to start.</h2><p>Four boxes: what’s late, what’s due this week, what’s later and what’s with reviewers. Press one and the list below follows.</p></div>
            <div className="lp-show" aria-hidden="true"><div className="lp-tilt lp-tinp lp-thead"><p className="lp-k">Today · Content Writing</p><h3>Evening, Kavya.</h3>
              <div className="lp-counts"><div className="lp-cb is-late"><b>1</b><small>Late</small></div><div className="lp-cb"><b>3</b><small>This week</small></div><div className="lp-cb"><b>2</b><small>Later</small></div><div className="lp-cb"><b>1</b><small>With reviewers</small></div></div></div></div>
          </section>
          <section className="lp-feat" id="lp-f2" aria-labelledby="lp-f2h">
            <div className="lp-say" style={tint('var(--lp-teal)')}><span className="lp-tab"><Icon name="work" /></span><h2 className="lp-display" id="lp-f2h">Every piece of work has a date on it.</h2><p>A slip beside each task says when it’s due. Late ones turn coral, so nothing hides.</p></div>
            <div className="lp-show" aria-hidden="true"><div className="lp-tilt">
              <div className="lp-row lp-slab"><span className="lp-slip is-late"><b>12</b><i>Dec</i></span><div><h4>Proofread the volunteer handbook</h4><p>TSK-0143 · 3 days late</p></div><span className="lp-pill">In progress</span></div>
              <div className="lp-row lp-slab"><span className="lp-slip"><b>17</b><i>Dec</i></span><div><h4>Captions for the book drive photos</h4><p>TSK-0152 · PR and Outreach</p></div><span className="lp-pill is-rev">With reviewer</span></div>
              <div className="lp-row lp-slab"><span className="lp-slip"><b>20</b><i>Dec</i></span><div><h4>Draft the December newsletter</h4><p>TSK-0140 · Content Writing</p></div><span className="lp-pill">To do</span></div>
            </div></div>
          </section>
          <section className="lp-feat" id="lp-f3" aria-labelledby="lp-f3h">
            <div className="lp-say" style={tint('var(--lp-coral)')}><span className="lp-tab"><Icon name="drive" /></span><h2 className="lp-display" id="lp-f3h">Drives, and a place saved for you.</h2><p>See where the next drive is, how many places are left, and say you’re going in one press.</p></div>
            <div className="lp-show" aria-hidden="true"><div className="lp-tilt lp-tinp lp-drive"><div className="lp-when"><span className="lp-slip"><b>19</b><i>Dec</i></span><div><h4>Reading circle at the community library</h4><p>Saturday, 10:00 · Sector 9</p></div></div><div className="lp-cap"><i style={{ width: '60%' }} /></div><div className="lp-foot"><span>12 of 20 places taken</span><span className="lp-goin">I’m going</span></div></div></div>
          </section>
          <section className="lp-feat" id="lp-f4" aria-labelledby="lp-f4h">
            <div className="lp-say" style={tint('var(--lp-violet)')}><span className="lp-tab"><Icon name="msg" /></span><h2 className="lp-display" id="lp-f4h">Your team, a message away.</h2><p>Team channels, drive-day chats and announcements, with the hours you give counted as you go.</p></div>
            <div className="lp-show" aria-hidden="true"><div className="lp-tilt lp-tinp lp-msgs"><div className="lp-b"><small>Rohan · Lead</small>Library confirmed for Saturday. Who can bring the book crates?</div><div className="lp-b is-me"><small>You</small>I can. I’ll be there by 9:30.</div></div></div>
          </section>
        </div>

        <section className="lp-finish" aria-labelledby="lp-fin">
          <div className="lp-finish-tin">
            <img src="/brand/emblem.png" alt="" width={64} height={64} />
            <h2 className="lp-display" id="lp-fin">Your box is ready.</h2>
            <p>Sign in with the Google account your invitation was sent to.</p>
            <SignInButton busy={busy} onSignIn={signIn} name={continueAs} big />
            {other}
            {notice && <p className="lp-note is-error">{notice}</p>}
            <p className="lp-fine">Only members invited by Project Kitab can sign in.</p>
          </div>
        </section>
      </main>
      <footer className="lp-foot-line"><span>Project Kitab</span><span aria-hidden="true">·</span><span className="lp-tagline" lang="hi-Latn">har haath mein kitab</span></footer>
    </div>
  );
}
