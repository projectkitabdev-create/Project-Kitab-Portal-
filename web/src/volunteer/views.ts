import { Art, GOOGLE, type ArtName } from './art';
import type { VolunteerApp } from './app';
import { h, raw, type Html, type Part } from './html';
import {
  artOf, bareTime, booked, canLeave, canReport, canSayLate, confirmFrom, dayNo, daysTo, ended, history, holds, holes, longDate, mapLink, month, monthKey,
  onOffer, owesFeedback, phaseOf, phoneIn, plural, shortDate, shortDay, span, ticketDrive, time, waits, weekday, type Drive, type Phase
} from './model';
import { HEARD, daysUntil } from '../lib/volunteer';
import { coverUrl } from '../lib/driveCover';
import { ageWords, inWords, minutesOf, safeDriveUrl, type LearnItem } from '../lib/learn';
import { lastAccount } from '../lib/lastAccount';

export type ViewName = 'welcome' | 'setup' | 'today' | 'drives' | 'me' | 'drive' | 'brief' | 'lesson' | 'rules' | 'feedback' | 'parent' | 'past' | 'details' | 'approved' | 'booked' | 'thanks' | 'ask' | 'news' | 'prefs' | 'report' | 'phone' | 'learn' | 'module';
type A = VolunteerApp;

export const RULES = [
  ['clock', 'Be on time, and stay', 'Arrive when your ticket says and stay until cleanup is done.'],
  ['heart', 'Ask before you help', 'Ask a child before any physical contact, even to guide a hand.'],
  ['cam', 'No photos on your accounts', 'Never post a photo of a child on your own accounts.'],
  ['cal', 'Tell us early', 'If you can’t come, say so 24 hours before.']
];
/* docs/departments/volunteer-management.md, "Teaching" */
const LESSON = [
  ['Show', '5 min', 'Read a page aloud and point at the words.'], ['Try', '10 min', 'Read the same page together.'],
  ['Apply', '10 min', 'Each child reads one line.'], ['Share', '5 min', 'Ask what they liked, and why.']
];
const SETUP = [
  ['What should we call you?', 'Your drive lead uses this to find you on the day.'], ['Where can you volunteer?', 'Your neighbourhood is enough. We don’t need your address.'],
  ['How did you hear about us?', 'This helps us find more volunteers.'], ['Our promise to every child', 'Every volunteer agrees to these four things.'],
  ['Hear from us', 'Your request is with the team. Turn on notifications and we’ll tell you:']
];
export const TAGS: Record<string, { text: string; good: boolean }> = {
  fun: { text: 'The children enjoyed it', good: true }, lead: { text: 'Great drive lead', good: true },
  books: { text: 'We needed more books', good: false }, big: { text: 'My group was too big', good: false }, short: { text: 'Not enough time', good: false }
};

/* ---------- pieces ---------- */
const art = (n: ArtName) => raw(Art[n]());
/** The drive's photo, over the drawing that shows until it loads, with no signal, or when there is none. */
const pic = (d: Drive) => { const url = coverUrl(d.cover); return h`${art(artOf(d))}${url ? h`<img class="dphoto" src="${url}" alt="">` : ''}`; };
const ic = (a: A, n: string) => raw(a.icon(n));

export function btn(a: A, text: Part, action: string, kind = 'go', o: { icon?: string; off?: boolean } = {}): Html {
  return h`<button type="button" class="btn ${kind}" data-a="${action}" ${o.off ? raw('disabled') : ''}>${o.icon ? ic(a, o.icon) : ''}<span>${text}</span></button>`;
}
const linkBtn = (text: Part, href: string, kind = 'go') => h`<a class="btn ${kind}" href="${href}" target="_blank" rel="noopener noreferrer"><span>${text}</span></a>`;
const bar = (a: A, title: string, back = false) => h`<header class="bar">${back ? h`<button type="button" class="rnd glass" data-a="back" aria-label="Back">${ic(a, 'back')}</button>` : ''}<span class="inl" aria-hidden="true">${title}</span></header>`;

export type Row = { i?: string; t: Part; s?: Part; v?: Part; a?: string; href?: string; red?: boolean; sw?: boolean };
export function list(a: A, rows: (Row | false | null | undefined)[], title?: Part, foot?: Part): Html {
  const items = rows.filter((r): r is Row => !!r);
  if (!items.length) return raw('');
  return h`${title ? h`<h2 class="lh">${title}</h2>` : ''}<ul class="list">${items.map((r) => {
    const inner = h`${r.i ? h`<i class="li-i">${ic(a, r.i)}</i>` : ''}<span class="li-t">${r.t}${r.s ? h`<small>${r.s}</small>` : ''}</span>${r.v ? h`<em>${r.v}</em>` : ''}`;
    const next = r.red ? '' : h`<i class="nx">${ic(a, 'next')}</i>`;
    if (r.href) return h`<li><a class="row" href="${r.href}" target="_blank" rel="noopener noreferrer">${inner}${next}</a></li>`;
    if (r.sw !== undefined) return h`<li><button type="button" class="row" role="switch" aria-checked="${r.sw ? 'true' : 'false'}" data-a="${r.a}">${inner}<i class="sw"><i>${a.ios ? '' : ic(a, r.sw ? 'check' : 'x')}</i></i></button></li>`;
    return h`<li>${r.a ? h`<button type="button" class="row ${r.red ? 'red' : ''}" data-a="${r.a}">${inner}${next}</button>` : h`<div class="row">${inner}</div>`}</li>`;
  })}</ul>${foot ? h`<p class="lf">${foot}</p>` : ''}`;
}

function field(a: A, id: 'name' | 'phone' | 'city' | 'area' | 'parentEmail', label: string, attrs: string, hint?: string): Html {
  const e = a.s.err[id];
  return h`<div class="fld ${e ? 'bad' : ''}"><label><span>${label}</span><input data-f="${id}" value="${a.s[id]}" placeholder=" " ${raw(attrs)} ${e ? raw(`aria-invalid="true" aria-describedby="e-${id}"`) : ''}></label></div>${
    e ? h`<p class="err" role="alert" id="e-${id}">${e}</p>` : hint ? h`<p class="lf">${hint}</p>` : ''}`;
}
const chip = (a: A, on: boolean, action: string, text: string, role: 'radio' | 'toggle') =>
  h`<button type="button" class="chip" ${raw(role === 'radio' ? `role="radio" aria-checked="${on}"` : `aria-pressed="${on}"`)} data-a="${action}">${!a.ios && on ? ic(a, 'check') : ''}${text}</button>`;

