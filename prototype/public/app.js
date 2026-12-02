// Project Kitab: design prototype. Sample data only; nothing leaves the browser.
import * as music from './music.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const app = $('#app');

// ---------------------------------------------------------------- data (samples)
// Each department owns one colour. It is used only for that department's work:
// its workspace, its task cards, its books on your shelf.
const DEPTS = {
  design: { name: 'Design', c: 'var(--d-design)', blurb: 'Posters, layouts and the Kitab look', lead: 'Riya', members: 18, hours: 64, goal: ['Book Drive posters', 9, 12] },
  outreach: { name: 'Outreach', c: 'var(--d-outreach)', blurb: 'Schools, communities and drop-off points', lead: 'Arjun', members: 26, hours: 112, goal: ['Partner schools confirmed', 14, 20] },
  content: { name: 'Content & Social', c: 'var(--d-content)', blurb: 'Stories, reels and the monthly recap', lead: 'Sana', members: 15, hours: 58, goal: ['December posts', 11, 16] },
  drives: { name: 'Book Drives', c: 'var(--d-drives)', blurb: 'Collect, sort and deliver books', lead: 'Kabir', members: 34, hours: 190, goal: ['Books sorted', 1284, 2000] },
  research: { name: 'Research', c: 'var(--d-research)', blurb: 'Learn what works for young readers', lead: 'Ishaan', members: 9, hours: 37, goal: ['Visit reports', 5, 8] },
  partnerships: { name: 'Partnerships', c: 'var(--d-partnerships)', blurb: 'The cafés, shops and schools who help', lead: 'Meher', members: 11, hours: 41, goal: ['Thank-you notes', 6, 10] }
};
const TASKS = [
  { id: 't1', short: 'Book Drive posters', dept: 'design', title: 'Design three posters for the December Book Drive', due: 'Due Fri', effort: 'About 45 min', credit: 1.5,
    steps: ['Read the brief from Content & Social', 'Sketch three layouts', 'Make the final posters in the shared template', 'Upload them to the drive folder'] },
  { id: 't2', short: 'School calls', dept: 'outreach', title: 'Call five partner schools about drop-off times', due: 'Due Thu', effort: 'About 30 min', credit: 1,
    steps: ['Open the school contact sheet', 'Call each school', 'Note the drop-off time for each'] },
  { id: 't3', short: 'Reel captions', dept: 'content', title: 'Write captions for the reading-corner reel', due: 'Due Sat', effort: 'About 25 min', credit: 0.5,
    steps: ['Watch the reel', 'Write two caption options', 'Add the hashtags list'] },
  { id: 't4', short: 'Book sorting', dept: 'drives', title: 'Sort and label donated books at the hub', due: 'Due Sun', effort: 'About 2 h', credit: 2,
    steps: ['Sort by reading level', 'Label each box', 'Count the books', 'Log the count'] },
  { id: 't5', short: 'Visit summary', dept: 'research', title: 'Summarise feedback from last month’s library visits', due: 'Due Mon', effort: 'About 40 min', credit: 1,
    steps: ['Read the visit notes', 'Group the feedback into themes', 'Write a one-page summary'] },
  { id: 't6', short: 'Café thank-you', dept: 'partnerships', title: 'Draft a thank-you note for our café partner', due: 'Due Tue', effort: 'About 20 min', credit: 0.5,
    steps: ['Read last month’s event recap', 'Draft the note', 'Send it to your lead to check'] },
  { id: 't7', short: 'Bookmark template', dept: 'design', title: 'Make a bookmark template for new readers', due: 'Next week', effort: 'About 1 h', credit: 1,
    steps: ['Pick two sizes', 'Design the front and back', 'Export print-ready files'] }
];
// The personal bookmark: a small accent (ribbon, avatar, stamps, focus rings). Kitab teal by default.
const BOOKMARKS = [
  { id: 'teal', name: 'Kitab teal', c: '#6cc6d4' }, { id: 'mist', name: 'Mist', c: '#c9e0e0' }, { id: 'lavender', name: 'Lavender', c: '#b7a6f5' },
  { id: 'coral', name: 'Coral', c: '#ff8a6b' }, { id: 'rose', name: 'Rose', c: '#f59ac0' }, { id: 'leaf', name: 'Leaf', c: '#8fd18a' }
];

// ---------------------------------------------------------------- state
const DEFAULTS = { name: '', bookmark: 'teal', shelves: [], onboarded: false, stamps: 0, theme: 'night', role: 'volunteer',
  time: 'live', season: 'live', sound: false, steps: {}, completed: [], flash: null, mood: 'library', length: 25 };
const KEY = 'pk-prototype-v2';
const state = (() => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ } };
const firstName = () => state.name.trim() || 'Aarav';
const accent = () => (BOOKMARKS.find((b) => b.id === state.bookmark) || BOOKMARKS[0]).c;
function applyLook() {
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.style.setProperty('--accent', accent());
  $('meta[name="theme-color"]').content = state.theme === 'night' ? '#061a2b' : '#e3eeed';
}

function sfx(kind) { if (state.sound) music.uiSound(kind); }
function buzz(ms = 6) { if (state.sound && navigator.vibrate) navigator.vibrate(ms); }
function say(text) { const l = $('#live'); l.textContent = ''; setTimeout(() => { l.textContent = text; }, 30); }

// ---------------------------------------------------------------- icons
const I = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const ICON = {
  home: I('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  tasks: I('<rect x="3" y="9" width="18" height="6.5" rx="2.2"/><path d="M6 5h12M6 19.5h12"/>'),
  focus: I('<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="7" rx="2"/><rect x="16" y="14" width="5" height="7" rx="2"/>'),
  arrow: I('<path d="M7 17L17 7M9 7h8v8"/>', 'stroke-width="2.4"'),
  play: I('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  pause: I('<rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/>'),
  check: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'stroke-width="3"'),
  close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
  soundOn: I('<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>'),
  soundOff: I('<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M17 9.5l5 5M22 9.5l-5 5"/>'),
  sun: I('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'),
  moon: I('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  back: I('<path d="M15 6l-6 6 6 6"/>'),
  pen: I('<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 7l3 3"/>'),
  bookmark: I('<path d="M7 3h10v18l-5-4-5 4z"/>'),
  books: I('<path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5.2l3.3-.9 3 14.6-3.3.9z"/>'),
  seal: I('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/>'),
  star: I('<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.6l-5.3 2.8 1.2-6-4.5-4.1 6-.7z"/>')
};
const STAMPS = [
  { label: 'Name', icon: ICON.pen }, { label: 'Colour', icon: ICON.bookmark }, { label: 'Shelves', icon: ICON.books },
  { label: 'Promise', icon: ICON.seal }, { label: 'Publish', icon: ICON.star }
];

// ---------------------------------------------------------------- time and season (India)
function indiaNow() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', month: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { hour: get('hour') + get('minute') / 60, month: get('month') };
}
function sceneHour() {
  const o = { morning: 7, afternoon: 13.5, evening: 18, night: 22.5 }[state.time];
  return o ?? indiaNow().hour;
}
function phaseOf(h) { return h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 16.5 ? 'day' : h >= 16.5 && h < 19.3 ? 'dusk' : 'night'; }
function seasonNow() {
  if (state.season !== 'live') return state.season;
  const m = indiaNow().month;
  return m >= 6 && m <= 9 ? 'monsoon' : m === 10 || m === 11 ? 'diwali' : m === 12 || m <= 2 ? 'winter' : 'summer';
}
function greeting(h) { return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 16.5 ? 'Good afternoon' : 'Good evening'; }

// ---------------------------------------------------------------- routing
const loops = [];
function stopLoops() { while (loops.length) loops.pop()(); }
function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = h.split('?');
  const q = new URLSearchParams(query);
  if (path.startsWith('/task/')) return { name: 'task', id: path.slice(6) };
  if (path.startsWith('/dept/')) return { name: 'dept', id: path.slice(6) };
  if (path === '/tasks') return { name: 'tasks' };
  if (path === '/focus') return { name: 'focus', task: q.get('task') };
  if (path === '/chapter') return { name: 'chapter' };
  return { name: 'home' };
}
let firstRender = true;
let lastRoute = null;
function render() {
  stopLoops();
  closeSheet(true);
  let r = route();
  if (!state.onboarded && r.name !== 'chapter') { history.replaceState(null, '', '#/chapter'); r = { name: 'chapter' }; }
  applyLook();
  if (r.name === 'chapter') { app.innerHTML = chapterView(); bindChapter(); }
  else if (r.name === 'focus') { app.innerHTML = focusView(r); bindFocus(r); }
  else {
    const body = r.name === 'tasks' ? tasksView() : r.name === 'task' ? taskView(r.id) : r.name === 'dept' ? deptView(r.id) : homeView();
    // Inside a department's workspace (or one of its tasks) the accent becomes the department's colour.
    const t = r.name === 'task' ? TASKS.find((x) => x.id === r.id) : null;
    const deptColour = r.name === 'dept' ? DEPTS[r.id]?.c : t ? DEPTS[t.dept].c : null;
    app.innerHTML = shell(r.name, body, deptColour);
    bindShell();
    if (r.name === 'home') bindHome();
    if (r.name === 'tasks') bindTasks();
    if (r.name === 'task') bindTask(r.id);
  }
  const target = $('#view');
  if (!firstRender && target && lastRoute !== location.hash) target.focus({ preventScroll: true });
  if (!firstRender && r.name !== 'focus') window.scrollTo({ top: 0 });
  firstRender = false; lastRoute = location.hash;
}
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
window.addEventListener('hashchange', () => {
  if (document.startViewTransition && !reduced()) document.startViewTransition(render);
  else render();
});

