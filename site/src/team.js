/* Meet the team. Who is on it is decided in the member portal (docs/departments/meet-the-team.md): the database gives the
   public everyone in a seat who has a team photo, by full name and role, and nothing more. Each person is shown as a
   book on our shelf. Text is escaped here. */
import { C, im } from './pages.js';
import { esc } from './blog.js';

const ID = /^[\w-]{3,40}$/, FILE = /^[\w-]+\/[\w-]+\.(webp|png|jpe?g)$/i;
/* Photos are asked for by seat, because the file's own name has a member number in it. The ending changes with the photo. */
const mark = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(16).padStart(8, '0'); };
export const people = data => (Array.isArray(data?.people) ? data.people : []).filter(p => p && ID.test(p.id) && p.name && FILE.test(p.photoPath ?? '')).map(p => ({ id: p.id, name: String(p.name), title: String(p.title ?? ''), face: p.face, path: p.photoPath, photo: `/team/photo/${p.id}-${mark(p.photoPath)}` }));

/* Where to crop, the same way the portals do it (web/src/lib/faceFrame.ts): zoomed in a little, face in the middle. */
const within = (v, a, b) => Math.max(a, Math.min(b, v)), MIDDLE = .46;
export function frame(face) {
  const [x, y, size] = [face?.x, face?.y, face?.size].map(Number); if (!(size > 0) || !(x >= 0) || !(y >= 0)) return '';
  const toCentre = Math.max(.5 / Math.max(.01, Math.min(x, 1 - x)), MIDDLE / Math.max(.01, y), (1 - MIDDLE) / Math.max(.01, 1 - y)), zoom = within(Math.max(.36 / size, Math.min(toCentre, .52 / size)), 1, 2.4), seen = 1 / zoom, pc = v => (v * 100).toFixed(1) + '%';
  return ` style="width:${pc(zoom)};height:${pc(zoom)};left:${pc(-within(x - seen / 2, 0, 1 - seen) * zoom)};top:${pc(-within(y - seen * MIDDLE, 0, 1 - seen) * zoom)}"`;
}
const CLOTH = [C.mari, C.rani, C.pea, C.navy, ['#58bcd1', '#0b2234']];
/* A long surname gets smaller type rather than breaking in the middle: --l is the letters in the longest word. */
const longest = s => Math.min(40, Math.max(...s.split(/[\s-]+/).map(w => [...w].length)));

/* Which part of the team someone belongs to, read from their role: "Director of Content Writing" is Content Writing. Roles
   that name no department are the council's or the campaigns team's, as in the member portal (web/src/lib/team.ts). */
const COUNCIL = 'Executive Council', OF = /^((?:Co-|Deputy |Vice )?\w+) of (.+)$/i;
const belongs = t => { const [, , d] = t.split(', ')[0].match(OF) || []; return d ? d.replace(/ Division$/i, '') : /founder|trustee|chief|president|secretary|treasurer|chair/i.test(t) ? COUNCIL : /campaign|creative/i.test(t) ? 'Campaigns' : 'More of the team'; };
export function groups(all) { const m = new Map(); for (const p of all) { const g = belongs(p.title); m.has(g) || m.set(g, []); m.get(g).push(p); } return [...m].map(([name, people]) => ({ name, people })); }
/* Four books fill a shelf. A department keeps its people together, so departments that fill a shelf between them share one.
   What is left over goes last, and the visitor's own blank book takes the space beside it. */
export function shelves(list) {
  const left = [...list], out = [], over = []; while (left.length) { const g = left.shift(), n = g.people.length; if (g.name === COUNCIL || n > 3) { out.push([g]); continue; } const i = left.findIndex(o => o.name !== COUNCIL && o.people.length === 4 - n); if (i > -1) out.push([g, left.splice(i, 1)[0]]); else if (n === 3) out.push([g]); else over.push(g); }
  // Only ones, and at most one pair, are left by now. The pair goes first so that every shelf but the last comes out full.
  over.sort((a, b) => b.people.length - a.people.length); for (let row = [], n = 0; over.length;) { const g = over.shift(); row.push(g); n += g.people.length; if (n === 4 || !over.length) { out.push(row); row = []; n = 0; } } return out;
}
/* A department with a shelf to itself spreads out: 5 people stand as 2 and 3, 7 as 3 and 4. */
const spread = n => { const r = Math.ceil(n / 4), low = Math.floor(n / r); return Array.from({ length: r }, (_, i) => low + (i >= r - n % r ? 1 : 0)).flatMap(k => Array(k).fill(k)); };
const role = (p, g) => { const m = p.title.includes(', ') ? null : p.title.match(OF); return m && m[2].replace(/ Division$/i, '') === g ? m[1] : p.title; };
const book = (p, g, c, w) => `<li class="w${w}" style="--c:${CLOTH[c % 5][0]};--t:${CLOTH[c % 5][1]}"><div class="plate"><span aria-hidden="true">${esc([...p.name][0])}</span><img src="${p.photo}" alt=""${frame(p.face)} loading="lazy" decoding="async"></div><div><h4 style="--l:${longest(p.name)}">${esc(p.name)}</h4><p>${esc(role(p, g))}</p></div></li>`;
const YOU = n => `<div class="dept you" style="--s:${n}"><h3>You, next</h3><ul><li class="${n > 1 ? 'w2' : ''}"><a href="/get-involved"><b>Your name here</b><span>Join as a volunteer</span></a></li></ul></div>`;
function shelf(row, k, last, from) {
  const used = row.reduce((n, g) => n + g.people.length, 0), alone = row.length === 1 && used > 2, room = alone || used >= 4 ? 0 : 4 - used, own = alone && spread(used);
  return `<div class="row">${row.map((g, i) => `<div class="dept${own ? ' own' : ''}" style="--s:${own ? 4 : g.people.length}"><h3>${esc(g.name)}</h3><ul>${g.people.map((p, j) => book(p, g.name, g.name === COUNCIL ? j : from + i, own ? own[j] : 4)).join('')}</ul></div>`).join('')}${last && room ? YOU(room) : ''}</div>${last && !room ? `<div class="row">${YOU(4)}</div>` : ''}`;
}
const wall = all => { const rows = shelves(groups(all)); let c = 0; return rows.map((r, k) => { const h = shelf(r, k, k === rows.length - 1, c); c += r.length; return h; }).join(''); };
export const team = (all, down) => `<section class="form world s-shelf"><div class="pin"><div class="t t1"><h1 tabindex="-1">The people behind the books.</h1><p>Project Kitab is run by young people. Meet the ones who keep it moving.</p>${all.length ? '<div class="acts"><a class="btn" href="#team">Meet the team</a></div>' : ''}</div></div></section>`
  + (all.length ? `<section class="team cloth" id="team" style="--c:${C.ivory[0]};--t:${C.ivory[1]}"><h2>Meet the team</h2>${wall(all)}</section>`
    : `<section class="say cloth" id="team" style="--c:${C.ivory[0]};--t:${C.ivory[1]}"><p>${down ? 'The team list won’t open right now. Please try again in a few minutes.' : 'Our team’s photos are on their way.'}</p></section>`)
  + `<section class="after"><div class="ask"><h2>There’s space on the shelf for you</h2><div class="acts"><a class="btn" href="/get-involved">Volunteer</a><a class="btn line" href="/donate">Donate</a></div></div><a class="nextone" href="/who-we-are">${im('team', 'Volunteers and children in front of a painted banner')}<span><small>Next</small>Who we are</span></a></section>`;