const words = (a: A, v: LearnItem) => inWords(v, a.s.hindi);
const language = (a: A) => h`<div class="chips" role="radiogroup" aria-label="Language">${chip(a, !a.s.hindi, 'lang:en', 'English', 'radio')}${chip(a, a.s.hindi, 'lang:hi', 'हिन्दी', 'radio')}</div>`;

/** iPhone: segments. Android: the wavy progress line. */
export function progress(a: A, n: number, of: number): Html {
  const label = `Step ${n} of ${of}`;
  if (a.ios) return h`<div class="prog" role="img" aria-label="${label}">${Array.from({ length: of }, (_, i) => h`<i class="${i < n ? 'y' : ''}"></i>`)}</div>`;
  const W = 320;
  const end = (W * n) / of;
  const p: string[] = [];
  for (let x = 4; x <= end - 4; x += 2) p.push(`${x} ${(8 + 3 * Math.sin(x / 6.4)).toFixed(1)}`);
  return h`<svg class="wave" viewBox="0 0 ${W} 16" role="img" aria-label="${label}"><path d="M${p.join('L')}"/>${n < of ? h`<path class="r" d="M${end + 6} 8H${W - 4}"/>` : ''}<circle cx="${W - 3}" cy="8" r="2"/></svg>`;
}

type Stub = { title: string; text: Part; go?: Html; alt?: Html[] };
function ticket(t: { art: Html; title: string; big: string; line1: string; line2: string; holes: boolean[]; info?: Html; stub?: Stub; torn?: boolean }): Html {
  return h`<article class="tk ${t.torn ? 'torn' : ''}" aria-label="Your ticket"><div class="ta"><div class="tart">${t.art}<span>${t.title}</span></div>
    <div class="tin"><div class="twhen"><b>${t.big}</b><span>${t.line1}<br>${t.line2}</span></div>${t.info ?? ''}
    <ol class="pun" aria-label="Progress">${['Booked', 'Confirmed', 'Briefed', 'Arrived'].map((w, i) => h`<li class="${t.holes[i] ? 'y' : ''}"><span class="o"></span>${w}<span class="vh">${t.holes[i] ? ', done' : ', not yet'}</span></li>`)}</ol></div></div>
    ${t.stub ? h`<div class="tb"><h2 class="stub" tabindex="-1">${t.stub.title}</h2><p>${t.stub.text}</p>${t.stub.go ?? ''}${t.stub.alt?.length ? h`<div class="two">${t.stub.alt}</div>` : ''}</div>` : ''}</article>`;
}

const LATE: Record<number, string> = { 10: 'about 10 minutes', 20: 'about 20 minutes', 30: '30 minutes or more' };
export const LATE_CHOICES = Object.entries(LATE);

function driveTicket(a: A, d: Drive, o: { lite?: boolean } = {}): Html {
  const phase = phaseOf(d);
  const p = d.place;
  const lead = p?.leadName ?? 'Your drive lead';
  const cant = canLeave(d) ? btn(a, 'I can’t come', `leave:${d.driveId}`, 'soft') : null;
  const briefing = p?.brief ? btn(a, 'Briefing', `open:brief:${d.driveId}`, 'soft') : null;
  const alt = (...x: (Html | null)[]) => x.filter((b): b is Html => !!b);
  const m = d.mine!;
  const mod = d.module;
  const stubs: Record<Phase, () => Stub> = {
    joined: () => ({ title: 'You have a place', text: `Open this page from ${shortDate(confirmFrom(d))} to say you’re still coming.`, alt: alt(btn(a, 'Add to calendar', `calendar:${d.driveId}`, 'soft'), cant) }),
    confirm: () => ({ title: 'Are you still coming?', text: 'Tell us now so the children are not left waiting.', go: btn(a, 'I’m coming', `confirm:${d.driveId}`), alt: alt(cant) }),
    brief: () => ({ title: 'Read your briefing', text: 'A few short cards. Everyone reads them before a drive.', go: btn(a, 'Open the briefing', `open:brief:${d.driveId}`), alt: alt(cant) }),
    ready: () => mod && !mod.read ? ({ title: 'Read your module', text: `${mod.title}. It takes a few minutes, and works with no signal.`, go: btn(a, 'Read the module', `open:module:${mod.versionId}`), alt: alt(briefing, cant) }) : ({ title: 'You’re all set', text: p?.brief ? `${lead} will meet you there.` : `${lead} hasn’t written the briefing yet. Look here again before you leave.`, alt: alt(briefing, cant) }),
    day: () => ({
      title: `Find ${lead}`, text: m.lateMinutes ? `${a.isWaiting(d, 'volunteer_running_late') ? 'We’ll tell your drive lead once you have signal: you’ll be' : `${lead} knows you’ll be`} ${LATE[m.lateMinutes]} late.` : 'Your drive lead checks you in when you arrive.',
      go: p ? linkBtn('Get directions', mapLink(d)) : undefined, alt: alt(briefing, canSayLate(d) ? btn(a, m.lateMinutes ? 'Change how late' : 'Running late', `sheet:late:${d.driveId}`, 'soft') : null)
    }),
    in: () => ({ title: 'You’re checked in', text: `You arrived at ${time(m.arrivedAt!)}. Ask ${lead} for your group.`, go: mod ? btn(a, 'Open the module', `open:module:${mod.versionId}`) : btn(a, 'How a lesson runs', 'open:lesson'), alt: alt(briefing) }),
    after: () => ({ title: 'How did it go?', text: `${m.hours ? `Your ${plural(m.hours, 'hour')} ${m.hours === 1 ? 'is' : 'are'} counted. ` : ''}Tell us while you still remember.`, go: btn(a, 'Give feedback', `open:feedback:${d.driveId}`) })
  };
  const today = daysTo(d.startsAt) === 0 && phase !== 'after';
  const contact = p?.brief?.contact;
  const tel = phoneIn(contact);
  const who = h`<small>${contact ? 'Call on the day' : 'Drive lead'}</small><b>${contact ?? lead}</b>${contact ? h`<span>Drive lead: ${lead}</span>` : ''}`;
  const info = p && !o.lite && phase !== 'after'
    ? h`<div class="tinf"><a href="${mapLink(d)}" target="_blank" rel="noopener noreferrer"><small>Where</small><b>${p.location}</b>${p.brief ? h`<span>Report to ${p.brief.reportingPoint}</span>` : ''}<i>${ic(a, 'go')}</i></a>${
      tel ? h`<a href="tel:${tel}">${who}<i>${ic(a, 'tel')}</i></a>` : h`<div>${who}</div>`}${
      mod ? h`<button type="button" data-a="open:module:${mod.versionId}"><small>${mod.read ? 'Module, read' : 'Read the module'}</small><b>${mod.title}</b><i>${ic(a, 'book')}</i></button>` : ''}</div>` : undefined;
  return ticket({
    art: pic(d), title: d.title, holes: holes(d), info, torn: phase === 'in' || phase === 'after', stub: o.lite ? undefined : stubs[phase](),
    big: today ? bareTime(d.startsAt) : `${shortDay(d.startsAt)} ${dayNo(d.startsAt)}`, line1: today ? `until ${time(d.endsAt)}` : month(d.startsAt), line2: today ? 'today' : span(d)
  });
}