// ---------------------------------------------------------------- shell
function navItem(href, label, icon, active) {
  return `<a class="nav-item" href="${href}" ${active ? 'aria-current="page"' : ''}>${icon}<span>${label}</span></a>`;
}
function shell(name, body, deptColour) {
  const nav = (cls) => `
    ${navItem('#/', 'Home', ICON.home, name === 'home')}
    ${navItem('#/tasks', 'Tasks', ICON.tasks, name === 'tasks' || name === 'task')}
    ${navItem('#/focus', 'Focus', ICON.focus, false)}`;
  return `
  <div class="shell"${deptColour ? ` style="--accent:${deptColour}" data-dept` : ''}>
    <nav class="rail" aria-label="Main">
      <img class="emblem" src="brand/emblem.png" alt="Project Kitab" width="44" height="44" />
      ${nav()}
    </nav>
    <div class="main">
      <header class="topbar">
        <span class="brand"><img src="brand/emblem.png" alt="" width="34" height="34" />Kitab</span>
        <span class="spacer"></span>
        <button type="button" class="proto-pill" id="proto">Prototype</button>
        <button type="button" class="icon-btn" id="sound" aria-pressed="${state.sound}" aria-label="Interface sounds and vibration">${state.sound ? ICON.soundOn : ICON.soundOff}</button>
        <button type="button" class="icon-btn" id="theme" aria-label="Switch to ${state.theme === 'night' ? 'day' : 'night'} theme">${state.theme === 'night' ? ICON.sun : ICON.moon}</button>
        <span class="avatar" aria-hidden="true">${esc(firstName()[0].toUpperCase())}</span>
      </header>
      ${body}
    </div>
    <nav class="tabbar" aria-label="Main">${nav()}</nav>
  </div>`;
}
function bindShell() {
  $('#sound').onclick = () => { state.sound = !state.sound; save(); if (state.sound) music.uiSound('pop'); render(); say(state.sound ? 'Sounds on' : 'Sounds off'); };
  $('#theme').onclick = () => { state.theme = state.theme === 'night' ? 'day' : 'night'; save(); sfx('pop'); render(); };
  $('#proto').onclick = openSheet;
}

// ---------------------------------------------------------------- prototype controls
let sheetOpener = null;
function openSheet() {
  sheetOpener = document.activeElement;
  const group = (label, key, opts) => `
    <div class="group"><span id="g-${key}">${label}</span>
      <div class="chips" role="group" aria-labelledby="g-${key}">
        ${opts.map(([v, l]) => `<button type="button" class="chip" data-k="${key}" data-v="${v}" aria-pressed="${String(state[key]) === v}">${l}</button>`).join('')}
      </div></div>`;
  const wrap = document.createElement('div');
  wrap.id = 'sheet';
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
        <h2 id="sheet-title">Prototype controls</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">${ICON.close}</button>
      </div>
      <p class="hint">These switches are only for trying the prototype. They are not part of the design.</p>
      ${group('Theme', 'theme', [['night', 'Night'], ['day', 'Day']])}
      ${group('Viewing as', 'role', [['volunteer', 'Volunteer'], ['head', 'Department head']])}
      ${group('Time of day', 'time', [['live', 'Live (India)'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['night', 'Night']])}
      ${group('Season', 'season', [['live', 'Live'], ['monsoon', 'Monsoon'], ['diwali', 'Diwali'], ['winter', 'Winter']])}
      ${group('Sounds and vibration', 'sound', [['true', 'On'], ['false', 'Off']])}
      <div class="group"><span>Start again</span>
        <div class="chips" style="flex-wrap:wrap">
          <button type="button" class="chip" id="replay">Replay onboarding</button>
          <button type="button" class="chip" id="reset">Reset everything</button>
        </div></div>
    </div>`;
  document.body.append(wrap);
  $$('[data-close]', wrap).forEach((b) => (b.onclick = () => closeSheet()));
  $$('.chip[data-k]', wrap).forEach((b) => (b.onclick = () => {
    const k = b.dataset.k; const v = b.dataset.v;
    state[k] = k === 'sound' ? v === 'true' : v; save(); sfx('pop');
    render(); openSheet(); $(`.chip[data-k="${k}"][data-v="${v}"]`)?.focus();
  }));
  $('#replay', wrap).onclick = () => { state.onboarded = false; state.stamps = 0; save(); closeSheet(); go('#/chapter'); };
  $('#reset', wrap).onclick = () => { localStorage.removeItem(KEY); Object.assign(state, structuredClone(DEFAULTS)); closeSheet(); go('#/chapter'); };
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSheet();
    if (e.key === 'Tab') { // keep focus inside the dialog
      const f = $$('button', wrap); const first = f[0]; const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  $('.sheet .icon-btn', wrap).focus();
}
function closeSheet(silent) {
  const s = $('#sheet'); if (!s) return;
  s.remove();
  if (!silent) (document.getElementById('proto') || sheetOpener)?.focus();
}

// ---------------------------------------------------------------- effects
function slip(title, sub) {
  const fx = $('#fx');
  const el = document.createElement('div');
  el.className = 'slip';
  el.innerHTML = `<span class="seal-ico">${ICON.check}</span><span>${esc(title)}<small>${esc(sub)}</small></span>`;
  fx.append(el);
  say(`${title}. ${sub}`);
  if (!reduced()) {
    el.animate([{ transform: 'translateY(60px) rotate(-3deg)', opacity: 0 }, { transform: 'translateY(-6px) rotate(.5deg)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
    $('.seal-ico', el).animate([{ transform: 'scale(2.2) rotate(-30deg)', opacity: 0 }, { transform: 'scale(.85) rotate(-10deg)', opacity: 1, offset: 0.6 }, { transform: 'rotate(-12deg)' }], { duration: 380, delay: 260, easing: 'ease-out', fill: 'backwards' });
  }
  setTimeout(() => { sfx('thud'); buzz(14); }, reduced() ? 0 : 420);
  const dismiss = () => {
    if (!el.isConnected) return;
    const a = el.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(30px)' }], { duration: 200, easing: 'ease-in' });
    a.onfinish = () => el.remove();
  };
  el.onclick = dismiss;
  setTimeout(dismiss, 3400);
}
function burst(from, color) {
  if (reduced()) return;
  const r = from.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
  for (let i = 0; i < 16; i++) {
    const f = document.createElement('i'); f.className = 'fleck';
    f.style.left = `${x}px`; f.style.top = `${y}px`; f.style.background = i % 3 === 0 ? '#f4ecdd' : color;
    $('#fx').append(f);
    const ang = (-Math.PI / 2) + (Math.random() - 0.5) * 2.2; const dist = 90 + Math.random() * 120;
    const dx = Math.cos(ang) * dist; const dy = Math.sin(ang) * dist; const rot = (Math.random() - 0.5) * 720;
    f.animate([
      { transform: 'translate(-50%,-50%) rotate(0)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx * 0.7}px), calc(-50% + ${dy}px)) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy + 160}px)) rotate(${rot}deg)`, opacity: 0 }
    ], { duration: 900 + Math.random() * 300, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => f.remove();
  }
}

