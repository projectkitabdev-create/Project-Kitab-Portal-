import { forgetPostLink, postLink } from '../lib/postLink';
import { Shapes, icon, type Os } from './art';
import { h, raw, type Html } from './html';
import { E, POP, SOFT, Spring, calm, project, rubber } from './motion';
import { TAGS, LATE_CHOICES, list, progress, views, type ViewName } from './views';
import { calendarFile, holds, leavingLate, ticketDrive, waits, type Drive, type Volunteer } from './model';
import { answer, load, saved, type Answer, type Loaded } from './store';
import { isPractice, rpc } from './server';
import { loadCovers } from '../lib/driveCover';
import { Kipo } from './kipo';
import { driveShown, openNow, wantedDrive } from './driveLink';
import { messageFor } from '../lib/errors';
import { isNetworkFailure } from '../lib/offline';
import type { LearnItem } from '../lib/learn';
import type { MyVolunteer, VolunteerNotice } from '../lib/volunteer';
import { currentSubscription, pushSupport, turnOffPush, turnOnPush, type PushSupport } from '../lib/push';

/* The volunteer app's shell: pages, tabs, panels and the finger. It draws views.ts into the page
   itself instead of through React, because on iPhone every page, panel and tab must be catchable
   mid-move (motion.ts). What differs per phone: iPhone moves on springs, Android on Material curves. */

type Page = { v: ViewName; id: string; el: HTMLElement; html: string; x: number; u: number; shade?: HTMLElement; spring?: Spring };
type Tab = 'today' | 'drives' | 'learn' | 'ask' | 'me';
type Field = 'name' | 'phone' | 'city' | 'area' | 'parentEmail' | 'note' | 'hard' | 'ask';
type State = Record<Field, string> & {
  stage: 'welcome' | 'setup' | 'main'; tab: Tab; step: number; age: '' | 'yes' | 'no'; heard: string; sending: boolean;
  err: Partial<Record<Field | 'age' | 'heard' | 'send', string>>; filter: string; card: number; rate: number; tags: Set<string>; notice: string;
  worked: '' | 'yes' | 'partly' | 'no'; topic: string; ages: string; hindi: boolean;
};
type Drag = {
  t: 'sheet' | 'back' | 'tab'; pointer: number; k: number; x0: number; y0: number; trail: [number, number][];
  base: number; wait: boolean; held: boolean; moved: boolean; at: number; right: boolean; page?: Page; cap: HTMLElement;
};
export type Deps = {
  email: string; mine: MyVolunteer | null; notice?: string;
  signIn: (another: boolean) => Promise<void>; signOut: () => Promise<void>; onMine: (mine: MyVolunteer) => void;
};

const TABS: [Tab, string, string][] = [['today', 'Today', 'ticket'], ['drives', 'Drives', 'cal'], ['learn', 'Learn', 'book'], ['ask', 'Ask', 'chat'], ['me', 'Me', 'me']];
/** Pages that may be redrawn when fresh drives arrive; the others hold something being typed. */
const LIVE: ViewName[] = ['today', 'drives', 'me', 'drive', 'past', 'details', 'brief', 'news', 'prefs', 'learn', 'module'];
const PRESSABLE = '.btn,.row,.chip,.seg button,.tg button,.rnd,.dc,.al button';
const WELCOMED = 'pk-volunteer-welcomed';
const INDIAN_MOBILE = /^(\+?91)?[6-9]\d{9}$/;

export class VolunteerApp {
  readonly ios: boolean;
  /** A real Apple device, not only the look: Windows laptops share the iPhone look but not Safari's ways. */
  private readonly apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  readonly email: string;
  s: State = {
    stage: 'welcome', tab: 'today', step: 0, name: '', phone: '', city: '', area: '', parentEmail: '', note: '', hard: '', ask: '', age: '', heard: '', sending: false,
    err: {}, filter: '', card: 0, rate: 0, tags: new Set(), notice: '',
    worked: '', topic: '', ages: '', hindi: false
  };
  savedAt: number | null = null;
  waiting: Answer[] = [];
  news: VolunteerNotice[] = [];
  learn: LearnItem[] = [];
  /** What this phone can do about notifications, and whether they are on. */
  readonly push: PushSupport = isPractice() ? 'unsupported' : pushSupport();
  pushOn = false;
  loadError = '';
  readonly kipo = new Kipo(this);
  private mine: MyVolunteer | null;
  private data: Loaded['data'] = { totalHours: 0, drives: [] };
  private loaded = false;
  private busyWith = false;

  private base!: Page;
  private stack: Page[] = [];
  private popping: Page | null = null;
  private coverPage: Page | null = null;
  private pages: HTMLElement; private tabs: HTMLElement; private covers: HTMLElement; private dim: HTMLElement;
  private sheet: HTMLElement; private sheetBody: HTMLElement; private alertBox: HTMLElement; private toastBox: HTMLElement;
  private sheetY!: Spring;
  private sheetH = 700;
  private tabX: Spring | null = null;
  private tabV: number | undefined;
  private mini = false;
  private used = false;
  private skipClick = false;
  /** The promise was held to the end and the finger is still down: lifting it must not press what is there now. */
  private heldThrough = false;
  private guard = false;
  private leavingGuard = false;
  private timers: Record<string, ReturnType<typeof setTimeout>> = {};
  private off = new AbortController();

  constructor(readonly root: HTMLElement, readonly os: Os, private deps: Deps) {
    this.ios = os === 'ios';
    this.email = deps.email;
    this.mine = deps.mine;
    this.s.notice = deps.notice ?? '';
    root.className = `app ${os}`;
    root.innerHTML = `<div class="pages"></div><nav class="tabs" aria-label="Main" hidden></nav><div class="covers"></div><div class="dim"></div>
      <div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div><div class="sbody"></div></div><div class="awrap"></div><div class="toast" role="status"></div>`;
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    this.pages = q('.pages'); this.tabs = q('.tabs'); this.covers = q('.covers'); this.dim = q('.dim');
    this.sheet = q('.sheet'); this.sheetBody = q('.sbody'); this.alertBox = q('.awrap'); this.toastBox = q('.toast');
    for (const [k, v] of Object.entries(Shapes)) root.style.setProperty(`--${k}`, v);
    if (this.ios) {
      for (const [n, e] of [['soft', SOFT], ['pop', POP]] as const) {
        root.style.setProperty(`--${n}`, e.easing);
        root.style.setProperty(`--${n}t`, `${e.duration}ms`);
      }
      this.sheetY = new Spring(700, (y) => {
        this.sheet.style.transform = `translateY(${y}px)`;
        this.dim.style.opacity = String(0.28 * Math.max(0, Math.min(1, 1 - y / this.sheetH)));
      });
      this.sheet.style.transform = 'translateY(700px)';
    }
    this.listen();
    void this.checkPush();
    if (!deps.mine) this.home();
    else if (!deps.mine.volunteer) { this.s.stage = 'setup'; this.home(); }
    else void this.start();
  }

  destroy(): void {
    this.off.abort();
    this.kipo.stop();
    Object.values(this.timers).forEach(clearTimeout);
    this.root.innerHTML = '';
  }

