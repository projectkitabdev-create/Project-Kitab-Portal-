import { useEffect, useMemo, useRef, useState } from 'react';
import { haptic } from '../lib/feedback';
import { sounds } from '../lib/sound';
import qrcode from 'qrcode-generator';
import type { CardStyle } from '../lib/card';
import '../styles/member-card.css';

/**
 * The member card. It leans toward the pointer, opens from its place on the page into a
 * centred view, and turns over to show the back.
 * - Every transform is written straight onto the element that moves (no React state per frame,
 *   no inherited CSS variables), and every motion starts from where the card is on screen, so it
 *   can be caught and reversed mid-flight.
 * - Tilt is for mouse and trackpad only; touch has no hover. Press feedback is for every input.
 * - Reduced motion: no tilt, the open card fades in place and its faces cross-fade.
 */
export type CardFaceData = {
  style: CardStyle;
  name: string;
  memberId: string;
  roleLine: string;
  membershipLine: string;
  departments: { id: string; name: string; colour: string }[];
  memberSince: string | null;
  photoUrl: string | null;
  credit: { hours: number; tasks: number; certificates: number } | null;
  verifyUrl: string;
};

const FLY = { duration: 520, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }; // the portal's drawer curve
const FADE_EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

/* A spring in Apple's terms: response (seconds to reach the target) and damping ratio (1 = no overshoot). */
class Spring {
  x: number; v = 0; target: number; k = 0; c = 0;
  constructor(value: number, response = 0.35, damping = 1) { this.x = value; this.target = value; this.k = (2 * Math.PI / response) ** 2; this.c = (4 * Math.PI * damping) / response; }
  step(dt: number) {
    const a = -this.k * (this.x - this.target) - this.c * this.v;
    this.v += a * dt; this.x += this.v * dt;
    if (Math.abs(this.x - this.target) < 0.001 && Math.abs(this.v) < 0.001) { this.x = this.target; this.v = 0; return false; }
    return true;
  }
}

const finePointer = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* One card on screen: its tilt, lift and (for the open card) flip. */
class CardMotion {
  rx = new Spring(0, 0.45, 0.85); ry = new Spring(0, 0.45, 0.85);
  lift = new Spring(1, 0.3, 1); shine = new Spring(0, 0.3, 1);
  flip = new Spring(0, 0.55, 0.78); // a turned card settles with a little sway
  raf = 0; last = 0;
  constructor(public el: HTMLElement, public maxTilt: number, public flipper: HTMLElement | null = null) {}
  kick() {
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - this.last) / 1000); this.last = now;
      let moving = false;
      for (const s of [this.rx, this.ry, this.lift, this.shine, this.flip]) moving = s.step(dt) || moving;
      this.paint();
      this.raf = moving ? requestAnimationFrame(tick) : 0;
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  paint() {
    this.el.style.transform = `rotateX(${this.rx.x.toFixed(3)}deg) rotateY(${this.ry.x.toFixed(3)}deg) scale(${this.lift.x.toFixed(4)})`;
    if (this.flipper) this.flipper.style.transform = `rotateY(${this.flip.x.toFixed(3)}deg)`;
    // The glare slides across the card and the foil films shift: transforms, never repainted gradients.
    const gx = -this.ry.x / this.maxTilt * 30, gy = this.rx.x / this.maxTilt * 30;
    this.el.querySelectorAll<HTMLElement>('.idc-glare').forEach((g) => {
      g.style.transform = `translate(${gx.toFixed(2)}%, ${gy.toFixed(2)}%)`; g.style.opacity = this.shine.x.toFixed(3);
    });
    const fx = this.ry.x / this.maxTilt * 18, fy = -this.rx.x / this.maxTilt * 18;
    this.el.querySelectorAll<HTMLElement>('.idc-holo-film').forEach((f) => { f.style.transform = `translate(${fx.toFixed(2)}%, ${fy.toFixed(2)}%)`; });
  }
  point(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    this.ry.target = Math.max(-1, Math.min(1, px * 2)) * this.maxTilt;
    this.rx.target = -Math.max(-1, Math.min(1, py * 2)) * this.maxTilt;
    this.shine.target = 1; this.kick();
  }
  rest() { this.rx.target = 0; this.ry.target = 0; this.shine.target = 0; this.lift.target = 1; this.kick(); }
  /** Wires pointer tilt and press feedback on the card's button; returns the unwire function. */
  wire(host: HTMLElement, hoverLift: number) {
    const move = (e: PointerEvent) => {
      if (!finePointer() || reduced() || e.pointerType !== 'mouse') return;
      if (hoverLift) this.lift.target = hoverLift;
      this.point(e);
    };
    const leave = () => this.rest();
    const down = () => { if (!reduced()) { this.lift.target = 0.97; this.kick(); } };
    const up = () => { this.lift.target = hoverLift && finePointer() ? hoverLift : 1; this.kick(); };
    host.addEventListener('pointermove', move); host.addEventListener('pointerleave', leave);
    host.addEventListener('pointerdown', down); host.addEventListener('pointerup', up);
    return () => {
      host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', leave);
      host.removeEventListener('pointerdown', down); host.removeEventListener('pointerup', up);
      this.stop();
    };
  }
}

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const monthYear = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(new Date(iso)) : null;
const fullDate = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso)) : '—';
const figure = (n: number) => String(Number(Number(n).toFixed(1)));