export function punchCard(a: A): Html {
  const hours = a.hours;
  const n = Math.min(10, Math.floor(hours));
  return h`<section class="pcard"><div><b>${hours}</b><span>${hours >= 10 ? 'hours of helping children read. Your card is full' : hours ? `${hours === 1 ? 'hour' : 'hours'} done, ${Number((10 - hours).toFixed(2))} to fill your card` : 'hours so far. Every hour you help punches one hole'}</span></div><span class="pgrid" role="img" aria-label="${n} of 10 holes punched">${
    Array.from({ length: 10 }, (_, i) => h`<i class="o ${i < n ? 'y' : ''}">${i === 9 && n < 10 ? ic(a, 'medal') : ''}</i>`)}</span></section>`;
}

function standing(d: Drive): [string, string] {
  if (holds(d)) return ['You’re going', 'ok'];
  if (waits(d)) return ['On the waitlist', 'ok'];
  if (d.placesLeft === null) return ['Places open', ''];
  if (d.placesLeft === 0) return ['Full, waitlist open', 'few'];
  return [`${plural(d.placesLeft, 'place')} left`, d.placesLeft < 3 ? 'few' : ''];
}
const card = (d: Drive) => {
  const [text, cls] = standing(d);
  return h`<button type="button" class="dc" data-a="open:drive:${d.driveId}"><span class="dart">${pic(d)}</span><span class="dinf"><span class="ddate"><b>${dayNo(d.startsAt)}</b>${shortDay(d.startsAt)}</span><span><strong>${d.title}</strong><small>${time(d.startsAt)}${d.area ? `, ${d.area}` : ''}</small><em class="${cls}">${text}</em></span></span></button>`;
};
const driveRow = (a: A, d: Drive) => {
  const [text, cls] = standing(d);
  return h`<li><button type="button" class="row dr" data-a="open:drive:${d.driveId}"><span class="dth">${pic(d)}</span><span class="li-t"><b>${d.title}</b><small>${shortDate(d.startsAt)}, ${time(d.startsAt)}</small>${d.area ? h`<small>${d.area}</small>` : ''}<em class="${cls}">${text}</em></span><i class="nx">${ic(a, 'next')}</i></button></li>`;
};
const rail = (drives: Drive[]) => h`<div class="rail" tabindex="0" role="group" aria-label="Drives you can join">${drives.map(card)}</div>`;
const rules = (a: A) => h`<ul class="rules">${RULES.map(([i, t, d]) => h`<li><i>${ic(a, i)}</i><span><b>${t}</b>${d}</span></li>`)}</ul>`;
const empty = (a: A, icon: string, title: string, text: string, action?: Html) => h`<div class="empty"><i>${ic(a, icon)}</i><b>${title}</b><p>${text}</p>${action ?? ''}</div>`;

/** Said only when the screen shows saved drives. */
const offline = (a: A, text: string) => (a.savedAt ? h`<p class="offl" role="status">${ic(a, 'off')}<span>${text}${a.waiting.length ? ' Your answer is saved and goes out when you have signal.' : ''}</span></p>` : '');

function consentRow(a: A): Html | string {
  const v = a.me;
  if (!v.under18 || v.status === 'declined') return '';
  if (v.consent === 'refused') return h`<div class="kid">${list(a, [{ i: 'mail', t: 'Your parent or guardian said no', s: 'You can’t join drives. Talk to them, or to the Volunteer Management team.' }])}</div>`;
  if (v.consent === 'agreed' || v.consent === 'not_needed') return '';
  const left = v.consentDueOn ? daysUntil(v.consentDueOn) : null;
  const rule = left === null ? `Once you’re approved, you have ${a.consentDays} days to get their consent.` : left < 0 ? 'Drives are locked until they agree.'
    : left === 0 ? 'Today is the last day to join drives without their consent.' : `${plural(left, 'day')} left. Drives lock after that until they agree.`;
  return h`<div class="kid">${list(a, [{ i: 'mail', t: v.parentEmail ? 'Waiting for your parent or guardian' : 'Add a parent’s or guardian’s email', s: rule, a: 'open:parent' }])}</div>`;
}