  /* ---------- what the screens read ---------- */
  icon(n: string): string { return icon(this.os, n); }
  get me(): Volunteer { return this.mine!.volunteer!; }
  get consentDays(): number { return this.mine?.consentDays ?? 7; }
  get drives(): Drive[] { return this.data.drives; }
  get hours(): number { return this.data.totalHours; }
  /** The notifications step comes last, only on a phone that can show them now. */
  get setupSteps(): number { return this.push === 'ready' && !this.pushBlocked ? 5 : 4; }
  get pushBlocked(): boolean { return this.push === 'ready' && Notification.permission === 'denied'; }
  drive(id: string): Drive | null { return this.data.drives.find((d) => d.driveId === id) ?? null; }
  isWaiting(d: Drive, fn: Answer['fn']): boolean { return this.waiting.some((w) => w.driveId === d.driveId && w.fn === fn); }
  /** Nothing is open or being typed, so the page may reload for a new version. */
  get idle(): boolean { return this.s.stage !== 'setup' && !this.stack.length && !this.coverPage && !this.layered; }
  private get layered(): boolean { return this.alertBox.classList.contains('on') || this.root.classList.contains('sheeton'); }
  /** As on the server: Kipo is for approved volunteers, and Learn also for those still waiting. */
  private get tabList(): typeof TABS {
    const status = this.mine?.volunteer?.status;
    return TABS.filter(([k]) => k === 'ask' ? status === 'approved' : k === 'learn' ? status === 'approved' || status === 'waiting' : true);
  }
  private get top(): Page { return this.stack.at(-1) ?? this.base; }

  /* ---------- data ---------- */
  private async start(): Promise<void> {
    this.s.stage = 'main';
    this.pages.innerHTML = `<section class="page"><div class="plain" role="status"><h1 class="big">Opening your page</h1></div></section>`;
    // A weak signal can take half a minute to fail. Show the saved ticket meanwhile.
    this.timers.slow = setTimeout(() => {
      void saved().then((l) => { if (l && !this.loaded) { this.take(l); this.arrive(); } });
    }, 2500);
    await this.refresh();
    this.arrive();
    if (this.me.status === 'approved') void this.kipo.load();   // so his answers are on the phone before the signal goes
  }

  private arrive(): void {
    if (this.base) { this.repaintLive(); return; }
    this.pages.innerHTML = '';
    this.home();
    const v = this.me;
    let seen = true;
    try { seen = localStorage.getItem(WELCOMED) === v.volunteerId; } catch { /* storage blocked: skip the welcome */ }
    if (v.status === 'approved' && !seen) {
      try { localStorage.setItem(WELCOMED, v.volunteerId); seen = true; } catch { /* storage blocked */ }
      if (seen && !this.drives.some((d) => d.mine)) { this.cover('approved'); return; }   // the linked drive opens after it
    }
    this.followLink();
  }

  /** Opens the drive whose shared link brought them here. Kept until they are approved and can join. */
  private followLink(): void {
    const id = isPractice() ? null : wantedDrive();
    const approved = this.me.status === 'approved';
    if (!id || (!approved && !openNow())) return;
    if (this.drive(id)) { this.open('drive', id); driveShown(approved); }
    else if (this.loaded) { driveShown(true); this.toast('That drive is over or no longer open to volunteers.'); }
  }

  private take(l: Loaded): void {
    this.data = l.data;
    this.savedAt = l.savedAt;
    if (l.news) this.news = l.news;
    this.learn = l.learn;
    this.waiting = l.waiting;
    if (l.mine?.volunteer) { this.mine = l.mine; this.deps.onMine(l.mine); }
    this.loadError = '';
    if (!isPractice()) void loadCovers(this.drives.map((d) => d.cover)).then((fresh) => { if (fresh && this.base && !this.off.signal.aborted) this.repaintLive(); }, () => undefined);
  }

  /** Fetches the drives again and shows what changed. */
  async refresh(): Promise<void> {
    if (this.s.stage !== 'main') return;
    const before = new Map(this.drives.map((d) => [d.driveId, d]));
    const known = this.loaded ? new Set(this.news.map((n) => n.id)) : null;
    try {
      const l = await load();
      if (this.off.signal.aborted) return;
      this.loaded = true;
      this.take(l);
      if (l.refused) this.toast(l.refused);
    } catch (e) {
      if (!this.drives.length) this.loadError = messageFor(e, 'Your drives could not be loaded.');
      else if (this.used) this.toast(messageFor(e, 'Your drives could not be updated.'));
    }
    if (!this.base) return;
    const news = this.drives.map((d) => ({ d, old: before.get(d.driveId) })).filter((x) => x.old);
    const arrived = news.find(({ d, old }) => d.mine?.arrivedAt && old!.mine && !old!.mine.arrivedAt)?.d;
    const placed = news.find(({ d, old }) => holds(d) && waits(old!))?.d;
    this.repaintLive();
    if (arrived) {
      if (this.base.v === 'today' && !this.stack.length && ticketDrive(this.drives) === arrived) this.tear();
      else this.toast('You’re checked in');
    } else if (placed) this.toast(`A place opened. You’re going to ${placed.title}`);
    else if (known) { const n = this.news.find((x) => !x.read && !known.has(x.id)); if (n) this.toast(n.title); }
  }

  private async checkPush(): Promise<void> {
    const on = this.push === 'ready' && Notification.permission === 'granted' && !!await currentSubscription().catch(() => null);
    if (on === this.pushOn || this.off.signal.aborted) return;
    this.pushOn = on;
    if (this.base) this.repaintLive();
  }

  /** The phone asks its own question here, so this must follow a tap. */
  private async setPush(on: boolean, el: HTMLElement | null): Promise<boolean> {
    let ok = false;
    await this.run(el, async () => {
      if (on) await turnOnPush(); else await turnOffPush();
      this.pushOn = on;
      ok = true;
    }, 'Notifications could not be changed. Try again.');
    return ok;
  }

  private async readNews(): Promise<void> {
    if (this.savedAt || !this.news.some((n) => !n.read)) return;
    try { await rpc('volunteer_notices_read'); } catch { return; }   // still unread: said again next time
    this.news = this.news.map((n) => ({ ...n, read: true }));
    if (this.base) this.repaintUnder();
  }
  /** Pages behind the one in front, so "New" stays visible while the list is being read. */
  private repaintUnder(): void {
    for (const p of [this.base, ...this.stack]) if (p !== this.top && LIVE.includes(p.v)) this.paint(p, true);
  }

  private repaintLive(): void {
    if (this.s.stage !== 'main') return;
    if (!this.tabList.some(([k]) => k === this.s.tab)) { this.s.tab = 'today'; this.home('tab'); return; }
    this.drawTabs();   // Ask appears with the approval
    for (const p of [this.base, ...this.stack]) if (LIVE.includes(p.v)) this.paint(p, true);
  }

  /** Runs one write. The button shows it is busy, and a failure is said, never swallowed. */
  private async run(el: HTMLElement | null, work: () => Promise<void>, failed: string): Promise<void> {
    if (this.busyWith) return;
    this.busyWith = true;
    el?.setAttribute('aria-busy', 'true');
    try { await work(); } catch (e) { this.toast(messageFor(e, failed)); } finally {
      this.busyWith = false;
      el?.removeAttribute('aria-busy');
    }
  }