/** The verification code: a real QR code of the /verify link, drawn as one SVG path. */
function VerifyCode({ url }: { url: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    const size = qr.getModuleCount(); let path = '';
    for (let r = 0; r < size; r += 1) for (let c = 0; c < size; c += 1) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
    return { d: path, n: size };
  }, [url]);
  return (
    <svg className="L-qr" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label="Verification code: opens this card's check page">
      <path d={d} />
    </svg>
  );
}

function Photo({ d }: { d: CardFaceData }) {
  return (
    <div className="idc-photo">
      {d.photoUrl ? <img src={d.photoUrl} alt="" /> : <span className="idc-initials">{initialsOf(d.name)}</span>}
    </div>
  );
}

function Details({ d, chat }: { d: CardFaceData; chat?: boolean }) {
  const since = monthYear(d.memberSince);
  // A card has room for two departments. With more, it names the first (the primary) and counts
  // the rest; the back lists them all. Before 12 Dec 2026 a member in five or more departments
  // pushed the member ID and tagline off the card.
  const shown = d.departments.length <= 2 ? d.departments : d.departments.slice(0, 1);
  const more = d.departments.length - shown.length;
  return (
    <>
      <p className="L-name">{d.name}</p>
      <p className="L-role">{d.roleLine}</p>
      {d.departments.length > 0 && (
        <div className="L-depts">
          {shown.map((x) => <span key={x.id} style={{ ['--d' as string]: x.colour }}><span className="L-dn">{x.name}</span></span>)}
          {more > 0 && <span className="L-more">+{more} more<span className="visually-hidden"> {more === 1 ? 'department' : 'departments'}, listed on the back</span></span>}
        </div>
      )}
      <div className="L-foot">
        <div className="L-id">{!chat && <code>{d.memberId}</code>}{since && <span>Member since {since}</span>}</div>
        <span className="L-seal" aria-hidden="true"><span className="idc-holo-film" /><span className="L-seal-mark" /></span>
      </div>
      <p className="L-tagline">har haath mein kitab</p>
    </>
  );
}

function BackDetails({ d }: { d: CardFaceData }) {
  return (
    <>
      <VerifyCode url={d.verifyUrl} />
      <p className="L-verify"><b>Scan to verify</b>Shows a coordinator this membership is current</p>
      {d.credit && (
        <div className="L-credit">
          <div><b>{figure(d.credit.hours)}</b>hours</div>
          <div><b>{d.credit.tasks}</b>tasks approved</div>
          <div><b>{d.credit.certificates}</b>{d.credit.certificates === 1 ? 'certificate' : 'certificates'}</div>
        </div>
      )}
      <dl className="L-dl">
        <dt>Membership</dt><dd>{d.membershipLine}</dd>
        {/* Three names at most, so the footer stays on the card; Profile and Verify list them all. */}
        <dt>Departments</dt><dd>{d.departments.length === 0 ? 'None yet' : d.departments.length <= 3 ? d.departments.map((x) => x.name).join(', ')
          : `${d.departments.slice(0, 3).map((x) => x.name).join(', ')} and ${d.departments.length - 3} more`}</dd>
        <dt>Joined</dt><dd>{fullDate(d.memberSince)}</dd>
      </dl>
    </>
  );
}

function Front({ d, chat }: { d: CardFaceData; chat?: boolean }) {
  if (d.style === 'torn_sheet') {
    return (
      <div className="L">
        <div className="L-slot" aria-hidden="true" />
        <div className="l2-wrap"><div className="l2-sheet">
          <span className="L-wm" role="img" aria-label="Project Kitab" />
          <Photo d={d} />
          <Details d={d} chat={chat} />
        </div></div>
      </div>
    );
  }
  return (
    <div className="L">
      <div className="l3-sky">
        <div className="L-slot" aria-hidden="true" />
        <img className="L-wm" src="/brand/wordmark.png" alt="Project Kitab" />
        <div className="l3-sun"><span className="l3-rays" aria-hidden="true"><span className="idc-holo-film l3-gold" /></span><Photo d={d} /></div>
      </div>
      <div className="l3-paper"><Details d={d} chat={chat} /></div>
    </div>
  );
}

