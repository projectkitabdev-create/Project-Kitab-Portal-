/* Everything that moves or answers a tap. Every page works as plain HTML without it; this adds the 3D, the sound, and
   moving between pages without stopping either. */
import { Snd } from './sound.js';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, fx = k => Snd.fx(k), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), ramp = (x, a, b) => clamp((x - a) / (b - a));
const mem = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { } } };

/* ---------- the world ---------- */
const cv = $('#gl'), head = $('.head'), LEAD = .09, STEP = (1 - LEAD) / 5; let told = -1, W = null, town = -1, townT = 0, scene = '';
let page, isHome, form; // the page on show, whether it is the homepage, and the shape its books take
let rec, s5, deeds, tally, open, land, last, s1, s2, s3, cols, wall, nm, save, TXT; // parts of the homepage, while it is on show
/* A pinned scene is as tall as the screen with the browser's bars away. Scrolling is measured against that, not
   innerHeight, which jumps every time a phone's bars slide in or out. */
let full = innerHeight; const measure = () => { full = cv.clientHeight || innerHeight; };
const part = el => { const r = el.getBoundingClientRect(); return [r.top < full && r.bottom > 0, clamp(-r.top / Math.max(1, r.height - full)), r]; };
// Styles are written only when they change: most frames, most of the words are standing still.
const was = new WeakMap(), show = (el, v, y = 0) => { const k = v.toFixed(3) + ' ' + y.toFixed(1); if (was.get(el) === k) return; was.set(el, k); el.style.opacity = v; el.style.transform = y ? `translateY(${y}px)` : ''; el.style.visibility = v < .02 ? 'hidden' : ''; };
const ease2 = x => x * x * (3 - 2 * x);
const press = (all, one) => all.forEach(o => o.setAttribute('aria-pressed', o === one));
/* Buttons that finish the sentence on the sign-up link: "Sign up to teach". */
const choose = (all, link, then) => all.forEach(b => b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; press(all, on && b); link.textContent = 'Sign up ' + (on ? b.dataset.say : 'to volunteer'); then(on ? b.textContent : ''); });
function homepage() {
  rec = $('#record'); s5 = $('#s5'); deeds = $$('.deed'); tally = $$('#tally button'); open = $('.open'); land = $('.land'); last = $('.last'); s1 = $('#s1'); s2 = $('#s2'); s3 = $('#s3'); cols = $$('.col'); wall = $('#wall'); nm = $('#nm'); save = $('#save'); TXT = $('#city').textContent; told = town = -1;
  tally.forEach((b, i) => b.onclick = () => { fx('tap'); const h = rec.offsetHeight - full; scrollTo({ top: rec.offsetTop + h * (LEAD + STEP * (i + (i === 4 ? .5 : .26))), behavior: 'instant' }); });
  const towns = $$('#towns button'); towns.forEach((b, i) => b.onclick = () => { const on = town !== i; W && (W.st.from = town < 0 ? 'map' : 'city' + town); town = on ? i : -1; townT = calm ? 1 : 0; press(towns, on && b); $('#city').textContent = on ? b.dataset.say : TXT; fx('book'); });
  choose($$('#roles button'), $('#signup'), () => fx('tap')); book();
  // The two newest blogs, if the portal has any newer than the ones built into the page.
  const spot = $('#tales'); fetch('/blog/_latest').then(r => r.ok ? r.text() : '').then(t => { if (t.startsWith('<a ') && spot.isConnected) spot.innerHTML = t; }).catch(() => { });
}
function read(dt) {
  const [a, p] = part(open), [b, q, qr] = part(land), [c, r] = part(last), [e, v] = part(rec); let now = '';
  if (e) { now = W.form('tale') ? 'record' : (W.need('tale').then(poke), 'soon'); const x = clamp((v - LEAD) / STEP, 0, 4.999), i = Math.floor(x), f = x - i, on = v < LEAD * .8 ? -1 : f > .8 && i < 4 ? i + 1 : i; W.st.s = i === 4 ? 4 : i + ease2(ramp(f, .58, .98)); show(s5, 1 - ramp(v, LEAD * .35, LEAD * .8), -40 * ramp(v, LEAD * .35, LEAD * .8));
    deeds.forEach((d, k) => { const a = k ? ramp(x, k - .2, k - .02) : ramp(v, LEAD * .7, LEAD * 1.15), z = k < 4 ? ramp(x, k + .52, k + .7) : 0; show(d, a * (1 - z), 34 * (1 - a) - 34 * z); }); if (on !== told) { told = on; tally.forEach((b, k) => { b.setAttribute('aria-current', k === on); b.classList.toggle('done', k <= on); }); } }
  else if (a || b || c) W.form('map');
  if (e) { /* the record has the stage */ }
  else if (a) { now = 'open'; if (p > .15) W.need('tale'); Object.assign(W.st, { a: 'hero', b: 'all', t: ramp(p, .1, .68), p: 0, spin: 1, mine: 0 }); show(s1, 1 - ramp(p, .03, .16), -60 * ramp(p, .03, .16)); show(s2, ramp(p, .6, .74), 26 * (1 - ramp(p, .6, .74))); }
  else if (b) { now = 'land'; townT = Math.min(1, townT + dt / 1.5); const k = ramp(q, .04, .52); if (k < .98 && town >= 0) { town = -1; $$('#towns button').forEach(o => o.setAttribute('aria-pressed', false)); $('#city').textContent = TXT; W.st.from = 'map'; } const to = town < 0 ? 'map' : 'city' + town;
    Object.assign(W.st, k < 1 ? { a: 'all', b: 'map', t: k, p: k } : { a: W.st.from || 'map', b: to, t: townT, p: 1 }); W.st.mine = 0; show(s3, ramp(q, .36, .56)); land.classList.toggle('near', town >= 0); }
  else if (c) { now = 'last'; Object.assign(W.st, { a: 'all', b: 'end', t: ramp(r, -.02, .3) * .5 + .5, p: 0, spin: .6, mine: r > .25 ? 1 : 0 }); }
  const jump = now && now !== scene; if (now) scene = now; else scene = ''; return [!!now, jump, townT < 1 && !!b];
}
/* On an inner page the same world holds that page's shape. */
let leaving = 0, inside = false, brought = '';
function readInner() {
  const w = $('.world', page); if (!w || !W.ready(form)) return [false, false]; const [on, p] = part(w), k = form, t1 = $('.t1', w); if (!on) { scene = ''; inside = false; return [false, false]; }
  if (k === 'doors') {
    const q = p < .13; Object.assign(W.st, q ? { a: 'doors', b: 'doorsIn', t: ramp(p, .02, .13) } : { a: 'doorsIn', b: 'doors2', t: ramp(p, .13, .84) }, { p: 1, mine: p > .74 ? 1 : 0 });
    show(t1, 1 - ramp(p, .02, .07)); const box = $('.becomes', w), a = .13, n = $$('p', box).length, step = .1; show(box, ramp(p, .11, .15) * (1 - ramp(p, .71, .75)));
    $$('p', box).forEach((e, i) => { const s = a + i * step; show(e, ramp(p, s, s + .022) * (1 - ramp(p, s + step - .022, s + step)), 18 * (1 - ramp(p, s, s + .03))); }); w.firstElementChild.style.setProperty('--dim', ramp(p, .1, .15) * (1 - ramp(p, .71, .77))); show($('.t3', w), ramp(p, .82, .9));
  } else if (k === 'room') {
    const v = ramp(p, .34, .46); Object.assign(W.st, { a: k, b: 'room2', t: ramp(p, .06, .46), p: 1, mine: 0 }); show(t1, 1 - ramp(p, .06, .16)); show($('.roomui', w), v); w.firstElementChild.style.setProperty('--veil', 1 - ramp(p, .08, .3)); inside = v > .5; cv.classList.toggle('look', inside);
  } else if (k === 'ring') {
    Object.assign(W.st, { a: k, b: 'ring2', t: ramp(p, .08, .6), p: 1, mine: brought && p > .4 ? 1 : 0 }); show(t1, 1 - ramp(p, .08, .2)); show($('.t2', w), ramp(p, .4, .54), 24 * (1 - ramp(p, .4, .54)));
  } else if (k === 'book' || k === 'shelf') { Object.assign(W.st, { a: k, b: k + '2', t: p, p: 1, mine: 0 }); show(t1, 1);
  } else { Object.assign(W.st, { a: k, b: k + '2', t: ramp(p, .1, .66), p: 1, mine: 0 }); show(t1, 1 - ramp(p, .1, .24)); show($('.t2', w), ramp(p, .44, .58), 24 * (1 - ramp(p, .44, .58))); }
  const jump = scene !== 'in'; scene = 'in'; return [true, jump];
}
/* Drawing. A frame is made only while something is moving: all of them during a scroll or a change of shape, half of them
   while the scene idles, and none once the page has been left alone. poke() starts it again. */