/* ---------- screens ---------- */
export const views: Record<ViewName, (a: A, id: string) => Html> = {
  welcome: (a) => {
    const last = lastAccount();
    const cards: [ArtName, string, string][] = [['story', 'Story afternoon', 'Tell a picture story'], ['maths', 'Maths games', 'Play with numbers'], ['reading', 'Reading circle', 'Read a page together']];
    return h`<div class="wel"><div class="slides" tabindex="0" role="group" aria-label="Introduction">
      <section><div class="pic">${art('hands')}</div></section>
      <section><div class="pic fan" aria-hidden="true">${cards.map(([k, t, s], i) => h`<div class="fc f${i}">${art(k)}<b>${t}</b><small>${s}</small></div>`)}</div></section>
      <section><div class="pic tick" aria-hidden="true"><div inert>${ticket({ art: art('reading'), title: 'Reading circle', big: '9:30', line1: 'until 11:30 am', line2: 'today', holes: [true, true, true, false], stub: { title: 'Find your drive lead', text: 'They check you in when you arrive.' } })}</div></div></section></div>
      <img class="wlogo" src="/brand/wordmark.png" alt="Project Kitab" width="200" height="56"><div class="wtxt"><div class="wt on"><h1>A book in every hand</h1><p>Join a drive near you and help children read.</p></div><div class="wt"><h2>Pick a day that suits you</h2><p>See the area, the time and how many places are left.</p></div><div class="wt"><h2>Your ticket guides you</h2><p>It always shows the next thing to do, even with no signal.</p></div></div>
      <div class="dots" aria-hidden="true"><i class="on"></i><i></i><i></i></div>
      <div class="wfoot">${a.s.notice ? h`<p class="err" role="alert">${a.s.notice}</p>` : ''}<button type="button" class="btn google" data-a="signin">${raw(GOOGLE)}<span>${last ? `Continue as ${last.name.split(' ')[0]}` : 'Continue with Google'}</span></button>${
        last ? btn(a, 'Use another account', 'signin:other', 'text') : ''}<p>We only use your Google name and email to sign you in.</p></div></div>`;
  },

  setup: (a) => {
    const s = a.s;
    const [title, sub] = SETUP[s.step];
    const body = [
      () => h`<div class="fg">${field(a, 'name', 'Name', 'autocomplete="name" maxlength="80" enterkeyhint="next"')}</div><h2 class="lh" id="age-h">Are you 18 or over?</h2>
        <div class="seg" role="radiogroup" aria-labelledby="age-h" style="--n:2;--at:${s.age === 'no' ? 1 : 0}">${a.ios && s.age ? raw('<i class="thumb"></i>') : ''}${[['yes', 'Yes'], ['no', 'No']].map(([v, l]) => h`<button type="button" role="radio" aria-checked="${s.age === v ? 'true' : 'false'}" data-a="age:${v}">${!a.ios && s.age === v ? ic(a, 'check') : ''}${l}</button>`)}</div>
        ${s.err.age ? h`<p class="err" role="alert">${s.err.age}</p>` : s.age === 'no' ? h`<p class="lf">You can join. Once you’re approved, you’ll have ${a.consentDays} days to get a parent’s or guardian’s consent.</p>` : ''}
        ${s.age === 'yes' ? h`<div class="fg fg2">${field(a, 'phone', 'Mobile number', 'type="tel" inputmode="tel" autocomplete="tel" maxlength="20" enterkeyhint="next"', 'Only the team and your drive lead can see it.')}</div>` : ''}
        <p class="lf">If Project Kitab invited you as a member, use portal.projectkitab.org instead.</p>`,
      () => h`<div class="fg">${field(a, 'city', 'City', 'autocomplete="address-level2" maxlength="60" enterkeyhint="next"')}${field(a, 'area', 'Area', 'maxlength="80" autocomplete="off" enterkeyhint="next"')}</div>`,
      () => h`<div class="chips" role="radiogroup" aria-label="How did you hear about us?">${Object.entries(HEARD).map(([k, l]) => chip(a, s.heard === k, `heard:${k}`, l, 'radio'))}</div>${s.err.heard ? h`<p class="err" role="alert">${s.err.heard}</p>` : ''}`,
      () => h`${rules(a)}${s.err.send ? h`<p class="err" role="alert">${s.err.send}</p>` : ''}`,
      () => list(a, [{ i: 'check', t: 'When you’re approved' }, { i: 'cal', t: 'The day before each drive' }, { i: 'clock', t: 'If a drive changes or is cancelled' }, { i: 'ticket', t: 'When a place opens for you' }], '', 'You can turn them off at any time.')
    ][s.step]();
    return h`<header class="bar">${s.step && s.step < 4 ? h`<button type="button" class="rnd glass" data-a="stepback" aria-label="Back">${ic(a, 'back')}</button>` : raw('<i class="rnd0"></i>')}${progress(a, s.step + 1, a.setupSteps)}<i class="rnd0"></i></header>
      <div class="scroll"><h1 class="big">${title}</h1><p class="sub">${sub}</p>${body}${s.step === 0 ? btn(a, 'Use another Google account', 'signout', 'text') : ''}</div>
      <footer class="foot">${s.step === 3 ? h`<button type="button" class="btn go hold" data-hold ${s.sending ? raw('disabled') : ''}><i></i><span>${s.sending ? 'Sending your request' : 'Hold to promise'}</span></button>` : s.step === 4 ? h`${btn(a, 'Turn on notifications', 'notifyon')}${btn(a, 'Not now', 'notifyskip', 'text')}` : btn(a, 'Continue', 'step')}</footer>`;
  },

  today: (a) => {
    const v = a.me;
    const first = v.name.trim().split(/\s+/)[0];
    const drives = a.drives;
    const d = v.status === 'approved' || v.status === 'paused' ? ticketDrive(drives) : null;
    const offers = onOffer(drives);
    const also = drives.filter((x) => x !== d && booked(x));
    const queue = drives.filter((x) => waits(x) && x.status === 'open' && !ended(x));
    const off = drives.filter((x) => x.status === 'cancelled' && x.mine?.status === 'going' && !ended(x));
    const toKnow = list(a, [{ i: 'shield', t: 'Volunteer Guidelines', s: 'What you promised', a: 'open:rules' }, { i: 'book', t: 'How a lesson runs', s: 'Four short steps', a: 'open:lesson' }], v.status === 'waiting' ? 'While you wait' : 'Good to know');
    const missing = a.loadError ? h`<div class="quote" role="alert">${a.loadError}</div>${btn(a, 'Try again', 'reload', 'soft')}` : '';

    let title = `Hello, ${first}`;
    let sub: Part = '';
    let body: Part;
    if (v.status === 'waiting') {
      title = 'Request sent';
      sub = 'The Volunteer Management team reads every request. We aim to answer within 3 days.';
      body = [h`<ol class="tl"><li class="y"><i>${ic(a, 'check')}</i><b>You asked to join</b><span>${shortDate(v.askedAt)}, ${time(v.askedAt)}</span></li><li class="n"><i></i><b>The team reads your request</b><span>${a.pushOn ? 'We’ll send a notification' : 'Open this page again to see the answer'}</span></li><li><i></i><b>Pick your first drive</b><span>${offers.length ? `${plural(offers.length, 'drive is', 'drives are')} open now` : 'You’ll see open drives here'}</span></li></ol>`,
        toKnow, list(a, [{ i: 'cal', t: 'Look at drives', s: 'You can join once you’re approved', a: 'tab:drives' }])];
    } else if (v.status === 'declined') {
      title = 'We can’t take your request forward';
      sub = 'Thank you for offering your time.';
      body = '';
    } else {
      if (d) {
        const n = daysTo(d.startsAt);
        const ph = phaseOf(d);
        title = ph === 'after' ? 'Well done' : ph === 'in' ? 'You’re here' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 0 ? 'Your drive' : ph === 'joined' ? 'Your next drive' : weekday(d.startsAt);
      } else if (v.status === 'approved') sub = offers.length ? 'Pick a drive that suits you.' : '';
      if (v.status === 'paused') sub = 'Your account is paused, so you can’t join drives for now. Speak to your drive lead or the Volunteer Management team.';
      body = [d ? driveTicket(a, d) : '',
        list(a, also.map((x) => ({ i: 'ticket', t: x.title, s: `${shortDate(x.startsAt)}, ${span(x)}`, a: `open:drive:${x.driveId}` })), 'Also booked'),
        list(a, drives.filter((x) => x !== d && owesFeedback(x)).map((x) => ({ i: 'heart', t: `How did ${x.title} go?`, s: 'Give feedback', a: `open:feedback:${x.driveId}` }))),
        list(a, queue.map((x) => ({ i: 'clock', t: x.title, s: `${shortDate(x.startsAt)}, ${span(x)}`, a: `open:drive:${x.driveId}` })), 'On the waitlist', 'If a place opens, the person who has waited longest gets it. Look here again to see.'),
        v.status !== 'approved' ? '' : offers.length && !d ? [h`<h2 class="lh">Coming up</h2>`, rail(offers.slice(0, 8)), toKnow]
          : !d && !a.loadError ? [empty(a, 'cal', 'No drives are open right now', 'New drives appear here as soon as a drive lead opens one.'), toKnow] : ''];
    }
    const fresh = a.news.filter((n) => !n.read);
    const unread = fresh.length ? list(a, [{ i: 'bell', t: fresh[0].title, s: fresh[0].body, a: 'open:news' }]) : '';
    return h`${bar(a, title)}<div class="scroll"><h1 class="big">${title}</h1>${sub ? h`<p class="sub">${sub}</p>` : ''}${unread}${offline(a, 'No signal. Your ticket and briefing are saved on this phone.')}${missing}${
      off.map((x) => h`<div class="kid">${list(a, [{ i: 'cal', t: `Cancelled: ${x.title}`, s: `${shortDate(x.startsAt)}.${x.cancelReason ? ` ${x.cancelReason}` : ''}` }])}</div>`)}${consentRow(a)}${body}</div>`;
  },

  drives: (a) => {
    const open = a.drives.filter((d) => d.status === 'open' && !ended(d));
    const areas = [...new Set(open.map((d) => d.area).filter((x): x is string => !!x))].sort();
    const pick = areas.includes(a.s.filter) ? a.s.filter : '';
    const shown = open.filter((d) => !pick || d.area === pick);
    const months = [...new Set(shown.map((d) => monthKey(d.startsAt)))];
    return h`${bar(a, 'Drives')}<div class="scroll"><h1 class="big">Drives</h1>${a.savedAt ? offline(a, `No signal. These drives were saved on ${shortDate(new Date(a.savedAt).toISOString())} at ${time(new Date(a.savedAt).toISOString())}.`) : ''}${
      a.loadError ? h`<div class="quote" role="alert">${a.loadError}</div>${btn(a, 'Try again', 'reload', 'soft')}` : ''}${
      areas.length > 1 ? h`<div class="chips" role="radiogroup" aria-label="Area">${chip(a, !pick, 'filter:', 'All areas', 'radio')}${areas.map((x) => chip(a, pick === x, `filter:${x}`, x, 'radio'))}</div>` : ''}${
      months.map((m) => h`<h2 class="lh">${m}</h2><ul class="list dl">${shown.filter((d) => monthKey(d.startsAt) === m).map((d) => driveRow(a, d))}</ul>`)}${
      open.length || a.loadError ? '' : empty(a, 'cal', 'No drives are open right now', 'New drives appear here as soon as a drive lead opens one.')}</div>`;
  },

  learn: (a) => {
    const s = a.s;
    const live = a.learn.filter((i) => i.live);
    const all = live.filter((i) => i.kind === 'module');
    const guides = live.filter((i) => i.kind === 'instruction');
    const mine = ticketDrive(a.drives)?.module;
    const next = mine && a.learn.find((i) => i.versionId === mine.versionId);
    const topics = [...new Set(all.map((i) => i.topic))].sort();
    const ages = [...new Set(all.map((i) => i.ageGroup).filter((x): x is string => !!x))].sort((x, y) => parseInt(x) - parseInt(y));
    const topic = topics.includes(s.topic) ? s.topic : '';
    const age = ages.includes(s.ages) ? s.ages : '';
    // A module for all ages suits every age group.
    const shown = all.filter((i) => (!topic || i.topic === topic) && (!age || !i.ageGroup || i.ageGroup === age));
    const row = (i: LearnItem) => ({ i: i.read ? 'check' : 'book', t: words(a, i).title, a: `open:module:${i.versionId}`,
      s: [i.kind === 'module' ? [i.topic, ageWords(i.ageGroup), `${minutesOf(i)} min`].join(', ') : '', i.read ? 'Read' : ''].filter(Boolean).join('. ') || undefined });
    const waiting = a.me.status === 'waiting';
    return h`${bar(a, 'Learn')}<div class="scroll"><h1 class="big">Learn</h1><p class="sub">${waiting ? 'Start with these. Teaching modules open once you’re approved.' : 'What to read before a drive, and how to teach on the day.'}</p>${offline(a, 'No signal. Everything here is saved on this phone.')}${
      a.learn.some((i) => i.hindi) ? language(a) : ''}${next ? list(a, [row(next)], 'For your next drive') : ''}${
      list(a, [...guides.map(row), { i: 'shield', t: 'Volunteer Guidelines', s: 'What you promised', a: 'open:rules' }, { i: 'clock', t: 'How a lesson runs', s: 'Four short steps', a: 'open:lesson' }], 'Before any drive')}${
      waiting ? '' : h`<h2 class="lh">Teaching modules</h2>${topics.length > 1 ? h`<div class="chips" role="radiogroup" aria-label="Topic">${chip(a, !topic, 'topic:', 'All topics', 'radio')}${topics.map((x) => chip(a, topic === x, `topic:${x}`, x, 'radio'))}</div>` : ''}${
        ages.length > 1 ? h`<div class="chips" role="radiogroup" aria-label="Age group">${chip(a, !age, 'ages:', 'All ages', 'radio')}${ages.map((x) => chip(a, age === x, `ages:${x}`, ageWords(x), 'radio'))}</div>` : ''}${
        shown.length ? list(a, shown.map(row)) : all.length ? h`<p class="sub">Nothing matches both choices.</p>` : empty(a, 'book', 'No modules yet', 'The curriculum team is preparing them. They appear here as soon as they’re approved.')}`}</div>`;
  },

  module: (a, id) => {
    const v = a.learn.find((i) => i.versionId === id);
    if (!v) return h`${bar(a, 'Learn', true)}<div class="scroll">${empty(a, 'book', 'This can’t be opened now', a.savedAt ? 'Open it once with signal and it stays on this phone.' : 'It has been replaced by a newer one. Look under Learn.')}</div>`;
    const w = words(a, v);
    const url = safeDriveUrl(v.driveUrl);
    const mins = minutesOf(v);
    const lang = raw(a.s.hindi && v.hindi ? 'lang="hi"' : '');
    return h`${bar(a, w.title, true)}<div class="scroll"><h1 class="big" ${lang}>${w.title}</h1><p class="sub">${[v.topic, v.kind === 'module' ? ageWords(v.ageGroup) : '', mins ? `${mins} minutes` : ''].filter(Boolean).join(', ')}</p>${v.hindi ? language(a) : ''}${
      h`<h2 class="lh">${v.kind === 'module' ? 'Goal' : 'What this is for'}</h2><p class="quote" ${lang}>${w.goal}</p>`}${w.bring ? h`<h2 class="lh">What to bring</h2><p class="quote" ${lang}>${w.bring}</p>` : ''}<h2 class="lh">${v.kind === 'module' ? 'The lesson' : 'Step by step'}</h2><ol class="less mods">${
      w.steps.map((s, i) => h`<li><div><i>${i + 1}</i><span ${lang}>${s.name ? h`<b lang="en">${s.name}</b>` : ''}${s.text}</span>${s.minutes ? h`<em>${s.minutes} min</em>` : ''}</div></li>`)}</ol>${
      url ? h`${linkBtn('Open the full module', url, 'soft')}<p class="lf">Opens in Google Drive and needs signal.</p>` : ''}</div>
      <footer class="foot">${v.read ? btn(a, 'Done', 'back') : btn(a, 'I’ve read it', `learned:${id}`)}</footer>`;
  },

  ask: (a) => a.kipo.page(),
  me: (a) => {
    const v = a.me;
    const past = history(a.drives);
    const state = { waiting: 'Waiting', approved: v.volunteerId, paused: 'Paused', declined: 'Closed' }[v.status];
    return h`${bar(a, 'Me')}<div class="scroll"><h1 class="big">Me</h1><section class="vcard"><span class="av" aria-hidden="true">${[...v.name.trim()][0] ?? 'K'}</span><span><b>${v.name}</b><small>${v.area}, ${v.city}</small></span><em>${state}</em></section>${v.status === 'declined' ? '' : punchCard(a)}
      ${v.status === 'declined' ? '' : list(a, [{ i: 'clock', t: 'Past drives', v: past.length || 'None', a: 'open:past' }], 'Your hours')}
      ${list(a, [{ i: 'chat', t: 'Updates', v: a.news.filter((n) => !n.read).length ? `${a.news.filter((n) => !n.read).length} new` : undefined, a: 'open:news' }, { i: 'bell', t: 'Notifications', v: a.pushOn ? 'On' : 'Off', a: 'open:prefs' }, { i: 'me', t: 'My details', a: 'open:details' }, { i: 'shield', t: 'Volunteer Guidelines', a: 'open:rules' }, { i: 'book', t: 'How a lesson runs', a: 'open:lesson' }], 'Account')}
      ${list(a, [{ i: 'out', t: 'Sign out', a: 'alert:out', red: true }])}</div>`;
  },

  drive: (a, id) => {
    const d = a.drive(id);
    if (!d) return h`${bar(a, 'Drive', true)}<div class="scroll">${empty(a, 'cal', 'This drive is no longer listed', 'It may have finished, or been closed to volunteers.')}</div>`;
    const v = a.me;
    const p = d.place;
    if (booked(d)) return h`${bar(a, d.title, true)}<div class="scroll"><h1 class="big">${d.title}</h1>${offline(a, 'No signal. Your ticket and briefing are saved on this phone.')}${driveTicket(a, d)}${p?.details ? h`<h2 class="lh">About this drive</h2><p class="quote">${p.details}</p>` : ''}</div>`;
    const late = d.status !== 'open' || ended(d);
    const act = (text: string, action: string, kind = 'go') => btn(a, text, action, kind);
    const stop = (text: string) => btn(a, text, '', 'go', { off: true });
    const foot = late ? stop(d.status === 'cancelled' ? 'This drive was cancelled' : 'This drive has finished')
      : waits(d) ? (canLeave(d) ? act('Leave the waitlist', `unwait:${id}`, 'soft') : stop('You’re on the waitlist'))
        : v.status === 'waiting' ? stop('Waiting for approval') : v.status !== 'approved' ? stop('You can’t join drives for now')
          : a.savedAt ? stop('Connect to take a place') : d.clash ? stop('You have another drive then')
            : !d.canJoin ? stop(v.under18 ? 'A parent needs to agree first' : 'You can’t join this drive') : d.placesLeft === 0 ? act('Join the waitlist', `join:${id}`) : act('Take a place', `join:${id}`);
    const places = standing(d)[0];
    return h`${bar(a, d.title, true)}<div class="scroll hero" tabindex="0" role="group" aria-label="About this drive"><div class="hart">${pic(d)}</div><h1 class="big">${d.title}</h1>${d.status === 'cancelled' && d.cancelReason ? h`<p class="sub">${d.cancelReason}</p>` : ''}
      ${list(a, [{ i: 'cal', t: longDate(d.startsAt), s: span(d) },
        p ? { i: 'pin', t: p.location, s: d.area ?? undefined, href: mapLink(d) } : { i: 'pin', t: d.area ?? 'Area to be named', s: v.status === 'waiting' ? 'You’ll see the address once you’re approved and have a place' : 'You’ll see the address once you have a place' },
        !late && { i: 'people', t: places, s: d.placesLeft === 0 && !d.mine ? 'If a place opens, the person who has waited longest gets it' : undefined },
        p && { i: 'me', t: p.leadName, s: 'Drive lead' }])}
      ${p?.details ? h`<h2 class="lh">About this drive</h2><p class="quote">${p.details}</p>` : ''}
      <h2 class="lh">How a lesson runs</h2><ol class="steps">${LESSON.map(([t, m, s]) => h`<li><b>${t}</b><span>${s}</span><em>${m}</em></li>`)}</ol></div>
      <footer class="foot">${foot}</footer>`;
  },

  brief: (a, id) => {
    const d = a.drive(id);
    const cards = d ? briefCards(d) : [];
    if (!d || !cards.length) return h`${bar(a, 'Briefing', true)}<div class="scroll">${empty(a, 'doc', 'No briefing yet', 'Your drive lead hasn’t written it. Look here again before the drive.')}</div>`;
    const last = a.s.card >= cards.length - 1;
    return h`${bar(a, 'Briefing', true)}<div class="bwrap">${progress(a, a.s.card + 1, cards.length)}<div class="cards" tabindex="0" role="group" aria-label="Briefing cards">${cards.map((c, i) => h`<section class="bc c${i % 5}"><i>${ic(a, c.icon)}</i><h2>${c.title}</h2><p>${c.text}</p>${c.link ? linkBtn(c.link[0], c.link[1], 'soft') : ''}</section>`)}</div></div>
      <footer class="foot">${!last ? btn(a, 'Next', 'nextcard') : holds(d) && !d.mine!.briefedAt && !ended(d) ? btn(a, 'I’ve read it', `briefed:${id}`) : btn(a, 'Done', 'back')}</footer>`;
  },

  lesson: (a) => h`${bar(a, 'How a lesson runs', true)}<div class="scroll"><h1 class="big">How a lesson runs</h1><p class="sub">Every lesson has the same four steps and takes 30 minutes.</p><ol class="less">${LESSON.map(([t, m, s], i) => h`<li><button type="button" disabled><i>${i + 1}</i><span><b>${t}</b>${s}</span><em>${m}</em></button></li>`)}</ol></div>`,

  rules: (a) => h`${bar(a, 'Volunteer Guidelines', true)}<div class="scroll"><h1 class="big">Our promise to every child</h1><p class="sub">You agreed to these when you asked to join.</p>${rules(a)}</div>`,

  feedback: (a, id) => {
    const d = a.drive(id);
    const s = a.s;
    if (!d || d.mine?.feedbackSent) return h`${bar(a, 'Feedback', true)}<div class="scroll">${empty(a, 'heart', 'Thank you', 'Your feedback has been sent.')}</div>`;
    return h`${bar(a, 'Feedback', true)}<div class="scroll"><h1 class="big">How did it go?</h1><p class="sub">${d.title}, ${shortDate(d.startsAt)}</p><div class="rate" role="radiogroup" aria-label="Rating out of 5">${[1, 2, 3, 4, 5].map((n) => h`<button type="button" role="radio" aria-checked="${s.rate === n ? 'true' : 'false'}" class="${n <= s.rate ? 'y' : ''}" data-a="rate:${n}" aria-label="${n} out of 5">${n}</button>`)}</div><p class="ends"><span>Hard going</span><span>Went well</span></p>
      ${s.rate ? h`<h2 class="lh">What stood out?</h2><div class="chips" role="group" aria-label="What stood out">${Object.entries(TAGS).map(([k, t]) => chip(a, s.tags.has(k), `tag:${k}`, t.text, 'toggle'))}</div><h2 class="lh" id="note-h">What could be better?</h2><textarea data-f="note" rows="4" maxlength="800" aria-labelledby="note-h" placeholder="Only the team sees this">${s.note}</textarea>${
      d.module ? h`<h2 class="lh">Did the module work?</h2><p class="sub">${d.module.title}. You can skip this.</p><div class="chips" role="group" aria-label="Did the module work">${[['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No']].map(([k, t]) => chip(a, s.worked === k, `worked:${k}`, t, 'toggle'))}</div><h2 class="lh" id="hard-h">What was hard?</h2><textarea data-f="hard" rows="3" maxlength="500" aria-labelledby="hard-h" placeholder="Please don’t name a child">${s.hard}</textarea>` : ''}` : ''}</div>
      <footer class="foot">${a.savedAt ? btn(a, 'Connect to send', '', 'go', { off: true }) : btn(a, s.rate ? 'Send feedback' : 'Choose 1 to 5', `feedback:${id}`, 'go', { off: !s.rate })}</footer>`;
  },

  parent: (a) => h`${bar(a, 'Parent or guardian', true)}<div class="scroll"><h1 class="big">Ask a parent or guardian</h1><p class="sub">We’ll email them a link to say yes or no, usually within two hours. Ask them to look in spam too. You can join drives for ${a.consentDays} days after you’re approved while you wait.</p><div class="fg">${field(a, 'parentEmail', 'Their email', 'type="email" inputmode="email" autocapitalize="none" autocorrect="off" autocomplete="off" maxlength="254" enterkeyhint="done"', 'We only use it to ask for their consent.')}</div></div>
    <footer class="foot">${btn(a, a.me.parentEmail ? 'Change the email' : 'Save the email', 'parent')}</footer>`,

  past: (a) => {
    const drives = history(a.drives);
    return h`${bar(a, 'Past drives', true)}<div class="scroll"><h1 class="big">Past drives</h1>${drives.length ? h`<ul class="stubs">${drives.map((d) => h`<li><span class="dth">${pic(d)}</span><span><b>${d.title}</b><small>${shortDate(d.startsAt)}${d.area ? `, ${d.area}` : ''}</small></span><em>${d.mine!.outcome === 'counted' ? plural(d.mine!.hours ?? 0, 'hour') : d.mine!.outcome === 'late_not_counted' ? 'Late, not counted' : d.mine!.outcome === 'no_show' ? 'Marked absent' : 'Not counted yet'}</em>${
      d.mine!.hoursReport ? h`<p class="rep">${{ open: 'You reported a mistake. The team is checking it.', changed: 'The team corrected these hours.', kept: 'The team checked, and the hours stay the same.' }[d.mine!.hoursReport]}</p>`
        : canReport(d) ? h`<button type="button" class="rep" data-a="open:report:${d.driveId}">Report a mistake<span class="vh"> in ${d.title}</span></button>` : ''}</li>`)}</ul>`
      : empty(a, 'ticket', 'No drives yet', 'Your ticket stubs are kept here after each drive.', a.me.status === 'approved' ? btn(a, 'Find a drive', 'tab:drives') : undefined)}</div>`;
  },

  details: (a) => h`${bar(a, 'My details', true)}<div class="scroll"><h1 class="big">My details</h1>${list(a, [{ i: 'me', t: 'Name', s: a.me.name }, { i: 'pin', t: 'Area', s: `${a.me.area}, ${a.me.city}` }, { i: 'mail', t: 'Google account', s: a.email },
    !a.me.under18 || a.me.consent === 'agreed' ? { i: 'tel', t: a.me.phone ? 'Mobile number' : 'Add your mobile number', s: a.me.phone ?? 'So your drive lead can reach you on the day', a: 'open:phone' } : null, { i: 'ticket', t: 'Volunteer ID', s: a.me.volunteerId },
    a.me.under18 && a.me.parentEmail ? { i: 'mail', t: 'Parent or guardian', s: a.me.parentEmail } : null], '', 'Something wrong? Tell your drive lead or the Volunteer Management team, and they’ll correct it.')}</div>`,

  news: (a) => h`${bar(a, 'Updates', true)}<div class="scroll"><h1 class="big">Updates</h1>${a.news.length ? h`<ul class="news">${a.news.map((n) => {
    const inner = h`<b>${n.title}</b><p>${n.body}</p><small>${shortDate(n.at)}, ${time(n.at)}${n.read ? '' : h`<span class="dotn">New</span>`}</small>`;
    return h`<li>${n.driveId && a.drive(n.driveId) ? h`<button type="button" data-a="open:drive:${n.driveId}">${inner}</button>` : h`<div>${inner}</div>`}</li>`;
  })}</ul>` : empty(a, 'bell', 'Nothing yet', a.savedAt ? 'Connect to see your updates.' : 'News about your account and your drives appears here.')}</div>`,

  prefs: (a) => h`${bar(a, 'Notifications', true)}<div class="scroll"><h1 class="big">Notifications</h1>${
    a.push === 'ready' ? list(a, [{ i: 'phone', t: 'On this phone', s: a.pushBlocked ? 'Blocked in your phone’s settings' : undefined, a: 'push', sw: a.pushOn },
      { i: 'cal', t: 'Drive reminders', s: 'The day before, and when your briefing is ready', a: 'reminders', sw: a.me.notifyDrives }], '', a.pushBlocked ? 'Allow notifications for Kitab Volunteer in your phone’s settings, then turn this on.' : 'You’ll still hear if a drive changes or is cancelled, as long as notifications are on for this phone.')
      : a.push === 'ios-install' ? h`<p class="sub">Notifications work once Kitab Volunteer is on your Home Screen.</p><ol class="steps inst"><li><b>Tap Share</b><span>The square with an arrow, in Safari’s toolbar</span></li><li><b>Choose Add to Home Screen</b><span>Scroll down if you can’t see it</span></li><li><b>Open it from the new icon</b><span>Sign in, then turn notifications on here</span></li></ol>`
        : h`<p class="sub">This browser can’t show notifications. Everything we send is also under Updates.</p>`}</div>`,

  report: (a, id) => {
    const d = a.drive(id);
    if (!d || !canReport(d)) return h`${bar(a, 'Report a mistake', true)}<div class="scroll">${empty(a, 'clock', 'Sent', 'The team will check these hours and tell you.')}</div>`;
    const e = a.s.err.note;
    return h`${bar(a, 'Report a mistake', true)}<div class="scroll"><h1 class="big">What’s wrong with these hours?</h1><p class="sub">${d.title}, ${shortDate(d.startsAt)}. ${d.mine!.outcome === 'counted' ? `We counted ${plural(d.mine!.hours ?? 0, 'hour')}.` : d.mine!.outcome === 'no_show' ? 'You were marked absent.' : 'You were marked late, so no hours were counted.'}</p>
      <textarea data-f="note" rows="5" maxlength="500" aria-label="What’s wrong" placeholder="When you arrived and left, and who saw you" ${e ? raw('aria-invalid="true" aria-describedby="e-note"') : ''}>${a.s.note}</textarea>${e ? h`<p class="err" role="alert" id="e-note">${e}</p>` : h`<p class="lf">You can report each drive once.</p>`}</div>
      <footer class="foot">${a.savedAt ? btn(a, 'Connect to send', '', 'go', { off: true }) : btn(a, 'Send report', `report:${id}`)}</footer>`;
  },

  phone: (a) => h`${bar(a, 'Mobile number', true)}<div class="scroll"><h1 class="big">Your mobile number</h1><p class="sub">Only the team and your drive lead can see it.</p><div class="fg">${field(a, 'phone', 'Mobile number', 'type="tel" inputmode="tel" autocomplete="tel" maxlength="20" enterkeyhint="done"')}</div></div>
    <footer class="foot">${btn(a, 'Save', 'phone')}</footer>`,

  approved: (a) => h`<div class="cov"><div class="covart">${art('hands')}</div><div class="pass"><small>Project Kitab volunteer</small><b>${a.me.name}</b><span>${a.me.volunteerId}</span><i>${ic(a, 'check')}</i></div><h1 class="big" tabindex="-1">You’re in, ${a.me.name.trim().split(/\s+/)[0]}</h1><p class="sub">The Volunteer Management team welcomed you.</p>${btn(a, 'Pick my first drive', 'close:drives')}</div>`,

  booked: (a, id) => {
    const d = a.drive(id);
    return h`<div class="cov bk"><h1 class="big" tabindex="-1">You have a place</h1><p class="sub">${d ? `Your ticket is on Today. ${phaseOf(d) === 'joined' ? `From ${shortDate(confirmFrom(d))}, open it to say you’re still coming.` : 'It shows what to do next.'}` : ''}</p>${d ? h`<div class="slot"></div><div class="printer">${driveTicket(a, d, { lite: true })}</div>` : ''}${btn(a, 'See your ticket', 'close:today')}${btn(a, 'Add to calendar', `calendar:${id}`, 'text')}</div>`;
  },

  thanks: (a) => h`<div class="cov"><h1 class="big" tabindex="-1">Thank you for coming</h1><p class="sub">Your feedback helps the next drive.</p>${punchCard(a)}${btn(a, 'Find another drive', 'close:drives')}${btn(a, 'Back to Today', 'close:today', 'text')}</div>`
};