  private async say(el: HTMLElement | null, a: Omit<Answer, 'at'>, then: () => void): Promise<void> {
    await this.run(el, async () => {
      const sent = await answer(a);
      await this.refresh();
      then();
      if (!sent) this.toast('No signal. Your answer is saved and will be sent later');
    }, 'That could not be saved.');
  }

  /* ---------- pages ---------- */
  private make(v: ViewName, id = '', cls = ''): Page {
    const el = document.createElement('section');
    el.className = `page ${cls}`;
    el.dataset.v = v;
    const p: Page = { v, id, el, html: '', x: 0, u: 0 };
    this.paint(p);
    return p;
  }

  private paint(p: Page, keep = false): void {
    const html = views[p.v](this, p.id).text;
    if (keep && html === p.html) return;
    const y = keep ? p.el.querySelector('.scroll')?.scrollTop ?? 0 : 0;
    const strips = keep ? [...p.el.querySelectorAll('.cards,.chips,.rail')].map((c) => c.scrollLeft) : [];
    const f = document.activeElement as HTMLElement | null;
    const focus = keep && f && p.el.contains(f) ? f.dataset.a : undefined;
    p.html = html;
    p.el.innerHTML = html;
    if (y) p.el.querySelector('.scroll')!.scrollTop = y;
    p.el.querySelectorAll('.cards,.chips,.rail').forEach((c, i) => { if (strips[i]) c.scrollLeft = strips[i]; });
    if (focus) p.el.querySelector<HTMLElement>(`[data-a="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    this.wire(p);
  }

  private wire(p: Page): void {
    if (p.v === 'ask') { this.kipo.attach(p.el); return; }
    const sc = p.el.querySelector<HTMLElement>('.scroll');
    const bar = p.el.querySelector<HTMLElement>('.bar');
    if (sc && bar) {
      let last = sc.scrollTop;
      const art = this.ios ? sc.querySelector<HTMLElement>('.hart') : null;
      const onScroll = () => {
        const y = sc.scrollTop;
        bar.classList.toggle('on', y > (sc.classList.contains('hero') ? 190 : 34));
        bar.classList.toggle('any', y > 4);
        if (art) art.style.transform = y < 0 ? `scale(${1 - y / 300})` : '';
        if (this.ios && p === this.base) {
          if (y > last + 6 && y > 60) this.shrinkTabs(true);
          else if (y < last - 6 || y < 20) this.shrinkTabs(false);
        }
        last = y;
      };
      sc.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    const slides = p.el.querySelector<HTMLElement>('.slides');
    slides?.addEventListener('scroll', () => {
      const n = Math.round(slides.scrollLeft / slides.clientWidth);
      for (const s of ['.wt', '.dots i']) p.el.querySelectorAll(s).forEach((e, i) => e.classList.toggle('on', i === n));
    }, { passive: true });
    p.el.querySelectorAll<HTMLElement>('.dots i').forEach((e, i) => e.addEventListener('click', () => slides?.scrollTo({ left: i * slides.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })));
    const cards = p.el.querySelector<HTMLElement>('.cards');
    cards?.addEventListener('scroll', () => {
      const count = cards.children.length;
      // The card nearest the middle: on a laptop the space beside the cards is wide.
      const mid = cards.getBoundingClientRect().left + cards.clientWidth / 2;
      const off = [...cards.children].map((c) => { const r = c.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - mid); });
      const n = off.indexOf(Math.min(...off));
      if (n === this.s.card) return;
      this.s.card = n;
      p.el.querySelector('.bwrap')!.firstElementChild!.outerHTML = progress(this, n + 1, count).text;
      const next = document.createElement('div');
      next.innerHTML = views[p.v](this, p.id).text;
      p.el.querySelector('.foot')!.innerHTML = next.querySelector('.foot')!.innerHTML;
    }, { passive: true });
  }

  /** Shows the first page of the current stage or tab. */
  private home(dir?: 'fwd' | 'rev' | 'tab'): void {
    const old = this.base as Page | undefined;
    clearTimeout(this.timers.old);
    this.endPop();
    this.pages.querySelectorAll('.gone,.shade').forEach((e) => e.remove());
    this.stack.forEach((p) => p.el.remove());
    this.stack = [];
    this.root.classList.remove('pushed');
    this.base = this.make(this.s.stage === 'main' ? this.s.tab : this.s.stage);
    const e = this.base.el;
    this.pages.append(e);
    this.drawTabs();
    if (old) {
      if (dir && dir !== 'tab' && !calm.matches) {
        const k = dir === 'fwd' ? 1 : -1;
        old.el.classList.add('gone');
        if (this.ios) {
          old.el.animate([{ transform: 'none' }, { transform: `translateX(${-28 * k}%)` }], { ...SOFT, fill: 'forwards' });
          e.animate([{ transform: `translateX(${100 * k}%)` }, { transform: 'none' }], SOFT);
        } else {
          old.el.animate([{ opacity: 1 }, { opacity: 0, transform: `translateX(${-40 * k}px)` }], { duration: 140, fill: 'forwards' });
          e.animate([{ opacity: 0, transform: `translateX(${70 * k}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, easing: E.md });
        }
        this.timers.old = setTimeout(() => old.el.remove(), this.ios ? SOFT.duration + 10 : 430);
      } else {
        old.el.remove();
        if (dir === 'tab') e.animate([{ opacity: 0.3 }, { opacity: 1 }], 160);
      }
    }
    if (dir !== 'tab') this.focus(e);
    this.syncHistory();
  }

  private focus(e: HTMLElement): void {
    const t = e.querySelector<HTMLElement>('h1');
    if (!t || !this.used) return;
    t.tabIndex = -1;
    t.focus({ preventScroll: true });
  }

  private place(p: Page): void { p.el.style.transform = p.x || p.u ? `translateX(${p.x - p.u}px)` : ''; }

  private endPop(): void {
    const p = this.popping;
    if (!p) return;
    this.popping = null;
    p.spring!.jump(this.root.offsetWidth);
    p.el.remove();
    p.shade!.remove();
  }

  open(v: ViewName, id = ''): void {
    if (this.stack.at(-1)?.v === v) return;
    this.endPop();
    this.s.err = {};
    if (v === 'brief') this.s.card = 0;
    if (v === 'report') this.s.note = '';
    if (v === 'phone') this.s.phone = this.me.phone ?? '';
    if (v === 'feedback') { this.s.rate = 0; this.s.tags.clear(); this.s.note = ''; this.s.worked = ''; this.s.hard = ''; }
    const under = this.top;
    const p = this.make(v, id, 'over');
    this.stack.push(p);
    this.pages.append(p.el);
    under.el.inert = true;
    this.root.classList.add('pushed');
    if (this.ios) {
      // A page and the one behind it move as one: the back page trails at 28% and dims.
      const shade = p.shade = document.createElement('i');
      shade.className = 'shade';
      p.el.before(shade);
      p.spring = new Spring(0, (x) => {
        const W = this.root.offsetWidth;
        const k = Math.max(0, Math.min(1, 1 - x / W));
        p.x = x;
        under.u = 0.28 * W * k;
        this.place(p);
        this.place(under);
        shade.style.opacity = String(0.16 * k);
      });
      if (calm.matches) p.el.animate([{ opacity: 0 }, { opacity: 1 }], 200);
      else p.spring.jump(this.root.offsetWidth);
      p.spring.to(0, { r: 0.42 });
    } else if (!calm.matches) p.el.animate([{ opacity: 0, transform: 'translateX(64px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: E.md });
    this.focus(p.el);
    this.syncHistory();
    if (v === 'news') void this.readNews();
    if (v === 'prefs') void this.checkPush();
  }

  back(v?: number): void {
    const p = this.stack.pop();
    if (!p) return;
    this.endPop();
    const under = this.top;
    under.el.inert = false;
    this.paint(under, true);
    if (!this.stack.length) this.root.classList.remove('pushed');
    p.el.classList.add('gone');
    this.syncHistory();
    if (this.ios) {
      if (!calm.matches) {
        this.popping = p;
        p.spring!.to(this.root.offsetWidth, { r: 0.38, v, done: () => this.endPop() });
        return;
      }
      under.u = 0;
      this.place(under);
      p.shade!.remove();
      p.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = () => p.el.remove();
      return;
    }
    if (calm.matches) { p.el.remove(); return; }
    p.el.animate([{ opacity: 1, transform: p.el.style.transform || 'none' }, { opacity: 0, transform: 'translateX(80px) scale(.92)' }], { duration: 220, easing: E.out, fill: 'forwards' })
      .onfinish = () => p.el.remove();
  }

  /** Redraws the page in front. iPhone segments slide from where they were. */
  private redraw(): void {
    const p = this.top;
    const was = this.ios ? [...p.el.querySelectorAll<HTMLElement>('.seg')].map((s) => (s.querySelector('.thumb') ? s.style.getPropertyValue('--at') : '')) : [];
    this.paint(p, true);
    if (this.ios && !calm.matches) p.el.querySelectorAll<HTMLElement>('.seg').forEach((s, i) => {
      const n = s.style.getPropertyValue('--at');
      if (was[i] && was[i] !== n) s.querySelector('.thumb')?.animate([{ transform: `translateX(${Number(was[i]) * 100}%)` }, { transform: `translateX(${Number(n) * 100}%)` }], SOFT);
    });
  }

  /* ---------- full-screen moments ---------- */
  private cover(v: ViewName, id = ''): void {
    this.covers.innerHTML = '';
    const p = this.coverPage = this.make(v, id, 'cv');
    const e = p.el;
    this.covers.append(e);
    this.covers.classList.add('on');
    this.pages.inert = this.tabs.inert = true;
    if (!calm.matches) {
      e.animate(this.ios ? [{ transform: 'translateY(100%)' }, { transform: 'none' }] : [{ opacity: 0, transform: 'translateY(60px) scale(.96)' }, { opacity: 1, transform: 'none' }],
        this.ios ? SOFT : { duration: 480, easing: E.md });
      e.querySelector('.printer .tk')?.animate([{ transform: 'translateY(-104%)' }, { transform: 'translateY(-62%)', offset: 0.35 }, { transform: 'translateY(-58%)', offset: 0.45 }, { transform: 'none' }],
        { duration: 1150, delay: 320, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'backwards' });
      e.querySelector('.pass')?.animate([{ opacity: 0, transform: 'translateY(60px) rotate(-7deg)' }, { opacity: 1, transform: 'none' }],
        { ...(this.ios ? POP : { duration: 620, easing: E.out }), delay: 260, fill: 'backwards' });
    }
    this.focus(e);
    this.syncHistory();
  }

  private uncover(tab: Tab): void {
    const p = this.coverPage;
    if (!p) return;
    this.coverPage = null;
    this.s.tab = tab;
    this.pages.inert = this.tabs.inert = false;
    this.home();
    const done = () => { p.el.remove(); if (!this.coverPage) this.covers.classList.remove('on'); this.followLink(); };
    if (calm.matches) { done(); return; }
    p.el.animate(this.ios ? [{ transform: 'none' }, { transform: 'translateY(100%)' }] : [{ opacity: 1 }, { opacity: 0, transform: 'translateY(40px)' }],
      { ...(this.ios ? SOFT : { duration: 200, easing: E.out }), fill: 'forwards' }).onfinish = done;
  }

  /** The bit of paper that falls out of a hole as it is punched. */
  private punch(hole: number, wait = 0): void {
    const o = this.top.el.querySelectorAll('.pun .o')[hole];
    if (!o || calm.matches) return;
    const c = document.createElement('i');
    c.className = 'chad';
    o.append(c);
    c.animate([{ opacity: 1, transform: 'none' }, { opacity: 1, transform: 'translate(3px,16px) rotate(25deg)', offset: 0.45 }, { opacity: 0, transform: 'translate(8px,54px) rotate(80deg)' }],
      { duration: 500, delay: wait, easing: E.out, fill: 'backwards' }).onfinish = () => c.remove();
    setTimeout(() => navigator.vibrate?.(14), wait);
  }

  /** Checked in: the last hole is punched and the stub tears off. */
  private tear(): void {
    this.punch(3);
    if (!calm.matches) this.base.el.querySelector('.tb')?.animate([{ transform: 'translateY(-12px)' }, { transform: 'translateY(5px) rotate(-2deg)', offset: 0.45 }, { transform: 'none' }], { duration: 560, easing: E.ios });
    this.focusStub();
  }
  private focusStub(): void { if (this.used) this.top.el.querySelector<HTMLElement>('.stub')?.focus({ preventScroll: true }); }

  /* ---------- tab bar ---------- */
  private drawTabs(): void {
    const show = this.s.stage === 'main';
    this.tabs.hidden = !show;
    this.root.classList.toggle('hastabs', show);
    if (!show) return;
    const list = this.tabList;
    const n = list.findIndex(([k]) => k === this.s.tab);
    if (this.tabs.querySelectorAll('.tg button').length !== list.length) {
      this.tabX = null;
      this.tabs.style.setProperty('--n', String(list.length));
      this.tabs.innerHTML = h`<div class="tg glass"><i class="ind"></i>${list.map(([k, label, i]) => h`<button type="button" data-a="tab:${k}" aria-label="${label}"><span class="ti">${raw(this.icon(i))}</span><span class="tl_">${label}</span></button>`)}</div>`.text;
    }
    this.tabs.querySelectorAll('.tg button').forEach((b, i) => { if (i === n) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (!this.ios) this.tabs.style.setProperty('--at', String(n));
    else if (!this.tabX) {
      const drop = this.tabs.querySelector<HTMLElement>('.ind')!;
      this.tabX = new Spring(n * 100, (x, v) => { drop.style.transform = `translateX(${x}%) scaleX(${1 + Math.min(0.2, Math.abs(v) / 3200)})`; });
      this.tabX.jump(n * 100);
    } else this.tabX.to(n * 100, this.tabV === undefined ? { r: 0.36 } : { d: 0.8, r: 0.36, v: this.tabV });
    this.tabV = undefined;
    this.shrinkTabs(false);
  }
  private shrinkTabs(on: boolean): void {
    if (!this.ios || this.tabs.hidden || this.mini === on) return;
    this.mini = on;
    this.tabs.classList.toggle('min', on);
  }

  /* ---------- panels, questions, messages ---------- */
  private openSheet(body: Html): void {
    this.sheetBody.innerHTML = body.text + (this.ios ? h`<button type="button" class="rnd sx" data-a="nosheet" aria-label="Close">${raw(this.icon('x'))}</button>`.text : '');
    if (this.ios) {
      const open = this.sheet.classList.contains('vis');
      this.sheet.classList.add('vis');
      this.sheetH = this.sheet.offsetHeight + 16;
      if (!open) this.sheetY.jump(this.sheetH);
      this.sheetY.to(0, { r: 0.4 });
      if (calm.matches) this.sheet.animate([{ opacity: 0 }, { opacity: 1 }], 200);
    } else this.sheet.style.cssText = this.dim.style.cssText = '';
    this.root.classList.add('sheeton');
    this.pages.inert = this.tabs.inert = true;
    const t = this.sheetBody.querySelector('h2')!;
    t.tabIndex = -1;
    t.focus({ preventScroll: true });
    this.sheet.setAttribute('aria-label', t.textContent ?? '');
    this.syncHistory();
  }

  private closeSheet(ms = 300, v?: number): void {
    if (!this.root.classList.contains('sheeton')) return;
    this.pages.inert = this.tabs.inert = false;
    this.root.classList.remove('sheeton');
    this.syncHistory();
    if (this.ios) { this.sheetY.to(this.sheetH, { r: 0.36, v, done: () => this.sheet.classList.remove('vis') }); return; }
    const t = calm.matches ? 0 : ms;
    this.sheet.style.transition = `transform ${t}ms ${E.ios},visibility 0s ${t}ms`;
    this.dim.style.transition = `opacity ${t}ms`;
    this.sheet.style.transform = this.dim.style.opacity = '';
  }

  private ask(iconName: string, title: string, text: string, no: string, yes: [string, string]): void {
    this.alertBox.innerHTML = h`<div class="al glassy" role="alertdialog" aria-modal="true" aria-labelledby="al-t" aria-describedby="al-p">${this.ios ? '' : h`<i class="ai">${raw(this.icon(iconName))}</i>`}<h2 id="al-t" tabindex="-1">${title}</h2><p id="al-p">${text}</p><div><button type="button" data-a="noalert">${no}</button><button type="button" class="red pri" data-a="${yes[1]}">${yes[0]}</button></div></div>`.text;
    this.alertBox.classList.add('on');
    this.pages.inert = this.tabs.inert = true;
    this.alertBox.querySelector('h2')!.focus({ preventScroll: true });
    this.syncHistory();
  }

  private closeAlert(): void {
    if (!this.alertBox.classList.contains('on')) return;
    if (this.ios && !calm.matches) {
      const ghost = this.alertBox.cloneNode(true) as HTMLElement;
      ghost.classList.add('bye');
      ghost.inert = true;
      this.root.append(ghost);
      ghost.firstElementChild!.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }], { duration: 170, easing: E.out, fill: 'forwards' }).onfinish = () => ghost.remove();
    }
    this.alertBox.classList.remove('on');
    this.alertBox.innerHTML = '';
    this.pages.inert = this.tabs.inert = false;
    this.syncHistory();
  }

  toast(t: string): void {
    this.toastBox.innerHTML = h`<span>${t}</span>`.text;
    this.toastBox.classList.add('on');
    clearTimeout(this.timers.toast);
    this.timers.toast = setTimeout(() => this.toastBox.classList.remove('on'), Math.max(3000, t.length * 70));
  }

  /* ---------- Android's Back ----------
     One spare history entry stands for "something is open", so the phone's Back closes that first.
     Not on iPhone: its own swipe would slide the whole page at the same time as ours. */
  private get closable(): boolean {
    return this.layered || !!this.coverPage || this.stack.length > 0 || (this.s.stage === 'main' && this.s.tab !== 'today') || (this.s.stage === 'setup' && this.s.step > 0 && this.s.step < 4);
  }
  private syncHistory(): void {
    if (this.apple || this.leavingGuard || this.guard === this.closable) return;
    if (this.closable) { this.guard = true; history.pushState({ open: true }, ''); }
    else { this.guard = false; this.leavingGuard = true; history.back(); }
  }
  private onPop(): void {
    if (this.leavingGuard) { this.leavingGuard = false; this.syncHistory(); return; }
    if (!this.guard) return;
    this.guard = false;
    if (this.alertBox.classList.contains('on')) this.closeAlert();
    else if (this.root.classList.contains('sheeton')) this.closeSheet();
    else if (this.coverPage) this.uncover('today');
    else if (this.stack.length) this.back();
    else if (this.s.stage === 'setup') this.act('stepback');
    else this.act('tab:today');
    this.syncHistory();
  }

  /* ---------- actions ---------- */
  private act(action: string, el: HTMLElement | null = null): void {
    const s = this.s;
    const [name, ...rest] = action.split(':');
    const v = rest.join(':');
    const d = this.drive(v);
    const on: Record<string, () => void> = {
      signin: () => void this.run(el, () => this.deps.signIn(v === 'other'), 'Google sign-in could not start.'),
      signout: () => { this.closeAlert(); void this.run(el, () => this.deps.signOut(), 'You could not be signed out. Try again.'); },
      alert: () => this.ask('out', 'Sign out?', this.waiting.length ? 'An answer you gave without signal hasn’t been sent yet. Signing out deletes it.' : 'You’ll need to sign in again on this phone.', 'Cancel', ['Sign out', 'signout']),
      noalert: () => this.closeAlert(),
      nosheet: () => this.closeSheet(),
      reload: () => void this.run(el, () => this.refresh(), 'Your drives could not be loaded.'),

      stepback: () => { if (s.step > 0 && s.step < 4 && !s.sending) { s.step--; s.err = {}; this.home('rev'); } },
      step: () => this.nextStep(),
      age: () => { s.age = v as State['age']; s.err = {}; this.redraw(); },
      heard: () => { s.heard = v; s.err = {}; this.redraw(); },

      tab: () => {
        const quiet = !this.stack.length && !this.coverPage;
        if (s.tab === v && quiet) { this.base.el.querySelector('.scroll')?.scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' }); return; }
        s.tab = v as Tab;
        this.home('tab');
        void this.refresh();
      },
      filter: () => { s.filter = v; this.redraw(); },
      topic: () => { s.topic = v; this.redraw(); },
      ages: () => { s.ages = v; this.redraw(); },
      lang: () => { s.hindi = v === 'hi'; this.repaintLive(); },
      worked: () => { s.worked = s.worked === v ? '' : v as State['worked']; this.redraw(); },
      learned: () => void this.say(el, { fn: 'learn_read', driveId: v }, () => { if (this.top.v === 'module') this.back(); this.toast('Marked as read'); }),
      open: () => this.open(rest[0] as ViewName, rest.slice(1).join(':')),
      back: () => this.back(),
      close: () => this.uncover(v as Tab),

      join: () => void this.join(v, el),
      confirm: () => void this.say(el, { fn: 'volunteer_confirm_drive', driveId: v }, () => { this.punch(1); this.focusStub(); }),
      briefed: () => void this.say(el, { fn: 'volunteer_read_briefing', driveId: v }, () => { if (this.top.v === 'brief') this.back(); this.punch(2, 340); }),
      sheet: () => this.openSheet(h`<h2>How late will you be?</h2><p>We’ll tell ${this.drive(rest.slice(1).join(':'))?.place?.leadName ?? 'your drive lead'} for you.</p>${list(this, LATE_CHOICES.map(([m, t]) => ({ i: 'clock', t: t[0].toUpperCase() + t.slice(1), a: `late:${m}:${rest.slice(1).join(':')}` })))}`),
      late: () => { this.closeSheet(); void this.say(null, { fn: 'volunteer_running_late', driveId: rest.slice(1).join(':'), minutes: Number(rest[0]) }, () => this.focusStub()); },
      leave: () => { if (d) this.ask('ticket', 'Give up your place?', leavingLate(d) ? 'The drive is less than 24 hours away, so we’ll tell your drive lead. Your place goes to the next person waiting.' : 'We’ll offer it to the next person waiting.', 'Keep my place', ['Give it up', `giveup:${v}`]); },
      unwait: () => { if (d) this.ask('clock', 'Leave the waitlist?', 'You’ll lose your place in the line.', 'Stay on it', ['Leave', `giveup:${v}`]); },
      giveup: () => { const waited = !!d && waits(d); this.closeAlert(); void this.leave(v, waited); },
      calendar: () => { if (d) void this.calendar(d); },

      nextcard: () => {
        const c = this.top.el.querySelector<HTMLElement>('.cards');
        const [a, b] = c ? [...c.children] as HTMLElement[] : [];
        if (c && b) c.scrollTo({ left: (b.offsetLeft - a.offsetLeft) * (s.card + 1), behavior: calm.matches ? 'auto' : 'smooth' });
      },
      rate: () => { s.rate = Number(v); this.redraw(); },
      tag: () => { if (!s.tags.delete(v)) s.tags.add(v); this.redraw(); },
      feedback: () => void this.feedback(v, el),
      parent: () => void this.parent(el),
      notifyon: () => void this.setPush(true, el).then((ok) => { if (ok || this.pushBlocked) this.finishSetup(); }),
      notifyskip: () => this.finishSetup(),
      push: () => void this.setPush(!this.pushOn, el).then(() => this.redraw()),
      reminders: () => void this.run(el, async () => { this.setMine(await rpc<MyVolunteer>('volunteer_set_reminders', { p_on: !this.me.notifyDrives })); this.redraw(); }, 'That could not be saved.'),
      report: () => void this.report(v, el),
      phone: () => void this.savePhone(el),
      kipo: () => this.kipo.act(v, el)
    };
    on[name]?.();
  }

  private nextStep(): void {
    const s = this.s;
    s.err = {};
    if (s.step === 0) {
      if (s.name.trim().length < 2) s.err.name = 'Enter your name';
      if (!s.age) s.err.age = 'Choose Yes or No';
      if (s.age === 'yes' && !INDIAN_MOBILE.test(s.phone.replace(/[\s()-]/g, ''))) s.err.phone = 'Enter a 10-digit Indian mobile number';
    }
    if (s.step === 1) {
      if (s.city.trim().length < 2) s.err.city = 'Enter your city';
      if (s.area.trim().length < 2) s.err.area = 'Enter your area';
    }
    if (s.step === 2 && !s.heard) s.err.heard = 'Choose one';
    if (Object.keys(s.err).length) {
      this.redraw();
      (this.base.el.querySelector<HTMLElement>('[aria-invalid]') ?? this.base.el.querySelector<HTMLElement>('[role=radio]'))?.focus({ preventScroll: true });
      return;
    }
    s.step++;
    this.home('fwd');
  }

  private async promised(): Promise<void> {
    const s = this.s;
    if (s.sending || s.step !== 3) return;
    s.sending = true;
    s.err = {};
    this.redraw();
    try {
      const mine = await rpc<MyVolunteer>('volunteer_sign_up', {
        p_name: s.name.trim(), p_adult: s.age === 'yes', p_phone: s.age === 'yes' ? s.phone : null,
        p_city: s.city.trim(), p_area: s.area.trim(), p_heard: s.heard, p_promise: true, p_link: postLink()
      });
      forgetPostLink();
      this.mine = mine;
      this.deps.onMine(mine);
      s.sending = false;
      if (this.setupSteps === 5) { s.step = 4; this.home('fwd'); return; }
      this.finishSetup();
    } catch (e) {
      s.sending = false;
      s.err.send = messageFor(e, 'Your request could not be sent.');
      this.redraw();
    }
  }

  private finishSetup(): void {
    const s = this.s;
    if (s.stage !== 'setup') return;
    s.stage = 'main';
    s.tab = 'today';
    this.home('fwd');
    void this.refresh();
  }

  private setMine(mine: MyVolunteer): void { this.mine = mine; this.deps.onMine(mine); }

  private async report(id: string, el: HTMLElement | null): Promise<void> {
    if (this.s.note.trim().length < 5) { this.s.err = { note: 'Say what is wrong, in a few words' }; this.redraw(); return; }
    await this.run(el, async () => {
      await rpc('volunteer_report_hours', { p_drive_id: id, p_message: this.s.note.trim() });
      await this.refresh();
      this.back();
      this.toast('Sent. The team will check it and tell you');
    }, 'Your report could not be sent.');
  }

  private async savePhone(el: HTMLElement | null): Promise<void> {
    if (!INDIAN_MOBILE.test(this.s.phone.replace(/[\s()-]/g, ''))) {
      this.s.err = { phone: 'Enter a 10-digit Indian mobile number' };
      this.redraw();
      this.top.el.querySelector<HTMLElement>('[data-f=phone]')?.focus({ preventScroll: true });
      return;
    }
    await this.run(el, async () => {
      this.setMine(await rpc<MyVolunteer>('volunteer_set_phone', { p_phone: this.s.phone }));
      this.back();
      this.toast('Number saved');
    }, 'Your number could not be saved.');
  }

  private async join(id: string, el: HTMLElement | null): Promise<void> {
    await this.run(el, async () => {
      const { standby } = await rpc<{ standby: boolean }>('volunteer_join_drive', { p_drive_id: id });
      await this.refresh();
      if (standby) this.toast('You’re on the waitlist');
      else this.cover('booked', id);
    }, 'You could not join this drive.');
    // Someone else may have taken the last place, or the drive may have closed.
    if (!this.coverPage) void this.refresh();
  }

  private async leave(id: string, waited: boolean): Promise<void> {
    await this.run(null, async () => {
      await rpc('volunteer_leave_drive', { p_drive_id: id });
      await this.refresh();
      this.toast(waited ? 'You’ve left the waitlist' : 'Your place is free for someone else');
    }, 'Your place could not be given up.');
  }

  private async feedback(id: string, el: HTMLElement | null): Promise<void> {
    const s = this.s;
    if (!s.rate) return;
    const said = (good: boolean) => [...s.tags].filter((t) => TAGS[t].good === good).map((t) => `${TAGS[t].text}.`);
    await this.run(el, async () => {
      await rpc('volunteer_send_feedback', { p_drive_id: id, p_rating: s.rate, p_went_well: said(true).join(' '), p_improve: [...said(false), s.note.trim()].filter(Boolean).join(' '),
        ...(this.drive(id)?.module ? { p_module_worked: s.worked || null, p_module_hard: s.hard.trim() } : {}) });
      await this.refresh();
      this.cover('thanks');
    }, 'Your feedback could not be sent.');
  }

  private async parent(el: HTMLElement | null): Promise<void> {
    const s = this.s;
    const email = s.parentEmail.trim();
    const wrong = (text: string) => { s.err = { parentEmail: text }; this.redraw(); this.top.el.querySelector<HTMLElement>('[data-f=parentEmail]')?.focus({ preventScroll: true }); };
    s.err = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { wrong('Enter their email address'); return; }
    if (email.toLowerCase() === this.email.toLowerCase()) { wrong('This is your own email. Enter your parent’s or guardian’s'); return; }
    await this.run(el, async () => {
      try {
        const mine = await rpc<MyVolunteer>('volunteer_set_parent_email', { p_email: email });
        this.mine = mine;
        this.deps.onMine(mine);
      } catch (e) {
        if (isNetworkFailure(e)) throw e;
        wrong(messageFor(e, 'That email could not be saved.'));
        return;
      }
      this.back();
      this.toast('Email saved. We’ll write to them soon');
    }, 'That email could not be saved.');
  }

  private async calendar(d: Drive): Promise<void> {
    const file = calendarFile(d);
    // iPhone's share sheet offers Calendar; elsewhere the file opens the calendar app.
    if (this.apple && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  /* ---------- the finger ---------- */
  private listen(): void {
    const R = this.root;
    const { signal } = this.off;
    const scale = () => R.getBoundingClientRect().width / R.offsetWidth || 1;

    R.addEventListener('pointerdown', (e) => {
      this.used = true;
      this.heldThrough = false;
      const b = (e.target as Element).closest<HTMLButtonElement>(PRESSABLE);
      if (this.ios || !b || b.disabled || calm.matches) return;
      const q = b.getBoundingClientRect();   // Material's ripple
      const size = Math.max(q.width, q.height) * 2.2;
      const i = document.createElement('i');
      i.className = 'rip';
      i.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - q.left - size / 2}px;top:${e.clientY - q.top - size / 2}px`;
      b.append(i);
      i.animate([{ transform: 'scale(.1)', opacity: 0.16 }, { transform: 'scale(1)', opacity: 0.12, offset: 0.6 }, { opacity: 0 }], { duration: 560, easing: E.out }).onfinish = () => i.remove();
    }, { capture: true, signal });
    R.addEventListener('click', (e) => {
      this.used = true;
      const t = e.target as HTMLElement;
      if (this.skipClick) { this.skipClick = false; e.preventDefault(); return; }
      if (this.heldThrough && e.detail) { this.heldThrough = false; e.preventDefault(); return; }
      const b = t.closest<HTMLButtonElement>('[data-a]');
      if (b && !b.disabled && b.dataset.a) { this.act(b.dataset.a, b); return; }
      if (t === this.dim) this.closeSheet();
      // detail 0: the keyboard or a screen reader pressed it, where holding is not possible.
      if (t.closest('[data-hold]') && e.detail === 0) void this.promised();
    }, { signal });
    R.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.f) this.s[t.dataset.f as Field] = t.value;
      if (t.dataset.f === 'ask') this.kipo.typing();
    }, { signal });
    R.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.alertBox.classList.contains('on')) this.closeAlert();
        else if (R.classList.contains('sheeton')) this.closeSheet();
        else if (this.stack.length) this.back();
      }
      const f = (e.target as HTMLElement).dataset?.f;
      if (e.key !== 'Enter' || !f || f === 'note') return;
      if (f === 'ask') { if (!e.isComposing) this.kipo.ask(this.s.ask); return; }
      if (this.s.stage === 'setup') this.nextStep();
      else if (f === 'parentEmail' || f === 'phone') this.act(f === 'phone' ? 'phone' : 'parent');
    }, { signal });
    addEventListener('popstate', () => this.onPop(), { signal });
    this.listenHold(signal);
    this.listenDrags(signal, scale);
  }

  /** Hold to promise: the fill shows time passing, and letting go cancels at once. */
  private listenHold(signal: AbortSignal): void {
    let hold: { b: HTMLElement; fill: HTMLElement; a: Animation } | null = null;
    this.root.addEventListener('pointerdown', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('[data-hold]');
      if (!b || b.disabled || e.button) return;
      const fill = b.firstElementChild as HTMLElement;
      b.classList.add('dn');
      const a = fill.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 1100, easing: 'linear', fill: 'forwards' });
      hold = { b, fill, a };
      a.onfinish = () => { hold = null; this.heldThrough = true; b.classList.remove('dn'); navigator.vibrate?.(18); void this.promised(); };
    }, { signal });
    const release = () => {
      if (!hold) return;
      const { b, fill, a } = hold;
      const from = getComputedStyle(fill).clipPath;
      a.onfinish = null;
      a.cancel();
      fill.animate([{ clipPath: from }, { clipPath: 'inset(0 100% 0 0)' }], { duration: 200, easing: E.out });
      b.classList.remove('dn');
      b.querySelector('span')!.textContent = 'Keep holding';
      hold = null;
    };
    addEventListener('pointerup', release, { signal });
    addEventListener('pointercancel', release, { signal });
    this.root.addEventListener('contextmenu', (e) => { if ((e.target as Element).closest('[data-hold]')) e.preventDefault(); }, { signal });
  }

  /** Panel down, page back, and the iPhone tab bar's droplet. */
  private listenDrags(signal: AbortSignal, scale: () => number): void {
    const R = this.root;
    let g: Drag | null = null;
    const begin = (t: Drag['t'], e: PointerEvent, more: Partial<Drag> & { cap: HTMLElement }) => {
      g = { t, pointer: e.pointerId, k: scale(), x0: e.clientX, y0: e.clientY, trail: [[e.timeStamp, t === 'sheet' ? e.clientY : e.clientX]], base: 0, wait: false, held: false, moved: false, at: 0, right: false, ...more };
    };

    if (this.ios) {
      R.addEventListener('touchstart', () => undefined, { passive: true, signal });   // Safari shows :active only when something listens
      this.sheet.addEventListener('pointerdown', (e) => {
        if (e.button || g) return;
        const y = this.sheetY.x;
        const moving = !!this.sheetY.frame;
        begin('sheet', e, { base: y, wait: !moving && !(e.target as Element).closest('.grab'), held: moving, cap: this.sheet });
        if (!moving) return;
        this.sheetY.jump(y);
        if (!R.classList.contains('sheeton')) { R.classList.add('sheeton'); this.pages.inert = this.tabs.inert = true; this.syncHistory(); }
      }, { signal });
      this.pages.addEventListener('pointerdown', (e) => {
        const p = this.stack.at(-1);
        if (g || e.button || !p || this.coverPage) return;
        const edge = (e.clientX - R.getBoundingClientRect().left) / scale() <= 22;
        if (!edge && (e.target as Element).closest('.chips,.rail,.cards,input,textarea')) return;
        const x = p.x;
        const moving = !!p.spring!.frame;
        begin('back', e, { page: p, base: x, wait: !moving, held: moving, cap: p.el });
        if (moving) p.spring!.jump(x);
      }, { signal });
      this.tabs.addEventListener('pointerdown', (e) => {
        const t = (e.target as Element).closest<HTMLElement>('.tg');
        if (t && !this.mini && !e.button && !g) begin('tab', e, { base: this.tabX!.x / 100, cap: t });
      }, { signal });
    } else {
      R.querySelector<HTMLElement>('.grab')!.addEventListener('pointerdown', (e) => {
        if (e.button || g) return;
        const y = new DOMMatrix(getComputedStyle(this.sheet).transform).m42;
        begin('sheet', e, { base: y, cap: this.sheet });
        this.sheet.style.transition = this.dim.style.transition = 'none';
        this.sheet.style.transform = `translateY(${y}px)`;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }, { signal });
      // Android's back gesture starts at either edge. An installed app gets the phone's own instead.
      this.pages.addEventListener('pointerdown', (e) => {
        const p = this.stack.at(-1);
        if (g || e.button || !p || (e.target as Element).closest('button,a')) return;
        const x = (e.clientX - R.getBoundingClientRect().left) / scale();
        const right = x > R.offsetWidth - 18;
        if (x > 22 && !right) return;
        begin('back', e, { page: p, right, cap: p.el });
        p.el.setPointerCapture(e.pointerId);
      }, { signal });
    }

    const settle = (o: Drag) => {
      g = null;
      if (!o.held) return;
      if (o.t === 'sheet') this.sheetY.to(0, { r: 0.36 });
      if (o.t === 'back') o.page!.spring!.to(0, { r: 0.38 });
    };

    addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.pointer) return;
      const upDown = g.t === 'sheet';
      const dx = (e.clientX - g.x0) / g.k;
      const dy = (e.clientY - g.y0) / g.k;
      g.trail.push([e.timeStamp, upDown ? e.clientY : e.clientX]);
      if (g.trail.length > 5) g.trail.shift();

      if (g.t === 'tab') {
        if (!g.moved && Math.abs(dx) <= 6) return;
        const q = g.cap.getBoundingClientRect();
        const w = (q.width - 8 * g.k) / this.tabList.length;
        const last = this.tabList.length - 1;
        g.moved = true;
        g.cap.classList.add('drag');
        // The droplet eases to the finger over the first 70px instead of jumping under it.
        const f = (e.clientX - q.left) / w - 0.5;
        const a = f + (g.base - (f - (dx * g.k) / w)) * Math.max(0, 1 - Math.abs(dx) / 70);
        g.at = a < 0 ? rubber(a, 1) : a > last ? last + rubber(a - last, 1) : a;
        this.tabX!.jump(g.at * 100);
        return;
      }
      if (this.ios) {
        // Wait for 10px so a tap stays a tap, then follow the finger exactly from there.
        if (g.wait) {
          const [along, across] = upDown ? [dy, dx] : [dx, dy];
          if ((Math.abs(across) > 10 && Math.abs(across) > Math.abs(along)) || (g.t === 'back' && along < -10)) { settle(g); return; }
          if (Math.abs(along) < 10) return;
          g.wait = false;
          const skip = Math.sign(along) * 10 * g.k;
          if (upDown) g.y0 += skip; else g.x0 += skip;
        }
        if (!g.moved) { g.moved = true; g.cap.setPointerCapture(e.pointerId); }
        const d = g.base + (upDown ? e.clientY - g.y0 : e.clientX - g.x0) / g.k;
        if (upDown) this.sheetY.jump(d < 0 ? rubber(d, this.sheetH) : d);
        else g.page!.spring!.jump(d < 0 ? rubber(d, R.offsetWidth) : d);
        return;
      }
      if (upDown) {
        let y = g.base + dy;
        if (y < 0) y = (y * 33) / (60 - 0.55 * y);
        g.at = y;
        this.sheet.style.transform = `translateY(${y}px)`;
        this.dim.style.opacity = String(Math.max(0, 1 - Math.max(0, y) / this.sheet.offsetHeight) * 0.45);
      } else {
        g.at = Math.max(0, g.right ? -dx : dx);
        const p = Math.min(1, g.at / 160);
        g.page!.el.style.transform = `translateX(${(g.right ? -1 : 1) * p * 14}px) scale(${1 - p * 0.1})`;
        g.page!.el.style.borderRadius = `${p * 30}px`;
      }
    }, { signal });

    const up = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.pointer) return;
      const o = g;
      g = null;
      const [a, b] = [o.trail[0], o.trail.at(-1)!];
      const ok = e.type !== 'pointercancel';
      /** The finger's speed as it left, in pixels a second. */
      const v = !ok || e.timeStamp - b[0] > 80 ? 0 : ((b[1] - a[1]) / Math.max(1, b[0] - a[0]) / o.k) * 1000;
      const swallowClick = () => { this.skipClick = true; setTimeout(() => { this.skipClick = false; }, 60); };

      if (o.t === 'tab') {
        if (!o.moved) return;
        o.cap.classList.remove('drag');
        swallowClick();
        const slots = v / ((o.cap.getBoundingClientRect().width / o.k - 8) / this.tabList.length);
        const n = Math.max(0, Math.min(this.tabList.length - 1, Math.round(o.at + project(slots, 0.99))));
        this.tabV = slots * 100;
        if (ok && this.tabList[n][0] !== this.s.tab) { this.act(`tab:${this.tabList[n][0]}`); return; }
        this.tabV = undefined;
        this.tabX!.to(this.tabList.findIndex(([k]) => k === this.s.tab) * 100, { d: 0.8, r: 0.36, v: slots * 100 });
        return;
      }
      if (this.ios) {
        if (!o.moved) { settle(o); return; }
        swallowClick();
        // Land where the flick was heading, at the speed the finger left.
        if (o.t === 'sheet') {
          if (ok && this.sheetY.x + project(v) > this.sheetH / 2) this.closeSheet(0, v);
          else this.sheetY.to(0, { d: Math.abs(v) > 200 ? 0.8 : 1, r: 0.34, v });
        } else if (ok && this.stack.at(-1) === o.page && o.page!.x + project(v) > R.offsetWidth / 2) this.back(v);
        else o.page!.spring!.to(0, { r: 0.38, v });
        return;
      }
      if (o.t === 'sheet') {
        const H = this.sheet.offsetHeight;
        if (ok && (o.at > H * 0.4 || (v > 400 && o.at > 8))) { this.closeSheet(Math.max(150, Math.min(300, (H - o.at) / Math.max(v / 1000, 0.5)))); return; }
        this.sheet.style.transition = `transform 240ms ${E.out}`;
        this.sheet.style.transform = 'none';
        this.dim.style.cssText = '';
      } else if (ok && o.at > 60 && this.stack.at(-1) === o.page) this.back();
      else {
        const el = o.page!.el;
        el.animate([{ transform: el.style.transform || 'none' }, { transform: 'none' }], { duration: 240, easing: E.out });
        el.style.transform = el.style.borderRadius = '';
      }
    };
    addEventListener('pointerup', up, { signal });
    addEventListener('pointercancel', up, { signal });
  }

}
