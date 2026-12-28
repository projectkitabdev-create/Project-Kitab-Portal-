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
const book = (p, i) => `<li style="--c:${CLOTH[i % 5][0]};--t:${CLOTH[i % 5][1]}"><div class="plate"><span aria-hidden="true">${esc([...p.name][0])}</span><img src="${p.photo}" alt=""${frame(p.face)} loading="lazy" decoding="async"></div><h3 style="--l:${longest(p.name)}">${esc(p.name)}</h3><p>${esc(p.title)}</p></li>`;
/* As many to a row as leaves the last row fullest. */
const across = n => n < 4 ? n : [5, 4].reduce((a, c) => (c - n % c) % c < (a - n % a) % a ? c : a);
export const team = (all, down) => `<section class="form world s-shelf"><div class="pin"><div class="t t1"><h1 tabindex="-1">The people behind the books.</h1><p>Project Kitab is run by young people. Meet the ones who keep it moving.</p>${all.length ? '<div class="acts"><a class="btn" href="#team">Meet the team</a></div>' : ''}</div></div></section>`
  + (all.length ? `<section class="team cloth" id="team" style="--c:${C.ivory[0]};--t:${C.ivory[1]}"><h2>Meet the team</h2><ul style="--n:${across(all.length)}">${all.map(book).join('')}</ul></section>`
    : `<section class="say cloth" id="team" style="--c:${C.ivory[0]};--t:${C.ivory[1]}"><p>${down ? 'The team list won’t open right now. Please try again in a few minutes.' : 'Our team’s photos are on their way.'}</p></section>`)
  + `<section class="after"><div class="ask"><h2>There’s space on the shelf for you</h2><div class="acts"><a class="btn" href="/get-involved">Volunteer</a><a class="btn line" href="/donate">Donate</a></div></div><a class="nextone" href="/who-we-are">${im('team', 'Volunteers and children in front of a painted banner')}<span><small>Next</small>Who we are</span></a></section>`;
