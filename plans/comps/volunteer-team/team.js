/* Meet the team on the volunteer portal: three designs. Every person here is made up. */
const [DESIGN = 'roll', VIEW = 'soon', OS = /iPhone|iPad|Mac/.test(navigator.userAgent) ? 'ios' : 'android', FRAMED] = location.hash.slice(1).split('/');
const P = (id, name, role, ask) => ({ id, name, role, ask, img: `people/${id}.svg` });
const GROUPS = [
  { name: 'Executive Council', people: [P('p1', 'Meera Sood', 'Managing Trustee', 'Why we started, and where we are going'), P('p2', 'Arjun Khanna', 'Executive Council', 'Partnerships and big decisions'), P('p3', 'Tara Bedi', 'Executive Council', 'How decisions get made')] },
  { name: 'Integrated Operations', people: [P('p4', 'Kabir Rao', 'Operations Director', 'Who is doing what, and by when'), P('p5', 'Ishita Menon', 'Integrated Operations', 'How a drive comes together')] },
  { name: 'Department leads', people: [P('p10', 'Aditya Jain', 'Volunteer Management lead', 'Joining, and your first drive'), P('p14', 'Asha Nair', 'Curriculum Development lead', 'What we read with children'), P('p11', 'Riya Sethi', 'Human Resources lead', 'Anything personal'), P('p6', 'Nikhil Gupta', 'Content Writing lead', 'Writing, and the newsletter'), P('p7', 'Sana Qureshi', 'Graphic Design lead', 'Posters and picture books'), P('p8', 'Rohan Verma', 'Social Media lead', 'Photos and reels from drives'), P('p9', 'Diya Kapoor', 'PR and Outreach lead', 'Bringing us to your school')] }
];
const ALL = GROUPS.flatMap((g) => g.people);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const EASE = 'cubic-bezier(.32,.72,0,1)';

const title = (sub) => `<header class="tmh"><h2>Meet the team</h2><p>${sub}</p></header>`;

/* ---------- 1. Ticket roll ---------- */
const stub = (p) => `<button type="button" class="tkt" data-p="${p.id}" aria-haspopup="dialog"><span class="tface"><img src="${p.img}" alt="" draggable="false"><b>${p.name}</b><small>${p.role}</small></span></button>`;
function openTicket(b) {
  const p = ALL.find((x) => x.id === b.dataset.p);
  const d = $(`<dialog class="big" aria-labelledby="bn"><div class="bt"><img src="${p.img}" alt=""><div class="bi"><h3 id="bn">${p.name}</h3><p class="r">${p.role}</p><div class="q"><span>Ask me about</span><p>${p.ask}</p></div><button type="button" class="x">Put it back</button></div></div></dialog>`);
  document.body.append(d); d.showModal();
  const box = d.firstElementChild, a = b.getBoundingClientRect(), z = box.getBoundingClientRect();
  const from = `translate(${a.left + a.width / 2 - z.left - z.width / 2}px,${a.top + a.height / 2 - z.top - z.height / 2}px) scale(${a.width / z.width})`;
  b.classList.add('gone');
  if (!calm) box.animate([{ transform: from, opacity: .3 }, { transform: 'rotate(-3deg)', opacity: 1, offset: .55 }, { transform: 'rotate(-1deg)' }], { duration: 520, easing: EASE });
  const close = () => { const end = () => { d.remove(); b.classList.remove('gone'); b.focus({ preventScroll: true }); }; if (calm) return end(); box.animate([{ transform: 'rotate(-1deg)' }, { transform: from, opacity: .4 }], { duration: 260, easing: EASE, fill: 'forwards' }).onfinish = end; };
  d.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.x')) close(); });
}
function dragScroll(el) {
  let x0 = null, s0 = 0, moved = false, v = 0, lx = 0;
  el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') return; x0 = lx = e.clientX; s0 = el.scrollLeft; moved = false; v = 0; });
  addEventListener('pointermove', (e) => { if (x0 === null) return; if (Math.abs(e.clientX - x0) > 5) moved = true; v = v * .6 + (lx - e.clientX) * .4; lx = e.clientX; el.scrollLeft = s0 + x0 - e.clientX; });
  addEventListener('pointerup', () => { if (x0 === null) return; x0 = null; if (calm) return; const go = () => { v *= .95; el.scrollLeft += v; if (Math.abs(v) > .4 && x0 === null) requestAnimationFrame(go); }; go(); });
  el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}