function Back({ d }: { d: CardFaceData }) {
  if (d.style === 'torn_sheet') {
    return (
      <div className="L">
        <div className="L-slot" aria-hidden="true" />
        <div className="l2-wrap"><div className="l2-sheet">
          <BackDetails d={d} />
          <div className="L-foot"><b>{d.name} · {d.memberId}</b></div>
        </div></div>
      </div>
    );
  }
  return (
    <div className="L">
      <div className="l3-sky">
        <div className="L-slot" aria-hidden="true" />
        <div className="L-head"><b>{d.name}</b><code>{d.memberId}</code></div>
      </div>
      <div className="l3-paper">
        <BackDetails d={d} />
        <div className="L-foot"><span className="L-tag">har haath mein kitab</span></div>
      </div>
    </div>
  );
}

const faceClass = (d: CardFaceData) => d.style === 'torn_sheet' ? 'mc-torn' : 'mc-sun';

/** Roughens the edges of the torn sheet. */
function PaperFilter() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <filter id="pk-card-rough" x="-4%" y="-4%" width="108%" height="108%">
      <feTurbulence type="fractalNoise" baseFrequency="0.045 0.07" numOctaves={4} seed={8} result="t" />
      <feDisplacementMap in="SourceGraphic" in2="t" scale={7} xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}

/** The same card as it appears in Messages: front only, still, and without the member ID or the check code. */
export function ChatCard({ data }: { data: CardFaceData }) {
  return (
    <div className="mc-scope mc-chat">
      {data.style === 'torn_sheet' && <PaperFilter />}
      <span className="idc"><span className="idc-tilt"><span className={`idc-face idc-front ${data.style === 'torn_sheet' ? 'mc-torn' : 'mc-sun'}`}><Front d={data} chat /></span></span></span>
    </div>
  );
}