// ---------------------------------------------------------------- home
function seeded(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function skyline() {
  const rnd = seeded(7); let x = 0; let out = '';
  while (x < 620) {
    const w = 16 + Math.floor(rnd() * 22); const h = 40 + Math.floor(rnd() * 105);
    out += `<rect class="spine" x="${x}" y="${160 - h}" width="${w - 2}" height="${h}" rx="2"/>`;
    // Spine bands, so the skyline reads as a shelf of books.
    out += `<rect class="band" x="${x + 2}" y="${160 - h + 6}" width="${w - 6}" height="2"/><rect class="band" x="${x + 2}" y="${152}" width="${w - 6}" height="2"/>`;
    if (rnd() > 0.35) for (let wy = 160 - h + 10; wy < 150; wy += 16 + Math.floor(rnd() * 10)) if (rnd() > 0.45) out += `<rect class="win" x="${x + w / 2 - 3}" y="${wy}" width="4" height="6" rx="1"/>`;
    if (rnd() > 0.82) { out += `<rect class="spine" x="${x + w}" y="${160 - 18}" width="${30}" height="10" rx="2"/>`; }
    x += w;
  }
  return `<svg class="skyline" viewBox="0 0 600 160" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${out}</svg>`;
}
function hero() {
  const h = sceneHour(); const phase = phaseOf(h); const season = seasonNow();
  const sun = h >= 5 && h < 19.3; const t = sun ? (h - 5) / 14.3 : (((h < 5 ? h + 24 : h) - 19.3) / 9.7);
  const left = 12 + t * 76; const top = 62 - Math.sin(Math.PI * t) * 46;
  const rnd = seeded(3);
  const stars = Array.from({ length: 34 }, () => `<i style="left:${(rnd() * 100).toFixed(1)}%;top:${(rnd() * 100).toFixed(1)}%;animation-delay:${(rnd() * 3).toFixed(2)}s"></i>`).join('');
  const diyas = season === 'diwali' ? Array.from({ length: 9 }, (_, i) => `<span class="diya" style="left:${6 + i * 11}%;animation-delay:${i * 0.13}s"></span>`).join('') : '';
  const role = state.role === 'head' ? 'Department Director · Design' : 'Volunteer · Design';
  const seasonLabel = { monsoon: 'Monsoon', diwali: 'Festival season', winter: 'Winter', summer: 'Summer' }[season];
  return `
  <section class="tile hero" data-phase="${phase}" aria-labelledby="hello">
    <div class="sky"></div>
    <div class="stars" aria-hidden="true">${stars}</div>
    <span class="celestial" style="left:${left}%;top:${top}%" aria-hidden="true"></span>
    ${skyline()}
    ${season === 'monsoon' ? '<canvas class="weather" id="rain" aria-hidden="true"></canvas>' : ''}
    <div class="weather" aria-hidden="true">${diyas}</div>
    <div class="hero-copy">
      <p class="greeting">${greeting(h)},</p>
      <h1 id="hello">${esc(firstName())}</h1>
      <div class="pills"><span class="pill">${role}</span><span class="pill">Tier 2 · Reader</span></div>
    </div>
    <span class="scene-note">${{ dawn: 'Dawn', day: 'Daytime', dusk: 'Dusk', night: 'Night' }[phase]} · ${seasonLabel} in India</span>
  </section>`;
}
function shelfBooks() {
  const samples = [
    { t: 'Diwali posters', c: 'var(--d-design)', h: 104, w: 34 }, { t: 'Reading fair', c: 'var(--d-outreach)', h: 88, w: 30 },
    { t: 'Library visit', c: 'var(--d-research)', h: 116, w: 38 }, { t: 'Your First Chapter', c: accent(), h: 124, w: 40, id: 'chapter' }
  ];
  const done = state.completed.map((d) => { const t = TASKS.find((x) => x.id === d.id); return { t: t.short, c: DEPTS[t.dept].c, h: 90 + t.credit * 14, w: 28 + t.credit * 6, id: t.id }; });
  const all = [...samples, ...done];
  return all.map((b) => `<span class="book${state.flash === b.id ? ' is-new' : ''}" style="background:${b.c};height:${b.h}px;width:${b.w}px" title="${esc(b.t)}"><span>${esc(b.t)}</span></span>`).join('')
    + '<span class="book ghost" style="height:96px" aria-hidden="true"></span><span class="book ghost lean" style="height:100px" aria-hidden="true"></span>';
}
function myDepts() { return state.shelves.length ? state.shelves : ['design']; }
function openIn(dept) { return TASKS.filter((t) => t.dept === dept && !state.completed.some((c) => c.id === t.id)); }
function deptTile() {
  return `
  <section class="tile span-2 depts" aria-labelledby="depts-h">
    <p class="label" id="depts-h">Your departments</p>
    <p class="sub">Each one has its own workspace, in its own colour.</p>
    <ul class="dept-rows">
      ${myDepts().map((id) => { const d = DEPTS[id]; const n = openIn(id).length; return `
      <li><a class="dept-row" href="#/dept/${id}" style="--c:${d.c}">
        <span class="spine-chip" aria-hidden="true"></span>
        <span><strong>${d.name}</strong><small>${n} open ${n === 1 ? 'task' : 'tasks'} · ${d.members} members</small></span>
        <span class="go" aria-hidden="true">${ICON.arrow}</span>
      </a></li>`; }).join('')}
    </ul>
  </section>`;
}

// A department's workspace: the whole room takes the department's colour.
function deptView(id) {
  const d = DEPTS[id];
  if (!d) return `<div id="view" tabindex="-1" class="panel"><h1>That department isn’t here</h1><a class="btn" href="#/">Back home</a></div>`;
  const open = openIn(id); const [goalName, have, want] = d.goal; const pct = Math.round((have / want) * 100);
  const done = state.completed.filter((c) => TASKS.find((t) => t.id === c.id)?.dept === id);
  return `
  <div id="view" tabindex="-1" class="dept-room rise" style="--c:${d.c}">
    <header class="dept-hero">
      <p class="eyebrow">Department workspace · sample</p>
      <h1>${d.name}</h1>
      <p class="blurb">${d.blurb}</p>
      <div class="pills">
        <span class="pill">${myDepts().includes(id) ? 'You’re a member' : 'Visiting'}</span>
        <span class="pill">Lead: ${d.lead}</span>
        <span class="pill">${d.members} members</span>
      </div>
      <dl class="dept-stats">
        <div><dt>Open tasks</dt><dd>${open.length}</dd></div>
        <div><dt>Hours this month</dt><dd>${d.hours}</dd></div>
        <div><dt>${goalName}</dt><dd>${pct}%</dd></div>
      </dl>
    </header>
    <div class="dept-grid">
      <section class="panel" aria-labelledby="dw-h">
        <h2 id="dw-h">Open work</h2>
        ${open.length ? `<ul class="task-list">${open.map((t) => `<li style="--c:${d.c}"><span class="dot"></span><span><strong>${esc(t.title)}</strong><span>${t.due} · ${t.effort} · +${t.credit} h</span></span><a class="btn btn-dept" href="#/task/${t.id}">Start</a></li>`).join('')}</ul>`
        : '<p class="hint">Nothing open right now. New work from your lead appears here first.</p>'}
      </section>
      <section class="panel dept-goal" aria-labelledby="dg-h">
        <h2 id="dg-h">Team goal</h2>
        <p><span class="display" style="font-size:2.6rem">${have.toLocaleString('en-IN')}</span> <span class="hint">of ${want.toLocaleString('en-IN')} · ${goalName.toLowerCase()}</span></p>
        <div class="meter" role="img" aria-label="${pct} percent of the goal"><i style="width:${pct}%"></i></div>
        <div class="faces" aria-hidden="true">${'RAKSIM'.split('').map((ch) => `<i>${ch}</i>`).join('')}</div>
        <p class="hint">Everyone’s work counts towards the same goal. No rankings.</p>
      </section>
      <section class="panel" aria-labelledby="ds-h">
        <h2 id="ds-h">Recently finished</h2>
        <div class="shelf-row" style="height:110px">
          ${[...done.map((c) => TASKS.find((t) => t.id === c.id).short), 'Poster set', 'Logo refresh', 'Event banner'].slice(0, 6).map((t, i) => `<span class="book" style="background:var(--c);height:${78 + ((i * 13) % 28)}px;width:${30 + ((i * 7) % 10)}px" title="${esc(t)}"><span>${esc(t)}</span></span>`).join('')}
        </div>
      </section>
    </div>
  </div>`;
}

function homeView() {
  const open = TASKS.filter((t) => !state.completed.some((c) => c.id === t.id));
  const next = open[0];
  const pending = state.completed.reduce((s, c) => s + c.credit, 0);
  const weeks = [2, 1.5, 0, 3, 1, 2.5, 1.5, 1];
  const head = state.role === 'head';
  return `
  <div id="view" tabindex="-1">
    <div class="bento rise">
      ${hero()}
      ${next ? `
      <section class="tile c-gold next span-2" aria-labelledby="next-h">
        <p class="label">Your next step</p>
        <h2 id="next-h">${esc(next.title)}</h2>
        <p class="sub"><span class="dot" style="color:${DEPTS[next.dept].c};display:inline-block;margin-right:6px;box-shadow:0 0 0 2px rgba(6,26,43,.25)"></span>${DEPTS[next.dept].name} · ${next.due} · ${next.effort.toLowerCase()}</p>
        <a class="btn btn-primary" href="#/task/${next.id}">Start this task</a>
      </section>` : `
      <section class="tile c-gold next span-2"><p class="label">Your next step</p><h2>All caught up. Take a breath.</h2><p class="sub">New tasks from your departments will appear here.</p></section>`}
      <a class="tile c-teal" href="#/tasks">
        <span class="arrow">${ICON.arrow}</span>
        <p class="label">Task wheel</p>
        <span class="grow"></span>
        <p class="display stat" style="font-size:clamp(3.4rem,7vw,5rem)">${open.length}</p>
        <p class="sub">tasks to choose from</p>
      </a>
      <a class="tile c-navy" href="#/focus">
        <span class="arrow">${ICON.arrow}</span>
        <p class="label">Focus mode</p>
        <span class="grow"></span>
        <p style="font-family:var(--serif);font-size:1.9rem;line-height:1.05">${music.MOOD_LIST.find((m) => m.id === state.mood).label}</p>
        <p class="sub">Music the portal composes for you, live</p>
      </a>
      <section class="tile c-mist stat" aria-label="Hours this term">
        <p class="label">Hours this term</p>
        <p class="display">12.5<span class="unit">h</span></p>
        <p class="sub">${pending ? `+${pending} h waiting for approval` : 'Approved by your leads'}</p>
        <div class="bars" aria-hidden="true">${weeks.map((w, i) => `<i class="${i === weeks.length - 1 ? 'on' : ''}" style="height:${Math.max(8, w * 30)}%;animation-delay:${i * 25}ms"></i>`).join('')}</div>
      </section>
      <section class="tile c-navy" aria-label="Kitab Passport">
        <p class="label">Kitab Passport</p>
        <p class="sub">${state.stamps >= 5 ? 'Chapter one complete' : `${state.stamps} of 5 stamps`}</p>
        <div class="stamps">${STAMPS.map((s, i) => `<span class="stamp-slot${i < state.stamps ? ' done' : ''}" title="${s.label}">${i < state.stamps ? s.icon : ''}</span>`).join('')}</div>
      </section>
      <section class="tile shelf span-2" aria-labelledby="shelf-h">
        <p class="label" id="shelf-h">Your shelf</p>
        <p class="sub">Every piece of work you finish becomes a book here.</p>
        <div class="shelf-row">${shelfBooks()}</div>
      </section>
      ${deptTile()}
      ${head ? `
      <section class="tile c-paper approvals span-2" aria-labelledby="appr-h">
        <p class="label" id="appr-h">Waiting for your review</p>
        <p class="display" style="font-size:3rem;margin-top:6px">3</p>
        <ul>
          <li><span class="dot" style="color:var(--d-design)"></span>Poster set · Meera · sent 2 h ago</li>
          <li><span class="dot" style="color:var(--d-design)"></span>Bookmark template · Kabir · sent yesterday</li>
          <li><span class="dot" style="color:var(--d-design)"></span>4.5 volunteering hours · Isha</li>
        </ul>
      </section>` : ''}
      <section class="tile c-paper goal ${head ? '' : 'span-2'}" style="${head ? 'grid-column:1 / -1' : ''}" aria-labelledby="goal-h">
        <p class="label" id="goal-h">Team goal · December Book Drive</p>
        <p style="margin-top:8px"><span class="display">1,284</span> <span class="sub">of 2,000 books collected</span></p>
        <div class="meter" role="img" aria-label="64 percent of the goal"><i style="width:64%"></i></div>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div class="faces" aria-hidden="true">${['var(--d-design)', 'var(--d-outreach)', 'var(--d-drives)', 'var(--d-content)', 'var(--d-research)'].map((c, i) => `<i style="background:${c}">${'MKIRS'[i]}</i>`).join('')}</div>
          <p class="sub">You and 38 others. No rankings, just the shelf filling up together.</p>
        </div>
      </section>
    </div>
  </div>`;
}
function bindHome() {
  // A drifting rain layer in monsoon season.
  const c = $('#rain');
  if (c && !reduced()) {
    const g = c.getContext('2d'); let w = 0; let h = 0; let raf;
    const size = () => { const r = c.getBoundingClientRect(); const d = Math.min(1.5, devicePixelRatio || 1); w = c.width = r.width * d; h = c.height = r.height * d; };
    size();
    const drops = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), v: 0.6 + Math.random() * 0.8, l: 8 + Math.random() * 14 }));
    const frame = () => {
      g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(200,225,255,.45)'; g.lineWidth = 1.2;
      for (const d of drops) {
        d.y += d.v * 0.012; d.x -= d.v * 0.002; if (d.y > 1) { d.y = -0.05; d.x = Math.random() * 1.1; }
        g.beginPath(); g.moveTo(d.x * w, d.y * h); g.lineTo(d.x * w - d.l * 0.25, d.y * h + d.l); g.stroke();
      }
      raf = requestAnimationFrame(frame);
    };
    frame();
    addEventListener('resize', size);
    loops.push(() => { cancelAnimationFrame(raf); removeEventListener('resize', size); });
  }
  if (state.flash) {
    const id = state.flash; state.flash = null; save();
    if (id === 'chapter') setTimeout(() => { slip('Chapter one, published', `Welcome to Project Kitab, ${firstName()}.`); sfx('success'); }, 380);
    else setTimeout(() => slip('Sent for review', 'It’s on your shelf. Hours are added once your lead approves.'), 380);
  }
}