const roll = {
  soon: () => `${title('The people behind every drive. Tear off a ticket to meet them.')}<div class="roll" tabindex="0" role="group" aria-label="The team, scroll sideways">${GROUPS.map((g) => `<div class="tkt grp"><span class="tface"><b>${g.name}</b></span></div>${g.people.map(stub).join('')}`).join('')}</div>`,
  app: () => `<div class="scroll tmpage"><h1 class="big">Meet the team</h1><p class="sub">The people behind every drive. Pick a ticket to see what to ask them.</p>${GROUPS.map((g) => `<h2 class="lh">${g.name}</h2><div class="sheet-of">${g.people.map(stub).join('')}</div>`).join('')}</div>`,
  start: (r) => { r.addEventListener('click', (e) => { const b = e.target.closest('button.tkt'); if (b) openTicket(b); }); const s = r.querySelector('.roll'); if (s) dragScroll(s); }
};

/* ---------- 2. Photo wall ---------- */
const frame = (p, big) => `<button type="button" class="ph${big ? ' two' : ''}" aria-pressed="false" data-p="${p.id}"><img src="${p.img}" alt="" draggable="false"><span class="cap"><b>${p.name}</b><small>${p.role}</small></span><span class="ask"><small>Ask me about</small>${p.ask}<b>${p.name}</b></span></button>`;
const wall = {
  soon: () => `${title('The people behind every drive. Pick a face to see what to ask them.')}<div class="wall">${ALL.map((p, i) => frame(p, i === 0 || i === 5)).join('')}</div>`,
  app: () => `<aside class="side" aria-label="Meet the team"><h2>Meet the team</h2><div class="now"></div><div class="faces">${ALL.map((p) => `<button type="button" data-p="${p.id}" aria-label="${p.name}, ${p.role}"><img src="${p.img}" alt=""></button>`).join('')}</div></aside>`,
  start: (r) => {
    const now = r.querySelector('.now');
    if (now) {
      const show = (id) => { const p = ALL.find((x) => x.id === id); now.innerHTML = `<img src="${p.img}" alt=""><div><b>${p.name}</b><small>${p.role}</small><p><span>Ask me about</span>${p.ask}</p></div>`; if (!calm) now.animate([{ opacity: .2, transform: 'scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.23,1,.32,1)' }); r.querySelectorAll('.faces button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === id)); };
      r.addEventListener('click', (e) => { const b = e.target.closest('.faces button'); if (b) show(b.dataset.p); }); show('p10'); return;
    }
    r.addEventListener('click', (e) => { const b = e.target.closest('.ph'); if (!b) return; const on = b.getAttribute('aria-pressed') !== 'true'; r.querySelectorAll('.ph').forEach((x) => x.setAttribute('aria-pressed', x === b && on)); });
  }
};

/* ---------- 3. Bookshelf ---------- */
const INK = [['#e5573b', '#1d0b06'], ['#0b2234', '#fff'], ['#f5b800', '#0b2234'], ['#cfe9ef', '#0b2234'], ['#7d3b1f', '#fff'], ['#2f93a8', '#04212a'], ['#fdfcf7', '#0b2234']];
const book = (p, i) => { const [c, k] = INK[(i * 3 + 2) % 7]; return `<button type="button" class="bk" aria-pressed="false" data-p="${p.id}" style="--c:${c};--k:${k};--h:${[96, 86, 92, 100, 82, 94, 88][i % 7]}%"><span class="spine"><b>${p.name}</b></span><span class="cover"><img src="${p.img}" alt="" draggable="false"><b>${p.name}</b><small>${p.role}</small><em>Ask me about ${p.ask.charAt(0).toLowerCase() + p.ask.slice(1)}</em></span></button>`; };
const shelf = {
  soon: () => `${title('The people behind every drive. Pull out a book to meet them.')}<div class="shelf"><div class="books">${ALL.map(book).join('')}</div><i class="plank"></i></div>`,
  app: () => `<section class="shelf dock" aria-label="Meet the team"><h2>Meet the team</h2><div class="books">${ALL.map(book).join('')}</div><i class="plank"></i></section>`,
  start: (r) => { const pick = (b, look) => { r.querySelectorAll('.bk').forEach((x) => x.setAttribute('aria-pressed', x === b)); const s = r.querySelector('.books'); if (look) setTimeout(() => s.scrollTo({ left: b.offsetLeft - (s.clientWidth - b.offsetWidth) / 2, behavior: calm ? 'instant' : 'smooth' }), calm ? 0 : 200); }; r.addEventListener('click', (e) => { const b = e.target.closest('.bk'); if (b) pick(b, true); }); pick(r.querySelector('[data-p=p10]'), VIEW === 'soon'); dragScroll(r.querySelector('.books')); }
};
const D = { roll, wall, shelf }[DESIGN];

/* ---------- the Coming Soon page, as it is in the new version ---------- */
const STEPS = [['Join', 'Sign up with your Google account. Our team says hello and approves you.'], ['Choose', 'Pick a drive near you, on a day that suits you. Your place is held on a ticket like this one.'], ['Read', 'Get directions and a short briefing, then spend the day with children and books.'], ['Finish', 'Your hours are counted for you, and you can tell us how the day went.']];
function soonPage() {
  const s = $(`<div class="soon ${OS} d-${DESIGN}"><div class="soon-in"><header><img src="wordmark.png" alt="Project Kitab" width="157" height="44"><button type="button" class="soon-sign">${OS === 'ios' ? '<i class="shine"></i>' : ''}<span>Member sign in</span></button></header>
  <main><div class="soon-print"><div class="soon-slot"></div><div class="soon-feed"><div class="soon-out"><div class="soon-obj"><div class="soon-tk"><div class="soon-main"><i class="soon-shade"></i><div class="soon-face"><div class="soon-pic">${Soon.Art.reading()}</div><div class="soon-txt"><h1>Good for one reading drive</h1><div class="soon-holes">${STEPS.map((x) => `<button type="button"><span class="soon-hole"></span>${x[0]}</button>`).join('')}</div><p class="soon-what" aria-live="polite">Punch a hole to see how it will work.</p></div><i class="soon-grain"></i><i class="soon-light"></i></div></div>
  <div class="soon-stub"><i class="soon-shade"></i><div class="soon-face"><b>Coming soon</b><p>The Project Kitab Volunteer Portal opens here.</p><i class="soon-grain"></i><i class="soon-light"></i></div></div></div></div></div></div></div></main>
  <section class="team t-${DESIGN}">${D.soon()}</section><div class="soon-bits" aria-hidden="true"></div></div></div>`);
  document.body.append(s);
  const t = new Soon.Ticket(s); if (OS === 'ios') Soon.liveGlass(s.querySelector('.soon-sign'));
  const h = [...s.querySelectorAll('.soon-holes button')];
  const punch = (i) => { h.forEach((b, j) => b.setAttribute('aria-pressed', i === j)); if (!h[i].classList.contains('done')) { h[i].classList.add('done'); t.punch(h[i].firstElementChild); } s.querySelector('.soon-what').textContent = STEPS[i][1]; };
  h.forEach((b, i) => b.addEventListener('click', () => punch(i)));
  setTimeout(() => { if (!s.querySelector('.done')) punch(0); }, 2000);
  D.start(s.querySelector('.team'));
  // In the comparison page the small screens open at the team; scroll up for the ticket.
  if (FRAMED) { s.classList.add('framed'); s.scrollTop = s.querySelector('.team').offsetTop - (OS === 'ios' ? 60 : 24); }
}

/* ---------- the laptop portal: a copy of the real Today screen ---------- */
function portal() {
  document.body.append($(window.TODAY));
  const app = document.querySelector('.app'), tabs = app.querySelector('.tg'), pages = app.querySelector('.pages');
  document.querySelector('.preview-strip')?.remove();
  document.querySelector('.vol-host').className = `vol-host p-${DESIGN}`;
  if (DESIGN === 'roll') {
    const b = tabs.lastElementChild.cloneNode(true); b.removeAttribute('aria-current');
    b.querySelector('.ti').innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="position:relative" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c.6-3.4 2.900-5.200 6-5.200s5.400 1.800 6 5.200M15.500 5.600a3.200 3.200 0 0 1 0 5.800M17.500 14.200c2 .7 3.200 2.300 3.500 4.800"/></svg>';
    [...b.childNodes].at(-1).textContent = 'Team';
    if ([...b.children].at(-1) !== b.querySelector('.ti')) [...b.children].at(-1).textContent = 'Team';
    tabs.append(b);
    const team = $(`<section class="page teampage">${D.app()}</section>`); pages.append(team);
    const go = (on) => { [...tabs.children].forEach((x) => x.removeAttribute('aria-current')); (on ? b : tabs.firstElementChild).setAttribute('aria-current', 'page'); team.style.display = on ? '' : 'none'; };
    b.onclick = () => go(true); tabs.firstElementChild.onclick = () => go(false); go(true); D.start(team);
  } else { const n = $(D.app()); (DESIGN === 'wall' ? pages : app).append(n); D.start(n); }
}
VIEW === 'soon' ? soonPage() : portal();