let run = 0, poked = 0, beat = 16.7, drew = 0, busy = false, seen = 0, slow = 0, awful = 0, up = false, bed = 0, took = 0;
const weak = matchMedia('(pointer:coarse)').matches || innerWidth < 700 || (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4, REST = calm ? 400 : weak ? 5000 : 11000;
const poke = () => { poked = performance.now(); if (!run && W && up) run = requestAnimationFrame(loop); };
function loop(t) {
  run = 0; if (!W || leaving) return; const gap = t - drew, age = t - poked, go = () => { run = requestAnimationFrame(loop); };
  if (gap < (busy || age < 500 ? 10.5 : 30)) return go();
  const dt = Math.min(.1, Math.max(0, gap) / 1000), wake = calm ? 0 : 1 - ramp(age, REST - 2500, REST), [on, jump, still] = isHome ? read(dt) : readInner(), turned = inside && turnRoom(dt, wake); cv.style.visibility = on ? '' : 'hidden'; const all = busy; drew = t;
  // Out of sight for a few seconds: let go of the big pictures.
  if (!on) { busy = false; seen = slow = awful = 0; bed ||= setTimeout(() => { bed = 0; W && W.sleep(); }, 3000); return; } if (bed) { clearTimeout(bed); bed = 0; }
  const t0 = METER && performance.now(); busy = W.frame(dt, jump || calm, wake) || still || turned; if (METER) took = took * .9 + (performance.now() - t0) * .1;
  // Weaker graphics, judged on two dozen frames in a row once things are under way: first give up sharpness. If even the smallest picture stutters, show the still pages, and remember it for a week.
  if (gap < 500) { if (++seen > 12) { slow += gap > (all ? Math.max(23, beat * 1.4) : Math.max(48, beat * 1.5)); awful += gap > (all ? 70 : 95); } if (seen === 36) { const [s, a] = [slow, awful]; seen = slow = awful = 0; if (s > 12 && !W.lighter() && a > 16) return giveUp(); } } else seen = slow = awful = 0;
  if (busy || age < REST) go();
}
function giveUp() { mem.set('pk-still', Date.now()); try { history.replaceState({ y: scrollY }, ''); } catch { } W.end(); W = null; location.reload(); }
const flat = () => { document.documentElement.classList.add('flat'); };

/* Where the books go is worked out on another thread; an old browser without one does it here. */
let hand = null, off = 0; const queue = [], local = q => import('./shapes.js').then(m => q.ok(m.job(q.k))).catch(q.no);
const shape = k => new Promise((ok, no) => {
  const q = { k, ok, no }; clearTimeout(off); try { if (!hand) { hand = new Worker(SHAPER); hand.onmessage = e => { queue.shift().ok(e.data); if (!queue.length) off = setTimeout(() => { hand.terminate(); hand = null; }, 8000); }; hand.onerror = e => { e.preventDefault(); hand.terminate(); hand = null; queue.splice(0).forEach(local); }; } queue.push(q); hand.postMessage(k); } catch { local(q); }
});
/* The 3D is the heaviest part, so it is fetched after the page can be read, and only on pages that have some. */
let starting = false;
/* How often this screen can draw at all. A phone saving its battery draws half as often, which is not the 3D's fault. */
const pulse = () => new Promise(ok => { const g = []; let was = 0; setTimeout(ok, 700); requestAnimationFrame(function tick(t) { if (was) g.push(t - was); was = t; if (g.length < 12) return requestAnimationFrame(tick); beat = clamp(g.sort((a, b) => a - b)[4], 6, 34); ok(); }); });
async function start() {
  if (W || starting || document.documentElement.classList.contains('flat')) return; starting = true; await pulse();
  try { const [{ rangoliScene: make }, base] = await Promise.all([import('./scene.js'), shape(''), document.fonts.load('40px Tiro', 'अ').catch(() => { })]);
    W = make(cv, base, { phone: matchMedia('(pointer:coarse)').matches || innerWidth < 700, light: weak, tiny: (navigator.deviceMemory || 8) <= 2, calm, shape, changed: poke, name: mem.get('pk-name') || '' });
  } catch (e) { console.info('No 3D here, showing stills.', e.message); flat(); return; }
  if (calm) W.settle(); await W.warm(); up = true; if (W) enter();
}
let wide = innerWidth; addEventListener('resize', () => { measure(); if (W && (innerWidth !== wide || !weak)) { wide = innerWidth; W.resize(); } poke(); });
addEventListener('pointermove', e => { if (W && e.pointerType === 'mouse') { W.pointer(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); poke(); } }, { passive: true }); document.documentElement.addEventListener('mouseleave', () => { if (W) { W.away(); poke(); } });
for (const k of ['scroll', 'pointerdown', 'keydown', 'input', 'click']) addEventListener(k, poke, { passive: true }); document.addEventListener('visibilitychange', poke);
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (W) { W = null; flat(); } });