export function briefCards(d: Drive): { icon: string; title: string; text: string; link?: [string, string] }[] {
  const p = d.place;
  const b = p?.brief;
  if (!p || !b) return [];
  const wear = [b.dressCode, b.bring ? `Bring: ${b.bring}` : ''].filter(Boolean).join('\n');
  const tel = phoneIn(b.contact);
  return [
    { icon: 'pin', title: 'Where to go', text: `${b.reportingPoint}\n${p.location}\nAsk for ${p.leadName}, your drive lead.`, link: ['Get directions', mapLink(d)] },
    { icon: 'clock', title: 'When to arrive', text: `Be there by ${time(d.startsAt)}. We finish at ${time(d.endsAt)}.` },
    ...(wear ? [{ icon: 'heart', title: 'What to wear and bring', text: wear }] : []),
    ...(b.notes ? [{ icon: 'people', title: 'Good to know', text: b.notes }] : []),
    { icon: 'tel', title: 'Who to call', text: b.contact, ...(tel ? { link: ['Call now', `tel:${tel}`] as [string, string] } : {}) },
    ...(b.groupUrl && /^https:\/\//i.test(b.groupUrl) ? [{ icon: 'chat', title: 'Group chat', text: 'Your drive lead shares changes here.', link: ['Open the group', b.groupUrl] as [string, string] }] : [])
  ];
}