// ---------------------------------------------------------------- task wheel
let filter = 'all';
let view = 'wheel';
let wheelIdx = 0;
function openTasks() {
  return TASKS.filter((t) => !state.completed.some((c) => c.id === t.id) && (filter === 'all' || t.dept === filter));
}
function tasksView() {
  const list = openTasks();
  const depts = [...new Set(TASKS.filter((t) => !state.completed.some((c) => c.id === t.id)).map((t) => t.dept))];
  const card = (t, i) => {
    const d = DEPTS[t.dept];
    return `<div class="wcard" role="option" id="opt-${t.id}" data-i="${i}" aria-selected="false" style="--c:${d.c};${d.on ? `--on:${d.on}` : ''}">
      <span class="dept">${d.name}</span><h3>${esc(t.title)}</h3><span class="meta"><span>${t.due}</span><span>${t.effort}</span></span>
      <span class="credit"><b>+${t.credit}</b><small>hours</small></span></div>`;
  };
  const body = !list.length ? `<div class="panel" style="text-align:center"><h2>Nothing left here</h2><p class="hint">Every task in this view is done. Choose another department or take a break.</p></div>`
    : view === 'wheel' ? `
    <div class="wheel-wrap">
      <div class="wheel" tabindex="0" role="listbox" aria-label="Tasks. Use the up and down arrows to turn the wheel, Enter to start.">
        <div class="wheel-track">${list.map(card).join('')}</div>
      </div>
      <div class="wheel-slot" aria-hidden="true"></div>
    </div>
    <div class="wheel-action">
      <div class="now" aria-live="polite"><strong id="now-title"></strong><span id="now-meta"></span></div>
      <button type="button" class="btn btn-primary" id="start"><span class="fill"></span>Start</button>
    </div>`
    : `<ul class="task-list">${list.map((t) => `<li style="--c:${DEPTS[t.dept].c}"><span class="dot"></span><span><strong>${esc(t.title)}</strong><span>${DEPTS[t.dept].name} · ${t.due} · +${t.credit} h</span></span><a class="btn" href="#/task/${t.id}">Start</a></li>`).join('')}</ul>`;
  return `
  <section class="wheel-page" id="view" tabindex="-1">
    <div class="page-head" style="margin:0">
      <div><p class="eyebrow">Your tasks</p><h1>Pick what’s next</h1></div>
      <div class="segmented" role="group" aria-label="Show tasks as">
        <button type="button" class="chip" data-view="wheel" aria-pressed="${view === 'wheel'}">Wheel</button>
        <button type="button" class="chip" data-view="list" aria-pressed="${view === 'list'}">List</button>
      </div>
    </div>
    <div class="wheel-tools">
      <div class="chips" role="group" aria-label="Filter by department">
        <button type="button" class="chip" data-f="all" aria-pressed="${filter === 'all'}">All</button>
        ${depts.map((d) => `<button type="button" class="chip" data-f="${d}" aria-pressed="${filter === d}"><span class="dot" style="color:${DEPTS[d].c}"></span>${DEPTS[d].name}</button>`).join('')}
      </div>
    </div>
    ${body}
  </section>`;
}
function bindTasks() {
  $$('[data-view]').forEach((b) => (b.onclick = () => { view = b.dataset.view; sfx('pop'); render(); }));
  $$('[data-f]').forEach((b) => (b.onclick = () => { filter = b.dataset.f; wheelIdx = 0; sfx('pop'); render(); }));
  const wheel = $('.wheel'); if (!wheel) return;
  const track = $('.wheel-track', wheel); const cards = $$('.wcard', wheel); const list = openTasks();
  const H = 120; const PITCH = 130;
  let current = -1; let raf = 0; let starting = false;
  const pad = () => { const p = Math.max(0, (wheel.clientHeight - H) / 2); track.style.paddingTop = track.style.paddingBottom = `${p}px`; };
  const update = () => {
    raf = 0;
    const mid = wheel.scrollTop + wheel.clientHeight / 2;
    const rm = reduced();
    cards.forEach((c) => {
      const d = (c.offsetTop + H / 2 - mid) / PITCH; const a = Math.min(Math.abs(d), 3);
      c.style.transform = rm ? `scale(${1 - a * 0.05})` : `perspective(760px) translateZ(${-a * 38}px) rotateX(${(-d * 17).toFixed(2)}deg)`;
      c.style.opacity = String(Math.max(0.12, 1 - a * 0.3));
    });
    const idx = Math.max(0, Math.min(cards.length - 1, Math.round(wheel.scrollTop / PITCH)));
    if (idx !== current) {
      if (current >= 0) { sfx('tick'); buzz(5); }
      cards[current]?.classList.remove('is-centered'); cards[current]?.setAttribute('aria-selected', 'false');
      current = idx; wheelIdx = idx;
      cards[idx].classList.add('is-centered'); cards[idx].setAttribute('aria-selected', 'true');
      wheel.setAttribute('aria-activedescendant', cards[idx].id);
      const t = list[idx];
      $('#now-title').textContent = t.title;
      $('#now-meta').textContent = `${DEPTS[t.dept].name} · ${t.due} · +${t.credit} h`;
    }
  };
  const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
  const to = (i) => wheel.scrollTo({ top: Math.max(0, Math.min(cards.length - 1, i)) * PITCH, behavior: reduced() ? 'auto' : 'smooth' });
  const start = () => {
    if (starting) return; starting = true;
    const btn = $('#start'); btn.classList.add('is-starting'); sfx('pop'); buzz(10);
    setTimeout(() => {
      cards.forEach((c) => (c.style.viewTransitionName = ''));
      cards[current].style.viewTransitionName = 'task-hero';
      cards[current].style.transform = 'none';
      go(`#/task/${list[current].id}`);
    }, reduced() ? 0 : 280);
  };
  pad();
  wheel.scrollTop = Math.min(wheelIdx, cards.length - 1) * PITCH;
  update();
  wheel.addEventListener('scroll', onScroll, { passive: true });
  const onResize = () => { pad(); update(); };
  addEventListener('resize', onResize);
  loops.push(() => { removeEventListener('resize', onResize); cancelAnimationFrame(raf); });
  cards.forEach((c, i) => (c.onclick = () => (i === current ? start() : to(i))));
  wheel.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); to(current + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); to(current - 1); }
    else if (e.key === 'Home') { e.preventDefault(); to(0); }
    else if (e.key === 'End') { e.preventDefault(); to(cards.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); }
  });
  $('#start').onclick = start;
}