/* ---------- their own book ---------- */
function book() {
  nm.value = mem.get('pk-name') || ''; save.hidden = nm.value.trim().length < 2;
nm.oninput = () => { mem.set('pk-name', nm.value); W && W.name(nm.value.trim()); save.hidden = nm.value.trim().length < 2; fx('pen'); }; nm.onchange = () => { if (nm.value.trim().length > 1) fx('stamp'); }; nm.onkeydown = e => { if (e.key === 'Enter') nm.blur(); };
  save.onclick = () => { fx('save'); if (!W) return; const pic = W.cover(); pic.toBlob(f => {
    // Browsers inside other apps often block downloads, so those get the picture to press and hold.
    if (/Instagram|FBAN|FBAV|; wv\)/.test(navigator.userAgent)) { $('#holdimg').src = pic.toDataURL('image/png'); $('#hold').hidden = false; $('#hold').focus(); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = 'my-kitab-cover.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }); };
}
$('#hold').onclick = e => { if (e.target.id !== 'holdimg') $('#hold').hidden = true; }; $('#hold').onkeydown = e => { if (e.key === 'Escape') $('#hold').hidden = true; };

/* ---------- header, photo wall drift, sound ---------- */
const menu = $('.menu'); menu.onclick = () => menu.setAttribute('aria-expanded', head.classList.toggle('on')); const shut = () => { head.classList.remove('on'); menu.setAttribute('aria-expanded', false); }; $$('.head a').forEach(a => a.addEventListener('click', shut)); head.addEventListener('keydown', e => { if (e.key === 'Escape' && head.classList.contains('on')) { shut(); menu.focus(); } });
const SH = [-40, -130, -70, -160, -30, -110];
function onScroll() { if (!isHome) { const w = $('.world', page); head.classList.toggle('solid', w ? w.getBoundingClientRect().bottom < 70 : !page.dataset.sky); const sky = $$('.sky i'); if (sky.length) { const p = scrollY / Math.max(1, $('.story').offsetHeight - innerHeight); sky[1].style.opacity = ramp(p, .22, .6); sky[2].style.opacity = ramp(p, .62, .98); } return; } const o = open.getBoundingClientRect(); head.classList.toggle('solid', o.bottom < 70); const r = wall.getBoundingClientRect(); if (!weak && r.top < innerHeight && r.bottom > 0) { const p = calm ? .5 : clamp((innerHeight - r.top) / (innerHeight + r.height)); cols.forEach((c, i) => c.style.transform = `translate3d(0,${SH[i] * p}px,0)`); } }
addEventListener('scroll', onScroll, { passive: true });
const sb = $('#sound'), FIRST = ['pointerup', 'touchend', 'mousedown', 'keydown'], label = () => { sb.setAttribute('aria-pressed', Snd.on); sb.title = Snd.on ? 'Sound is on' : 'Sound is off'; };
const begin = e => { if (e && e.target.closest?.('#sound')) return; FIRST.forEach(t => removeEventListener(t, begin, true)); if (!Snd.on) Snd.toggle(); label(); };
sb.onclick = () => { FIRST.forEach(t => removeEventListener(t, begin, true)); mem.set('pk-sound', Snd.toggle() ? 'on' : 'off'); label(); }; label();
if (mem.get('pk-sound') !== 'off') { FIRST.forEach(t => addEventListener(t, begin, true)); /* Some browsers let sound start by itself on a site someone comes back to. Playing a moment of silence asks. */ if (!weak && mem.get('pk-been')) setTimeout(() => { if (!Snd.on) new Audio(QUIET).play().then(() => { if (!Snd.on) begin(); }).catch(() => { }); }, 4500); }

/* ---------- test copies only: add #meter to the address to see how the site is running on this device ---------- */
if (METER && (location.hash === '#meter' || sessionStorage.meter)) {
  sessionStorage.meter = 1; const box = document.body.appendChild(document.createElement('pre')); box.id = 'meter'; let n = 0, worst = 0, last = 0, since = 0, low = 1e9;
  requestAnimationFrame(function tick(t) { if (last) { n++; worst = Math.max(worst, t - last); } else since = t; last = t; if (t - since > 1000) { const f = Math.round(n * 1000 / (t - since)); low = Math.min(low, f); const i = W && W.info(); box.textContent = `${f} a second, lowest ${low}\nlongest wait ${Math.round(worst)} ms\n${i ? '3D ' + (i.asleep ? 'resting' : i.size) + ', drawing took ' + took.toFixed(1) + ' ms' : document.documentElement.classList.contains('flat') ? 'still pictures' : '3D loading'}\nscreen ${Math.round(1000 / beat)} a second, ${innerWidth}x${innerHeight} of ${full}`; n = worst = 0; since = t; } requestAnimationFrame(tick); });
}

/* ---------- moving between pages ---------- */
const wait = ms => new Promise(r => setTimeout(r, ms));
/* Wire up whichever page is in the document. */
function arrive() {
  page = $('main'); isHome = page.id === 'main'; form = page.dataset.scene || ''; inside = false; brought = ''; scene = '';
  if (isHome) homepage(); if (form === 'doors') gift(); if (form === 'room') gallery(); if (form === 'ring') involved(); if (!isHome && !form) { cv.style.visibility = 'hidden'; if (W) bed ||= setTimeout(() => { bed = 0; W && W.sleep(); }, 3000); } else if (up && W) enter(); else start(); onScroll();
}
/* The shape this page needs may still be on its way; the canvas stays hidden until it is here. */
function enter() {
  W.name(mem.get('pk-name')?.trim() || ''); const p = page, k = form || (isHome ? 'map' : ''); if (!k) return;
  W.need(k).then(() => { if (!W || page !== p) return; W.form(k); if (!isHome) W.settle(); if (k === 'room') W.photos(shots().slice(0, 14).map(small)); cv.classList.add('on'); poke(); }).catch(flat);
}
/* A picture about as wide as it will be seen, from the same set the page uses. */
const small = i => { const all = i.srcset.split(', ').map(s => s.split(' ')); return (all.find(([, w]) => parseInt(w) >= (weak ? 400 : 600)) || all.at(-1))?.[0] || i.src; };
const largest = i => i.srcset.split(', ').at(-1).split(' ')[0] || i.src;
/* Moving between pages: fetch the next page, swap in its <main>, and keep the 3D and the sound going. Anything odd falls
   back to an ordinary page load. */
const known = new Map(), get = u => { const k = u.pathname + u.search; if (!known.has(k)) { known.set(k, fetch(k, { headers: { accept: 'text/html' } }).then(async r => { if (!/html/.test(r.headers.get('content-type') || '')) throw 0; return [await r.text(), new URL(r.url)]; })); known.get(k).catch(() => known.delete(k)); setTimeout(() => known.delete(k), 6e4); } return known.get(k); };
const mine = a => a && a.origin === location.origin && !a.target && !a.hasAttribute('download') && !/\.\w+$/.test(a.pathname);
const spotOf = u => { try { return u.hash.length > 1 && document.getElementById(decodeURIComponent(u.hash.slice(1))); } catch { return null; } };
let turn = 0, here = location.pathname;
async function go(to, push = true, y = 0) {
  let u = new URL(to, location.href); const mineTurn = ++turn, jump = () => { const e = !y && spotOf(u); e ? e.scrollIntoView({ behavior: 'instant' }) : scrollTo({ top: y, behavior: 'instant' }); };
  if (push) try { history.replaceState({ y: scrollY }, ''); } catch { }
  if (u.pathname === here) { if (push && u.href !== location.href) history.pushState({ y: 0 }, '', u); if (y || !push) jump(); else { const e = spotOf(u); e ? e.scrollIntoView() : scrollTo(0, 0); } return; }
  const got = get(u); if (!calm) { document.body.classList.add('leaving'); cv.classList.remove('on'); }
  let html, at; try { [[html, at]] = await Promise.all([got, wait(calm ? 0 : 270)]); } catch { location.href = u; return; } if (mineTurn !== turn) return;
  const doc = new DOMParser().parseFromString(html, 'text/html'), next = $('main', doc); if (!next || at.origin !== location.origin) { location.href = u; return; }
  if (at.pathname !== u.pathname) { const h = u.hash; u = at; u.hash ||= h; }
  leaving = 1; cv.classList.remove('look', 'over', 'held'); held = null; if (view.open) view.close(); if (push) history.pushState({ y: 0 }, '', u); here = u.pathname;
  page.replaceWith(document.adoptNode(next)); document.title = doc.title; for (const s of ['link[rel=canonical]', 'meta[name=description]']) { const o = $(s), n = $(s, doc); if (o && n) o.replaceWith(document.adoptNode(n)); }
  $('.skip').setAttribute('href', '#' + next.id); $$('.head nav a').forEach(a => a.classList.toggle('nav-on', !!next.dataset.nav && a.getAttribute('href') === next.dataset.nav)); arrive(); jump(); onScroll(); leaving = 0; fx('book');
  requestAnimationFrame(() => requestAnimationFrame(() => { if (mineTurn !== turn) return; jump(); $('h1', page)?.focus({ preventScroll: true }); document.body.classList.remove('leaving'); poke(); }));
}
document.addEventListener('click', e => { const a = e.target.closest?.('a[href]'); if (!mine(a) || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); if (a.classList.contains('skip')) { page.tabIndex = -1; page.focus(); return; } go(a.href); });
document.addEventListener('pointerover', e => { const a = e.target.closest?.('a[href]'); if (mine(a) && a.pathname !== here) get(new URL(a.href)).catch(() => { }); }, { passive: true });
addEventListener('popstate', e => go(location.href, false, e.state?.y || 0));
try { history.scrollRestoration = 'manual'; } catch { }

const MAIL = 'Projectkitaba@gmail.com', mailto = (s, b) => `mailto:${MAIL}?subject=${encodeURIComponent(s)}&body=${encodeURIComponent(b)}`;
/* Donate: the choice and the name go on the book and into the email. Nothing is sent from the page itself. */
function gift() {
  const n = $('#gn'), ask = $('#ask'), note = $('#note'), all = $$('#gifts button'); let pick = 0; n.value = mem.get('pk-name') || '';
  const mail = () => ask.href = mailto('I want to donate', `Hello Project Kitab,\n\nI would like to give towards ${all[pick].dataset.say}. Please tell me how.\n\n${n.value.trim()}`); mail();
  all.forEach((b, i) => b.onclick = () => { pick = i; all.forEach((o, k) => o.setAttribute('aria-pressed', k === i)); mail(); fx('tap'); });
  n.oninput = () => { mem.set('pk-name', n.value); W && W.name(n.value.trim()); mail(); fx('pen'); }; n.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); n.blur(); fx('stamp'); } };
  $('#copy').onclick = async () => { try { await navigator.clipboard.writeText(MAIL); note.textContent = 'Address copied: ' + MAIL; } catch { note.textContent = 'Write to us at ' + MAIL; } fx('tap'); };
  $('#gift').onsubmit = e => e.preventDefault(); $('#skip').onclick = () => { const w = $('.world', page); if (!W) return $('#gift').scrollIntoView(); scrollTo({ top: w.offsetTop + w.offsetHeight - full, behavior: 'instant' }); $('#gifts button').focus({ preventScroll: true }); };
}
/* Gallery: drag the room round, or open any photograph on its own. */
const shots = () => $$('[data-shot] img'), view = $('#view'); let yaw = 0, spin = 0, aim = null, held = null, idle = true, at = 0, back = null;
function turnRoom(dt, wake) {
  if (aim !== null) { yaw += (aim - yaw) * (1 - Math.exp(-dt * 6)); if (Math.abs(aim - yaw) < .002) aim = null; }
  else if (!held) { yaw += spin * dt; spin *= Math.exp(-dt * 2.6); if (idle && !calm && !view.open) yaw += dt * .035 * wake; }
  W.st.yaw = yaw; return aim !== null || !!held || Math.abs(spin) > .004;
}
function showShot(i) { const all = shots(); at = (i + all.length) % all.length; const g = $('img', view); g.src = largest(all[at]); g.alt = all[at].alt; if (!view.open) { back = document.activeElement; view.showModal(); } }
const under = e => W ? W.pick(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / cv.clientHeight * 2) : -1;
cv.addEventListener('pointerdown', e => { if (!inside || e.button || held) return; held = { x: e.clientX, y: e.clientY, far: 0, t: e.timeStamp, id: e.pointerId }; spin = 0; aim = null; idle = false; try { cv.setPointerCapture(e.pointerId); } catch { } cv.classList.add('held'); });
cv.addEventListener('pointermove', e => {
  if (!inside) return; if (!held) { if (e.pointerType === 'mouse') cv.classList.toggle('over', under(e) > -1); return; } if (e.pointerId !== held.id) return;
  const dx = e.clientX - held.x, k = 1.02 / Math.max(520, cv.clientHeight), dt = Math.max(1, e.timeStamp - held.t); yaw -= dx * k; spin = spin * .6 - dx * k / dt * 400; held.far += Math.abs(dx) + Math.abs(e.clientY - held.y); held.x = e.clientX; held.y = e.clientY; held.t = e.timeStamp;
});
const letGo = e => { if (!held || e.pointerId !== held.id) return; const tap = held.far < 7 && e.type === 'pointerup'; if (e.timeStamp - held.t > 90) spin = 0; held = null; cv.classList.remove('held'); if (tap) { const i = under(e); if (i > -1) { fx('tap'); showShot(i); } } };
cv.addEventListener('pointerup', letGo); cv.addEventListener('pointercancel', letGo);
$('.prev', view).onclick = () => showShot(at - 1); $('.nxt', view).onclick = () => showShot(at + 1); $('.shut', view).onclick = () => view.close(); view.onclick = e => { if (e.target === view) view.close(); }; view.onclose = () => back?.focus?.({ preventScroll: true });
view.onkeydown = e => { if (e.key === 'ArrowLeft') showShot(at - 1); if (e.key === 'ArrowRight') showShot(at + 1); };
const partWay = f => { const w = $('.world', page); scrollTo({ top: w.offsetTop + (w.offsetHeight - full) * f, behavior: calm ? 'instant' : 'smooth' }); };
function gallery() {
  yaw = spin = 0; aim = null; idle = true; const by = d => () => { if (!W) return; idle = false; poke(); spin = 0; aim = (Math.round((aim ?? yaw) / W.step) + d) * W.step; fx('tap'); };
  $('#left').onclick = by(-1); $('#right').onclick = by(1); $('#step').onclick = () => partWay(.66); $$('[data-shot]').forEach(b => b.onclick = () => { fx('tap'); showShot(+b.dataset.shot); });
}

/* Get involved: what they'd bring is stamped on a book, and the book takes the open place. */
function involved() {
  $('#step').onclick = () => W ? partWay(.8) : $('#place').scrollIntoView();
  choose($$('#bring button'), $('#join'), what => { brought = what; if (what && W) W.name(what); fx(what ? 'stamp' : 'tap'); });
}
measure(); arrive(); const landed = history.state?.y; if (landed) scrollTo({ top: landed, behavior: 'instant' }); addEventListener('pagehide', () => { try { history.replaceState({ y: scrollY }, ''); } catch { } });
mem.set('pk-been', 1);