export function MemberCard({ data }: { data: CardFaceData }) {
  const smallRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [flipped, setFlippedState] = useState(false);
  const api = useRef<{ flip: () => void; close: () => void } | null>(null);

  // The card hums a soft choir when the pointer (or a finger) reaches it.
  useEffect(() => {
    const el = smallRef.current; if (!el) return;
    const hum = () => sounds.cardHover();
    el.addEventListener('pointerenter', hum);
    return () => el.removeEventListener('pointerenter', hum);
  }, []);

  useEffect(() => {
    const small = smallRef.current!, dialog = dialogRef.current!;
    const fly = dialog.querySelector<HTMLElement>('.idc-fly')!;
    const big = dialog.querySelector<HTMLElement>('.idc-big')!;
    const hit = small.querySelector<HTMLButtonElement>('.idc-hit')!;
    const flipControl = dialog.querySelector<HTMLButtonElement>('[data-flip]')!;
    const scrim = dialog.querySelector<HTMLElement>('.idc-scrim')!;
    const controls = dialog.querySelector<HTMLElement>('.idc-controls')!;
    const smallMotion = new CardMotion(small.querySelector('.idc-tilt')!, 9);
    const bigMotion = new CardMotion(big.querySelector('.idc-tilt')!, 7, big.querySelector('.idc-flipper'));
    const unwire = [smallMotion.wire(small, 1.03), bigMotion.wire(big, 0)];
    let isFlipped = false, closing = false;

    /* Read where the open card is now, drop the running animation, measure its resting place, then
       animate from the read value: a close caught mid-open (or the reverse) never jumps. */
    const settle = () => {
      const cur = getComputedStyle(fly).transform;
      fly.getAnimations().forEach((a) => a.cancel());
      return { cur: cur === 'none' ? null : cur, home: fly.getBoundingClientRect() };
    };
    const overSmall = (home: DOMRect) => {
      const a = small.getBoundingClientRect();
      return `translate(${a.left - home.left}px, ${a.top - home.top}px) scale(${a.width / home.width})`;
    };
    const flyTo = (from: string, to: string, onDone?: () => void) => {
      const anim = fly.animate([{ transform: from }, { transform: to }], { ...FLY, fill: 'forwards' });
      if (onDone) anim.onfinish = onDone;
    };
    const fade = (el: HTMLElement, show: boolean, opts: { delay?: number; from?: number } = {}) => {
      const start = opts.from ?? Number(getComputedStyle(el).opacity);
      el.getAnimations().forEach((a) => a.cancel());
      el.animate([{ opacity: start }, { opacity: show ? 1 : 0 }], { duration: show ? 260 : 180, delay: opts.delay ?? 0, easing: FADE_EASE, fill: 'both' });
    };
    const setFlipped = (next: boolean) => {
      isFlipped = next; setFlippedState(next);
      big.classList.toggle('is-flipped', next);
      big.querySelector('.idc-front')!.setAttribute('aria-hidden', String(next));
      big.querySelector('.idc-back')!.setAttribute('aria-hidden', String(!next));
      if (!reduced()) { bigMotion.flip.target = next ? 180 : 0; bigMotion.kick(); }
    };
    const open = () => {
      closing = false;
      setFlipped(false); bigMotion.flip.x = 0; bigMotion.flip.v = 0; bigMotion.paint();
      if (!dialog.open) dialog.showModal();
      if (reduced()) {
        fade(fly, true, { from: 0 }); fade(scrim, true, { from: 0 }); fade(controls, true, { from: 0 });
      } else {
        const { cur, home } = settle();
        flyTo(cur || overSmall(home), 'none');
        // The card keeps the lean it had under the pointer and straightens in flight.
        bigMotion.rx.x = smallMotion.rx.x; bigMotion.ry.x = smallMotion.ry.x; bigMotion.rest();
        fade(scrim, true, { from: 0 }); fade(controls, true, { delay: 160, from: 0 });
      }
      small.style.visibility = 'hidden';
      smallMotion.rx.x = 0; smallMotion.ry.x = 0; smallMotion.rest();
      flipControl.focus({ preventScroll: true });
    };
    const close = () => {
      if (closing) return; closing = true;
      const done = () => {
        dialog.close(); small.style.visibility = ''; closing = false;
        fly.getAnimations().forEach((a) => a.cancel());
        hit.focus({ preventScroll: true });
      };
      fade(controls, false); fade(scrim, false);
      if (reduced()) { fade(fly, false); setTimeout(done, 190); return; }
      if (isFlipped) setFlipped(false);   // turn back to the front on the way home
      bigMotion.rest();
      const { cur, home } = settle();
      flyTo(cur || 'none', overSmall(home), done);
    };
    const toggle = () => { haptic('light'); setFlipped(!isFlipped); };
    const cancel = (e: Event) => { e.preventDefault(); close(); };
    hit.addEventListener('click', open);
    big.addEventListener('click', toggle);
    scrim.addEventListener('click', close);
    dialog.addEventListener('cancel', cancel);
    api.current = { flip: toggle, close };
    return () => {
      unwire.forEach((u) => u());
      hit.removeEventListener('click', open); big.removeEventListener('click', toggle);
      scrim.removeEventListener('click', close); dialog.removeEventListener('cancel', cancel);
      if (dialog.open) dialog.close();
      small.style.visibility = '';
      api.current = null;
    };
  }, []);

  const cls = faceClass(data);
  return (
    <div className="mc-scope">
      {/* Roughens the torn sheet's edges (used by .l2-wrap::before). */}
      <PaperFilter />
      {/* The artwork is not inside the button, so the button's name is just what it does. */}
      <div ref={smallRef} className="idc">
        <span className="idc-tilt" aria-hidden="true">
          <span className={`idc-face idc-front ${cls}`}><Front d={data} /><span className="idc-glare" /></span>
        </span>
        <button type="button" className="idc-hit" aria-haspopup="dialog" aria-label="Open your member card" />
      </div>
      <dialog ref={dialogRef} className="idc-dialog" aria-label="Your member card">
        <div className="idc-scrim" />
        <div className="idc-stage">
          <div className="idc-fly">
            {/* A press anywhere on the open card turns it over; keyboard users have the button below. */}
            <div className="idc-big">
              <span className="idc-tilt"><span className="idc-flipper">
                <span className={`idc-face idc-front ${cls}`}><Front d={data} /><span className="idc-glare" /></span>
                <span className={`idc-face idc-back ${cls}`} aria-hidden="true"><Back d={data} /><span className="idc-glare" /></span>
              </span></span>
            </div>
          </div>
          <div className="idc-controls">
            <button type="button" className="btn btn-primary" data-flip onClick={() => api.current?.flip()}>{flipped ? 'Show front' : 'Show back'}</button>
            <button type="button" className="btn btn-secondary" onClick={() => api.current?.close()}>Close</button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