// ---------------------------------------------------------------- task page
function taskView(id) {
  const t = TASKS.find((x) => x.id === id);
  if (!t) return `<div id="view" tabindex="-1" class="panel"><h1>That task isn’t here</h1><p class="hint">It may have been finished or moved.</p><a class="btn" href="#/tasks">Back to your tasks</a></div>`;
  const d = DEPTS[t.dept]; const ticks = state.steps[id] || []; const done = ticks.filter(Boolean).length;
  const sent = state.completed.some((c) => c.id === id);
  const C = 2 * Math.PI * 34;
  return `
  <article id="view" tabindex="-1" class="rise">
    <a class="btn btn-ghost" href="#/tasks" style="margin:-6px 0 10px -10px;border:0">${ICON.back}All tasks</a>
    <header class="task-hero" style="--c:${d.c};${d.on ? `--on:${d.on}` : ''}">
      <p class="eyebrow" style="color:inherit;opacity:.85"><a href="#/dept/${t.dept}" style="color:inherit">${d.name} workspace</a> · sample department</p>
      <h1>${esc(t.title)}</h1>
      <div class="pills"><span class="pill">${t.due}</span><span class="pill">${t.effort}</span><span class="pill">+${t.credit} h when approved</span></div>
      <svg class="ring" viewBox="0 0 84 84" role="img" aria-label="${done} of ${t.steps.length} steps done">
        <circle class="track" cx="42" cy="42" r="34"/><circle class="val" id="ring" cx="42" cy="42" r="34" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - done / t.steps.length)}"/>
        <text x="42" y="47" text-anchor="middle" id="ring-t">${done}/${t.steps.length}</text>
      </svg>
    </header>
    <div class="task-body">
      <section class="panel" aria-labelledby="steps-h" id="steps-panel">
        <h2 id="steps-h">Steps</h2>
        <ul class="steps">${t.steps.map((s, i) => `<li><label class="step"><input type="checkbox" data-i="${i}" ${ticks[i] ? 'checked' : ''} ${sent ? 'disabled' : ''}/><span class="box">${ICON.check}</span><span class="txt">${esc(s)}</span></label></li>`).join('')}</ul>
      </section>
      <aside class="panel actions" aria-labelledby="ready-h">
        <h2 id="ready-h">${sent ? 'Sent for review' : 'When you’re ready'}</h2>
        ${sent ? '<p class="hint">Your lead is reviewing this. It’s already on your shelf.</p><a class="btn" href="#/">Back home</a>' : `
        <a class="btn" href="#/focus?task=${t.id}">${ICON.focus}Focus on this, with music</a>
        <button type="button" class="btn btn-primary" id="submit">Send for review</button>
        <p class="hint" id="submit-hint">Your lead checks it. The hours are added once they approve.</p>`}
      </aside>
    </div>
  </article>`;
}
function bindTask(id) {
  const t = TASKS.find((x) => x.id === id); if (!t) return;
  const C = 2 * Math.PI * 34;
  const sync = () => {
    const ticks = state.steps[id] || []; const done = ticks.filter(Boolean).length;
    $('#ring').style.strokeDashoffset = String(C * (1 - done / t.steps.length));
    $('#ring-t').textContent = `${done}/${t.steps.length}`;
    $('.ring').setAttribute('aria-label', `${done} of ${t.steps.length} steps done`);
    return done;
  };
  $$('.step input').forEach((inp) => (inp.onchange = () => {
    const ticks = state.steps[id] || (state.steps[id] = []);
    ticks[Number(inp.dataset.i)] = inp.checked; save();
    sfx(inp.checked ? 'tick' : 'pop'); if (inp.checked) buzz(6);
    const n = sync(); const hint = $('#submit-hint');
    if (n === t.steps.length) { say('All steps done. You can send it for review.'); sfx('success'); if (hint) hint.textContent = 'All steps done. Send it whenever you’re ready.'; }
    else if (hint) hint.textContent = 'Your lead checks it. The hours are added once they approve.';
  }));
  const submit = $('#submit'); if (!submit) return;
  submit.onclick = () => {
    const done = (state.steps[id] || []).filter(Boolean).length;
    if (done < t.steps.length) {
      const left = t.steps.length - done;
      $('#submit-hint').textContent = `Tick off the ${left} remaining ${left === 1 ? 'step' : 'steps'} first.`;
      if (!reduced()) $('#steps-panel').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-4px)' }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
      say(`Tick off the ${left} remaining steps first.`);
      return;
    }
    burst(submit, getComputedStyle(document.documentElement).getPropertyValue(DEPTS[t.dept].c.slice(4, -1)) || '#e8b85c');
    sfx('success'); buzz(20);
    state.completed.push({ id, credit: t.credit }); state.flash = id; save();
    setTimeout(() => go('#/'), reduced() ? 0 : 520);
  };
}

