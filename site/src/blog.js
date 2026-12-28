/* The blog: the list, and one design for every blog written in the portal. Used by the build for the two older
   stories, and by the server (worker.js) for everything that comes from the portal's database.
   Entries have the shape of api.blog_list() and api.blog_page(address). Text comes as plain blocks and is escaped
   here; nothing a writer types can run as code. */
import { img } from './assets.js';
import { C, im, mailto } from './pages.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const link = u => /^https?:\/\//i.test(u) ? esc(u) : '#';
const PHOTO = /^BLG-[A-Z0-9]+\/[0-9a-f-]{36}\.webp$/i;
export const isPhoto = p => PHOTO.test(p ?? '');
export const isAddress = a => a.length >= 3 && a.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(a);
// A blog's own photos come through this site (worker.js); the older stories use the site's pictures.
const shot = (p, alt) => isPhoto(p) ? `<img src="/blog/photo/${esc(p)}" alt="${esc(alt)}" loading="lazy">` : '';
const pic = b => `<figure>${b.own ? img(b.cover, b.coverAlt) : shot(b.cover, b.coverAlt)}</figure>`;

const day = d => d ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(d)) : '';
const about = b => [`By ${esc(b.by)}`, day(b.publishedAt), `${Math.max(1, Math.round((b.words || 0) / 200))} min read`].filter(Boolean).map(x => `<span>${x}</span>`).join('');
const spans = c => (c || []).map(s => { let h = esc(s.x); if (s.i) h = `<em>${h}</em>`; if (s.b) h = `<strong>${h}</strong>`; return s.a ? `<a href="${link(s.a)}" target="_blank" rel="noopener noreferrer">${h}</a>` : h; }).join('');
const TAGS = { p: 'p', h: 'h2', s: 'h3', q: 'blockquote' };
export function blocks(body) {
  let out = '', list = '';
  for (const b of body || []) {
    const want = b.t === 'ul' || b.t === 'ol' ? b.t : '';
    if (list !== want) out += (list ? `</${list}>` : '') + (want ? `<${want}>` : '');
    list = want; const tag = TAGS[b.t] || 'p';
    out += b.t === 'img' ? `<figure>${shot(b.path, b.alt)}</figure>` : want ? `<li>${spans(b.c)}</li>` : `<${tag}>${spans(b.c)}</${tag}>`;
  }
  return out + (list ? `</${list}>` : '');
}

/* The two stories from the first site. They keep the pages designed for them (pages.js). */
export const BLOGS = [
  { own: 1, address: 'why-play-is-not-a-waste-of-time', title: 'Why play is not a waste of time', summary: 'It’s a summer evening, the sky is coloured with an orange hue making even the dust outside seem golden.', cover: 'row', coverAlt: 'A row of smiling girls, one making a peace sign', by: 'Project Kitab', words: 280, publishedAt: null },
  { own: 1, address: 'when-language-becomes-a-barrier-to-learning', title: 'When language becomes a barrier to learning', summary: 'For many students, the language spoken at school is different from the one they speak at home.', cover: 'class1', coverAlt: 'Students at wooden desks while a teacher writes on the board', by: 'Project Kitab', words: 283, publishedAt: null }];
/* Newest first from the portal, then the older two. If one of them is ever published from the portal too, it shows once. */
export const together = rows => [...(rows || []).filter(r => r && isAddress(r.address || '') && !BLOGS.some(b => b.address === r.address)), ...BLOGS];

const PER = 9;
const row = b => `<li><a href="/blog/${esc(b.address)}">${pic(b)}<div><h3>${esc(b.title)}</h3><p>${esc(b.summary)}</p><p class="by">${about(b)}</p></div></a></li>`;
const long = t => t.length > 48 ? ' class="long"' : '';
const idea = back => `<div class="ask"><h2>Have a story to tell?</h2><p>Volunteers, students and partners write for Project Kitab. Bring your idea and we’ll build from there.</p><div class="acts"><a class="btn" href="${mailto('I have a story to tell')}">Email us your idea</a>${back ? '<a class="btn line" href="/blog">All blogs</a>' : ''}</div></div>`;

export const tales = all => all.slice(0, 2).map(b => `<a href="/blog/${esc(b.address)}">${pic(b)}<div><h3>${esc(b.title)}</h3><p>${esc(b.summary)}</p></div></a>`).join('');
/* What to read after `address`: the next one down the list, going round to the newest. */
export const story = (address, all = BLOGS) => { const i = all.findIndex(b => b.address === address), n = all[(i + 1) % all.length]; return `<section class="after story-after">${idea(1)}${n && n.address !== address ? `<a class="nextone" href="/blog/${esc(n.address)}">${pic(n)}<span><small>Read next</small>${esc(n.title)}</span></a>` : ''}</section>`; };
export const post = (b, all) => `<article class="story day post"><header><h1 tabindex="-1"${long(b.title)}>${esc(b.title)}</h1><div><p class="lead">${esc(b.summary)}</p><p class="by">${about(b)}</p></div></header>${pic(b).replace('<figure>', '<figure class="cover">').replace(' loading="lazy"', '')}<div class="read">${blocks(b.body)}${b.sources?.length ? `<section class="from"><h2>Sources</h2><ul>${b.sources.map(s => `<li><a href="${link(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a></li>`).join('')}</ul></section>` : ''}</div></article>` + story(b.address, all);
/* Older blogs are in the page from the start, folded away, so they can be found without a script or another request. */
export const list = ([n, ...rest]) => `<section class="form world s-book"><div class="pin"><div class="t t1"><h1 tabindex="-1">Written by the people who show up.</h1><p>Stories from our classrooms, football fields and communities.</p><div class="acts"><a class="btn" href="#newest">Start reading</a></div></div></div></section>`
  + `<section class="split cloth newest" id="newest" style="--c:${C.mari[0]};--t:${C.mari[1]}"><div class="txt"><h2${long(n.title)}>${esc(n.title)}</h2><p>${esc(n.summary)}</p><p class="by">${about(n)}</p><a class="btn" href="/blog/${esc(n.address)}">Read this blog</a></div>${pic(n)}</section>`
  + (rest.length ? `<section class="blogs cloth" style="--c:${C.ivory[0]};--t:${C.ivory[1]}"><h2>More to read</h2><ul>${rest.slice(0, PER).map(row).join('')}</ul>${rest.length > PER ? `<details class="older"><summary class="btn">Show older blogs</summary><ul>${rest.slice(PER).map(row).join('')}</ul></details>` : ''}</section>` : '')
  + `<section class="after">${idea()}<a class="nextone" href="/gallery">${im('holi', 'Volunteers and children covered in Holi colours')}<span><small>Next</small>Gallery</span></a></section>`;
