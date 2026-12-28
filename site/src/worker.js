/* The only part of the site that runs on a server (Cloudflare Pages, free plan): /blog, each portal blog, /team, their photos,
   and the sitemap. _routes.json sends everything else straight to the built files.
   It asks the portal's database with the public key, which can see published blogs and the public team list, and nothing else. Answers are kept
   for five minutes, and used for up to a day more if the database cannot be reached. */
import { SITE } from './assets.js';
import { isAddress, isPhoto, list, post, tales, together, BLOGS } from './blog.js';
import { people, team } from './team.js';
import { missing, resting, shell } from './shell.js';
import { PAGES } from './pages.js';

const FRESH = 300, KEEP = 86400, WAIT = 6000;
export const HEADERS = {
  'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': "default-src 'self'; script-src 'self' '" + SITE.bootHash + "'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'", ...(SITE.live ? {} : { 'x-robots-tag': 'noindex' })
};
const page = (html, status = 200, keep = 60, more = {}) => new Response(html, { status, headers: { ...HEADERS, 'cache-control': keep ? `public, max-age=${keep}` : 'no-store', ...more } });

/* One question to the database, through the cache. Returns { data, old } or throws when there is nothing to show. */
async function ask(name, args, ctx) {
  const cache = globalThis.caches?.default, key = `https://cache.invalid/${name}?${new URLSearchParams(args)}`, had = await cache?.match(key), kept = had && await had.json(), age = kept ? (Date.now() - kept.at) / 1000 : Infinity;
  if (age < FRESH) return { data: kept.data };
  try {
    if (!SITE.db) throw Error('No database address in this build');
    const r = await fetch(`${SITE.db}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: SITE.key, 'content-type': 'application/json', 'content-profile': 'api' }, body: JSON.stringify(args), signal: AbortSignal.timeout(WAIT) });
    if (!r.ok) throw Error(name + ' answered ' + r.status);
    const data = await r.json();
    if (cache) ctx.waitUntil(cache.put(key, new Response(JSON.stringify({ at: Date.now(), data }), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${FRESH + KEEP}` } })));
    return { data };
  } catch (e) { console.error(e.message); if (kept) return { data: kept.data, old: true }; throw e; }
}
/* The list never fails: without the database it still has the older stories. */
const all = async ctx => { try { const { data, old } = await ask('blog_list', {}, ctx); return { blogs: together(data), old }; } catch { return { blogs: together([]), old: true }; } };

/* Photos sit in a private bucket that answers only while a published blog uses them, so they are passed through here. */
async function photo(path) {
  return isPhoto(path) ? passed('blog-photos/' + path) : null;
}
async function passed(path) {
  if (!SITE.db) return null;
  const r = await fetch(`${SITE.db}/storage/v1/object/authenticated/${path}`, { headers: { apikey: SITE.key, authorization: 'Bearer ' + SITE.key }, signal: AbortSignal.timeout(WAIT) }).catch(() => null);
  const type = /^image\/(webp|png|jpeg)/.exec(r?.headers.get('content-type') || '')?.[0]; if (!r?.ok || !type) return null;
  return new Response(r.body, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': `public, max-age=${FRESH}` } });
}
/* A team photo, only while the person is on the public list. */
async function portrait(name, ctx) {
  const m = /^([\w-]{3,40}-[0-9a-f]{8})$/.exec(name); if (!m) return null;
  let got; try { got = await ask('team_for_volunteers', {}, ctx); } catch { return null; }
  const p = people(got.data).find(p => p.photo.endsWith('/' + m[1])); if (!p) return null;
  return passed('team-photos/' + p.path);
}
const xml = s => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const sitemap = blogs => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...Object.keys(PAGES).filter(p => !p.startsWith('/blog/')).map(p => [p]), ['/team'], ['/blog'], ...blogs.map(b => ['/blog/' + b.address, b.publishedAt])].map(([p, d]) => `<url><loc>${xml(SITE.origin + p)}</loc>${d ? `<lastmod>${xml(new Date(d).toISOString())}</lastmod>` : ''}</url>`).join('')}</urlset>\n`;

async function answer(request, env, ctx) {
  const path = new URL(request.url).pathname;
  if (path === '/sitemap.xml') { const { blogs } = await all(ctx); return page(sitemap(blogs), 200, FRESH, { 'content-type': 'application/xml; charset=utf-8' }); }
  if (path === '/team') {
    let got, down = false; try { got = await ask('team_for_volunteers', {}, ctx); } catch { down = true; }
    return page(shell({ title: 'Meet the team', about: 'The young people who run Project Kitab.', nav: '/team', scene: 'shelf' }, team(people(got?.data), down), '/team'), down ? 503 : 200, down ? 0 : 60, down ? { 'retry-after': '300' } : got.old ? { 'x-team': 'kept' } : {});
  }
  if (path.startsWith('/team/photo/')) return await portrait(path.slice(12), ctx) || new Response(null, { status: 404 });
  if (path !== '/blog' && !path.startsWith('/blog/')) return env.ASSETS.fetch(request);
  if (path !== '/' && path.endsWith('/')) return new Response(null, { status: 301, headers: { location: path.replace(/\/+$/, '') } });
  if (path === '/blog') { const { blogs, old } = await all(ctx); return page(shell({ title: 'Blog', about: 'Stories from our classrooms, football fields and communities, written by the people who show up.', nav: '/blog', scene: 'book' }, list(blogs), '/blog'), 200, 60, old ? { 'x-blogs': 'kept' } : {}); }
  if (path === '/blog/_latest') { const { blogs } = await all(ctx); return page(tales(blogs), 200, FRESH, { 'x-robots-tag': 'noindex' }); }
  if (path.startsWith('/blog/photo/')) return await photo(path.slice(12)) || new Response(null, { status: 404 });
  const address = path.slice(6);
  if (BLOGS.some(b => b.address === address)) return env.ASSETS.fetch(request);
  if (!isAddress(address)) return page(missing(), 404);
  let got; try { got = await ask('blog_page', { p_address: address }, ctx); } catch { return page(resting(), 503, 0, { 'retry-after': '300' }); }
  const b = got.data; if (!b) return page(missing(), 404);
  const { blogs } = await all(ctx);
  return page(shell({ title: b.title, about: b.summary, nav: '/blog', cover: isPhoto(b.cover) ? '/blog/photo/' + b.cover : null, article: b }, post(b, blogs), '/blog/' + b.address));
}
/* A test copy (build.mjs --private) answers only someone who has opened its private link, which leaves a cookie. */
const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
async function locked(request) {
  const u = new URL(request.url), key = u.searchParams.get('key'), had = (request.headers.get('cookie') || '').match(/(?:^|; )kitab-test=([\w-]+)/)?.[1];
  if (key && await hash(key) === SITE.gate) { u.searchParams.delete('key'); return new Response(null, { status: 302, headers: { location: u.pathname + u.search, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'set-cookie': `kitab-test=${key}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } }); }
  if (had && await hash(had) === SITE.gate) return null;
  return new Response('This is a private test page. Please open it with the full link you were given.', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
export default {
  async fetch(request, env, ctx) {
    if (SITE.gate) { const no = await locked(request); if (no) return no; }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
    let r; try { r = await answer(request, env, ctx); } catch (e) { console.error(e); r = page(resting(), 503, 0); }
    if (SITE.gate) { r = new Response(r.body, r); r.headers.set('cache-control', 'private, max-age=60'); }
    return request.method === 'HEAD' ? new Response(null, r) : r;
  }
};