// ---------------------------------------------------------------- onboarding: Your First Chapter
let ch = { page: 0, signed: false };
function chapterView() {
  ch = { page: 0, signed: false };
  const sw = BOOKMARKS.map((b) => `<button type="button" class="swatch" role="radio" aria-checked="${state.bookmark === b.id}" data-b="${b.id}" style="background:${b.c}">${b.name}</button>`).join('');
  const shelves = Object.entries(DEPTS).map(([id, d]) => `<button type="button" class="shelf-pick" data-s="${id}" aria-pressed="${state.shelves.includes(id)}" style="--c:${d.c}">${d.name}<small>${{ design: 'Posters, layouts, brand', outreach: 'Schools and communities', content: 'Stories and reels', drives: 'Collect and sort books', research: 'Learn what works', partnerships: 'Friends of Kitab' }[id]}</small></button>`).join('');
  const foot = (n, nextLabel = 'Turn the page') => `<div class="pno"><button type="button" class="btn" data-prev>Back</button><span>${n}</span><button type="button" class="btn btn-primary" data-next>${nextLabel}</button></div>`;
  const leaves = [
    `<div class="leaf cover"><div class="face">
      <img src="brand/emblem.png" alt="" width="110" height="110" />
      <p class="eyebrow" style="color:#c9d4da">Project Kitab</p>
      <h1>Your First Chapter</h1>
      <p>Every hand, a book. Five short pages, and you’re in.</p>
      <button type="button" class="btn btn-primary" data-next style="margin-top:10px">Open the book</button>
    </div><div class="back"></div></div>`,
    `<div class="leaf"><div class="face">
      <p class="eyebrow" style="color:#6b5d48">Page 1 · Your name</p>
      <h2>What should we call you?</h2>
      <p>Just your first name. It goes on your book’s spine.</p>
      <div class="field"><label for="nm">First name</label><input id="nm" autocomplete="given-name" maxlength="30" value="${esc(state.name)}" /></div>
      <p class="err" id="e1" role="alert"></p>
      ${foot('1 of 5')}
    </div><div class="back"></div></div>`,
    `<div class="leaf"><div class="face">
      <p class="eyebrow" style="color:#6b5d48">Page 2 · Your colour</p>
      <h2>Pick your bookmark</h2>
      <p>This colour follows you around the portal: your ribbon, your highlights, your book.</p>
      <div class="swatches" role="radiogroup" aria-label="Bookmark colour">${sw}</div>
      ${foot('2 of 5')}
    </div><div class="back"></div></div>`,
    `<div class="leaf"><div class="face">
      <p class="eyebrow" style="color:#6b5d48">Page 3 · Your shelves</p>
      <h2>Which shelves are you joining?</h2>
      <p>Choose up to three departments. Sample names for this prototype.</p>
      <div class="shelves">${shelves}</div>
      <p class="err" id="e3" role="alert"></p>
      ${foot('3 of 5')}
    </div><div class="back"></div></div>`,
    `<div class="leaf"><div class="face">
      <p class="eyebrow" style="color:#6b5d48">Page 4 · The Kitab promise</p>
      <h2>Three promises</h2>
      <ol class="promises">
        <li><b>1</b><span>I’ll show up kindly, for readers and for my team.</span></li>
        <li><b>2</b><span>I’ll protect the privacy of every child we work with.</span></li>
        <li><b>3</b><span>When I’m unsure, I’ll ask.</span></li>
      </ol>
      <div class="seal-wrap">
        <button type="button" class="seal" id="seal" aria-label="Sign the promise (press and hold)" aria-describedby="seal-hint">
          <svg class="prog" viewBox="0 0 108 108" aria-hidden="true"><circle cx="54" cy="54" r="51"/></svg>
          <span class="wax" aria-hidden="true">${esc(firstName()[0].toUpperCase())}</span>
          <span class="hold">Press and hold</span>
        </button>
        <p class="hint" id="seal-hint" style="color:#55656f">Hold the seal to sign. Keyboard: hold Space.</p>
      </div>
      <p class="err" id="e4" role="alert"></p>
      ${foot('4 of 5')}
    </div><div class="back"></div></div>`,
    `<div class="leaf"><div class="face">
      <p class="eyebrow" style="color:#6b5d48">Page 5 · Ready</p>
      <h2>Your chapter is ready</h2>
      <dl class="summary" id="summary"></dl>
      <p>Publishing puts your first book on your shelf. Your first task is waiting.</p>
      ${foot('5 of 5', 'Publish my chapter')}
    </div><div class="back"></div></div>`
  ];
  return `
  <main class="chapter" id="view" tabindex="-1" aria-label="Your First Chapter">
    <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;justify-content:center">
      <ol class="passport" aria-label="Kitab Passport stamps" style="list-style:none;margin:0;padding:0 0 18px">
        ${STAMPS.map((s, i) => `<li class="slot" data-slot="${i}" aria-label="${s.label}: not yet">${s.icon}<span class="lbl">${s.label}</span></li>`).join('')}
      </ol>
      ${state.onboarded ? '<a class="proto-pill" href="#/" style="display:inline-grid;place-items:center;text-decoration:none">Prototype: skip</a>' : ''}
    </div>
    <div class="book3d" id="book">
      <span class="ribbon-mark" aria-hidden="true"></span>
      ${leaves.join('')}
    </div>
  </main>`;
}
function bindChapter() {
  const leaves = $$('.leaf'); const N = leaves.length;
  const layout = (focus) => {
    leaves.forEach((l, i) => {
      l.classList.toggle('turned', i < ch.page);
      l.style.zIndex = String(i < ch.page ? i : N - i);
      l.inert = i !== ch.page;
    });
    if (focus) setTimeout(() => (leaves[ch.page].querySelector('input') || leaves[ch.page].querySelector('h2, h1')).focus?.({ preventScroll: true }), reduced() ? 0 : 420);
  };
  $$('.leaf h2, .leaf h1').forEach((h) => h.setAttribute('tabindex', '-1'));
  const stamp = (i) => {
    state.stamps = Math.max(state.stamps, i + 1); save();
    const s = $(`.slot[data-slot="${i}"]`);
    if (s.classList.contains('done')) return;
    s.setAttribute('aria-label', `${STAMPS[i].label}: stamped`);
    setTimeout(() => { s.classList.add('done', 'just'); sfx('thud'); buzz(12); }, reduced() ? 0 : 340);
  };
  const turn = (dir) => { ch.page = Math.max(0, Math.min(N - 1, ch.page + dir)); sfx('page'); layout(true); };
  const summary = () => {
    $('#summary').innerHTML = `
      <div><dt>Name</dt><dd>${esc(firstName())}</dd></div>
      <div><dt>Bookmark</dt><dd>${BOOKMARKS.find((b) => b.id === state.bookmark).name}</dd></div>
      <div><dt>Shelves</dt><dd>${state.shelves.map((s) => DEPTS[s].name).join(', ')}</dd></div>`;
  };
  const validators = [
    () => true,
    () => {
      const v = $('#nm').value.trim();
      if (!v) { $('#e1').textContent = 'Add your first name to continue.'; $('#nm').focus(); return false; }
      state.name = v; save(); $('#e1').textContent = ''; $('.wax').textContent = v[0].toUpperCase(); stamp(0); return true;
    },
    () => { stamp(1); return true; },
    () => {
      if (!state.shelves.length) { $('#e3').textContent = 'Choose at least one shelf.'; return false; }
      $('#e3').textContent = ''; stamp(2); return true;
    },
    () => {
      if (!ch.signed) { $('#e4').textContent = 'Press and hold the seal to sign the promise.'; $('#seal').focus(); return false; }
      $('#e4').textContent = ''; stamp(3); summary(); return true;
    },
    () => true
  ];
  $$('[data-next]').forEach((b) => (b.onclick = () => {
    if (ch.page === N - 1) return publish();
    if (validators[ch.page]()) turn(1);
  }));
  $$('[data-prev]').forEach((b) => (b.onclick = () => turn(-1)));
  $('#nm').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (validators[1]()) turn(1); } });

  $$('.swatch').forEach((b) => (b.onclick = () => {
    state.bookmark = b.dataset.b; save(); applyLook(); sfx('pop');
    $$('.swatch').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  }));
  $$('.shelf-pick').forEach((b) => (b.onclick = () => {
    const id = b.dataset.s; const on = state.shelves.includes(id);
    if (!on && state.shelves.length >= 3) { $('#e3').textContent = 'Three is the most for now. Untick one to swap.'; return; }
    state.shelves = on ? state.shelves.filter((x) => x !== id) : [...state.shelves, id]; save();
    b.setAttribute('aria-pressed', String(!on)); $('#e3').textContent = ''; sfx(on ? 'pop' : 'tick');
  }));

  // The seal: press and hold to sign. Letting go early springs it back (interruptible).
  const seal = $('#seal'); const ring = $('.prog circle', seal);
  let p = 0; let holding = false; let raf = 0; let last = 0;
  const stepSeal = (now) => {
    const dt = now - last; last = now;
    p = Math.max(0, Math.min(1, p + (holding ? dt / 900 : -dt / 360)));
    ring.style.strokeDashoffset = String(320 * (1 - p));
    if (p >= 1) {
      raf = 0; ch.signed = true; seal.classList.add('signed'); seal.setAttribute('aria-label', 'Signed'); sfx('thud'); buzz(25);
      $('#e4').textContent = ''; say('Signed. Thank you.'); return;
    }
    raf = p > 0 || holding ? requestAnimationFrame(stepSeal) : 0;
  };
  const begin = () => {
    if (ch.signed) return;
    holding = true;
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(stepSeal); }
  };
  const cancel = () => { holding = false; };
  loops.push(() => cancelAnimationFrame(raf));
  seal.addEventListener('pointerdown', (e) => { try { seal.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } begin(); });
  seal.addEventListener('pointerup', cancel); seal.addEventListener('pointercancel', cancel); seal.addEventListener('lostpointercapture', cancel);
  seal.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); begin(); } });
  seal.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') cancel(); });
  seal.addEventListener('contextmenu', (e) => e.preventDefault());

  function publish() {
    stamp(4);
    state.onboarded = true; state.flash = 'chapter'; save();
    sfx('page');
    $('#book').classList.add('closing');
    setTimeout(() => go('#/'), reduced() ? 0 : 560);
  }
  layout(false);
}

// ---------------------------------------------------------------- focus mode
function focusView(r) {
  const t = TASKS.find((x) => x.id === r.task);
  const C = 2 * Math.PI * 94;
  return `
  <section class="focus" id="view" tabindex="-1" aria-label="Focus mode">
    <canvas id="scene" aria-hidden="true"></canvas>
    <div class="focus-top">
      <a class="icon-btn" href="${t ? `#/task/${t.id}` : '#/'}" aria-label="Leave focus mode">${ICON.close}</a>
      <div class="chips" role="group" aria-label="Music mood">
        ${music.MOOD_LIST.map((m) => `<button type="button" class="chip" data-mood="${m.id}" aria-pressed="${state.mood === m.id}">${m.label}</button>`).join('')}
      </div>
      <span style="width:44px"></span>
    </div>
    <div class="focus-center">
      <p class="focus-task">${t ? `Focusing on: ${esc(t.title)}` : 'Free focus'}</p>
      <div class="dial">
        <div class="glow"></div>
        <svg viewBox="0 0 200 200" aria-hidden="true"><circle class="track" cx="100" cy="100" r="94"/><circle class="val" id="dial" cx="100" cy="100" r="94" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg>
        <span class="time" id="time" role="timer" aria-live="off">25:00</span>
        <span class="mood-name" id="mood-name"></span>
      </div>
    </div>
    <div class="focus-controls">
      <div class="chips" role="group" aria-label="Session length">
        ${[[25, '25 min'], [50, '50 min'], [0.5, 'Demo: 30 s']].map(([v, l]) => `<button type="button" class="chip" data-len="${v}" aria-pressed="${state.length === v}">${l}</button>`).join('')}
      </div>
      <button type="button" class="play" id="play" aria-label="Start session and music">${ICON.play}</button>
      <label class="vol">Volume <input type="range" id="vol" min="0" max="1" step="0.05" value="0.7" /></label>
      <p class="hint" style="color:#9fb0ba;text-align:center">The music is composed live in your browser as you listen. Nothing is downloaded.</p>
    </div>
  </section>`;
}
function bindFocus(r) {
  const C = 2 * Math.PI * 94;
  let total = state.length * 60; let remaining = total; let endAt = 0; let running = false; let tickT = null;
  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const draw = () => { $('#time').textContent = fmt(Math.ceil(remaining)); $('#dial').style.strokeDashoffset = String(C * (1 - remaining / total)); };
  const moodLabel = () => { $('#mood-name').textContent = music.MOOD_LIST.find((m) => m.id === state.mood).label; };
  music.setMood(state.mood); moodLabel(); draw();

  const playBtn = $('#play');
  const setBtn = () => { playBtn.innerHTML = running ? ICON.pause : ICON.play; playBtn.setAttribute('aria-label', running ? 'Pause session and music' : 'Start session and music'); };
  const finish = () => {
    running = false; clearInterval(tickT); music.pause(); music.chime(); buzz(30); setBtn();
    const span = total < 60 ? `${total} seconds` : `${Math.round(total / 60)} minutes`;
    const card = document.createElement('div'); card.className = 'done-card';
    card.innerHTML = `<div class="inner"><span class="seal-ico" style="width:72px;height:72px;border-radius:50%;display:grid;place-items:center;border:4px solid var(--accent);color:var(--accent);transform:rotate(-12deg)">${ICON.check}</span>
      <h2>Session complete</h2><p style="color:#c2ccd2">You focused for ${span}. Stretch, drink some water.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><a class="btn btn-primary" href="${r.task ? `#/task/${r.task}` : '#/'}">${r.task ? 'Back to the task' : 'Back home'}</a><button type="button" class="btn" id="again">Another session</button></div></div>`;
    $('.focus').append(card);
    $('.btn-primary', card).focus();
    $('#again', card).onclick = () => { card.remove(); remaining = total; draw(); };
    say('Session complete.');
  };
  const toggle = async () => {
    if (running) { running = false; clearInterval(tickT); remaining = Math.max(0, (endAt - Date.now()) / 1000); music.pause(); setBtn(); return; }
    if (remaining <= 0) remaining = total;
    running = true; endAt = Date.now() + remaining * 1000; setBtn();
    music.play().catch(() => { /* audio blocked: the timer still runs */ });
    tickT = setInterval(() => { remaining = Math.max(0, (endAt - Date.now()) / 1000); draw(); if (remaining <= 0) finish(); }, 250);
  };
  playBtn.onclick = toggle;
  $('#vol').oninput = (e) => music.setVolume(Number(e.target.value));
  $$('[data-mood]').forEach((b) => (b.onclick = () => {
    state.mood = b.dataset.mood; save(); music.setMood(state.mood); moodLabel();
    $$('[data-mood]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  $$('[data-len]').forEach((b) => (b.onclick = () => {
    state.length = Number(b.dataset.len); save(); total = state.length * 60; remaining = total;
    if (running) endAt = Date.now() + remaining * 1000;
    draw(); $$('[data-len]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  const onKey = (e) => {
    if (e.key === 'Escape') { location.hash = r.task ? `#/task/${r.task}` : '#/'; }
    if (e.key === ' ' && (e.target === document.body || e.target.id === 'view')) { e.preventDefault(); toggle(); }
  };
  addEventListener('keydown', onKey);

  // The scene behind the timer, one per mood. Light canvas work, paused when the tab is hidden.
  const c = $('#scene'); const g = c.getContext('2d'); let w = 0; let h = 0; let raf = 0; let d = 1;
  const size = () => { d = Math.min(1.5, devicePixelRatio || 1); w = c.width = innerWidth * d; h = c.height = innerHeight * d; };
  size(); addEventListener('resize', size);
  const motes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 2 + 0.6, v: Math.random() * 0.3 + 0.1, p: Math.random() * 6 }));
  const rain = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random(), v: Math.random() * 0.8 + 0.7, l: Math.random() * 18 + 10 }));
  const bokeh = Array.from({ length: 14 }, () => ({ x: Math.random(), y: 0.7 + Math.random() * 0.3, r: Math.random() * 40 + 20, c: Math.random() > 0.5 ? '255,190,120' : '120,200,255' }));
  const streaks = Array.from({ length: 40 }, () => ({ x: Math.random(), y: 0.35 + Math.random() * 0.5, v: Math.random() * 1.2 + 0.4, l: Math.random() * 160 + 40, c: Math.random() > 0.6 ? '88,210,192' : '255,190,110' }));
  let t0 = performance.now();
  const frame = (now) => {
    const dt = Math.min(50, now - t0) / 16.7; t0 = now; const amp = music.level();
    $('.dial')?.style.setProperty('--amp', String(1 + amp * 0.35));
    const m = state.mood;
    const bg = g.createLinearGradient(0, 0, 0, h);
    if (m === 'library') { bg.addColorStop(0, '#1b1208'); bg.addColorStop(1, '#050b12'); }
    else if (m === 'monsoon') { bg.addColorStop(0, '#0a1a28'); bg.addColorStop(1, '#04101a'); }
    else { bg.addColorStop(0, '#0d0820'); bg.addColorStop(1, '#170d2a'); }
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (m === 'library') {
      const lamp = g.createRadialGradient(w / 2, -h * 0.1, 10, w / 2, h * 0.2, h * 0.9);
      lamp.addColorStop(0, `rgba(255,200,120,${0.32 + amp * 0.1})`); lamp.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = lamp; g.fillRect(0, 0, w, h);
      for (const p of motes) {
        p.y -= p.v * 0.0006 * dt; p.x += Math.sin(now / 2000 + p.p) * 0.0002 * dt; if (p.y < 0) p.y = 1;
        g.fillStyle = `rgba(255,220,170,${0.25 + 0.25 * Math.sin(now / 900 + p.p)})`; g.beginPath(); g.arc(p.x * w, p.y * h, p.s * d, 0, 7); g.fill();
      }
    } else if (m === 'monsoon') {
      for (const b of bokeh) { const gr = g.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, b.r * d); gr.addColorStop(0, `rgba(${b.c},.18)`); gr.addColorStop(1, `rgba(${b.c},0)`); g.fillStyle = gr; g.fillRect(b.x * w - b.r * d, b.y * h - b.r * d, b.r * 2 * d, b.r * 2 * d); }
      g.strokeStyle = 'rgba(170,205,235,.32)'; g.lineWidth = 1.1 * d;
      for (const r2 of rain) { r2.y += r2.v * 0.014 * dt; if (r2.y > 1.05) { r2.y = -0.05; r2.x = Math.random(); } g.beginPath(); g.moveTo(r2.x * w, r2.y * h); g.lineTo(r2.x * w - 3 * d, r2.y * h + r2.l * d); g.stroke(); }
    } else {
      g.fillStyle = 'rgba(255,255,255,.04)'; g.fillRect(0, h * 0.82, w, 2 * d);
      for (const s of streaks) {
        s.x -= s.v * 0.004 * dt; if (s.x < -0.3) { s.x = 1.1; s.y = 0.35 + Math.random() * 0.5; }
        const gr = g.createLinearGradient(s.x * w, 0, s.x * w + s.l * d, 0); gr.addColorStop(0, `rgba(${s.c},.55)`); gr.addColorStop(1, `rgba(${s.c},0)`);
        g.fillStyle = gr; g.fillRect(s.x * w, s.y * h, s.l * d, 2 * d);
      }
    }
    if (!reduced() && !document.hidden) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  const onVis = () => { if (!document.hidden && !reduced()) { cancelAnimationFrame(raf); t0 = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener('visibilitychange', onVis);
  loops.push(() => {
    cancelAnimationFrame(raf); clearInterval(tickT); music.pause();
    removeEventListener('resize', size); removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVis);
  });
}

render();
