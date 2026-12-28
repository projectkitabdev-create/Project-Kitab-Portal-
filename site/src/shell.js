/* The document around every page: head, header, footer, and the pieces the page script needs. */
import { FILES, PHOTOS, SITE } from './assets.js';
import { MAIL } from './pages.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const icon = (d, n = 24) => `<svg width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const NAV = [['/who-we-are', 'Who we are'], ['/team', 'Team'], ['/#record', 'Our record'], ['/#initiatives', 'Initiatives'], ['/gallery', 'Gallery'], ['/blog', 'Blogs']];
const FOOT = [...NAV.slice(0, 4), ['/#cities', 'Cities'], ...NAV.slice(4), ['/get-involved', 'Volunteer'], ['/donate', 'Donate'], ['https://www.instagram.com/project.kitab/', 'Instagram'], ['https://www.linkedin.com/company/project-kitab1/', 'LinkedIn'], ['mailto:' + MAIL, MAIL]];
const a = (u, t, x = '') => `<a href="${u}"${x}>${t}</a>`;

/* page: { title, about, nav, scene, sky, home, cover, article }. `path` is null where the page has no address of its own (404). */
export function shell(page, body, path) {
  const title = page.title ? page.title + ' | Project Kitab' : 'Project Kitab: Har Haath Mein Kitab', url = SITE.origin + (path || '/'), cover = SITE.origin + (page.cover || FILES.share), about = page.about || 'A youth-led non-profit putting books in children’s hands, with an education that goes beyond the classroom.';
  const schema = page.article ? { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: page.title, description: about, image: cover, mainEntityOfPage: url, author: { '@type': page.article.by === 'Project Kitab' ? 'Organization' : 'Person', name: page.article.by }, publisher: { '@type': 'Organization', name: 'Project Kitab' }, ...(page.article.publishedAt ? { datePublished: page.article.publishedAt, dateModified: page.article.updatedAt || page.article.publishedAt } : {}) }
    : page.home ? { '@context': 'https://schema.org', '@type': 'NGO', name: 'Project Kitab', url: SITE.origin + '/', email: MAIL, sameAs: ['https://www.instagram.com/project.kitab/', 'https://www.linkedin.com/company/project-kitab1/'] } : null;
  return `<!doctype html>
<html lang="en-IN" class="flat"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(about)}">${path ? `<link rel="canonical" href="${esc(url)}">` : ''}${SITE.live && path ? '' : '<meta name="robots" content="noindex">'}
<meta property="og:site_name" content="Project Kitab"><meta property="og:type" content="${page.article ? 'article' : 'website'}"><meta property="og:title" content="${esc(page.title || 'Project Kitab')}"><meta property="og:description" content="${esc(about)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(cover)}"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0a6b80"><link rel="icon" href="${FILES.favicon}"><link rel="preload" href="${FILES.archivo}" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="${FILES.css}">${schema ? `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>` : ''}
<script>${SITE.boot}</script><script type="module" src="${FILES.js}"></script></head>
<body>
<a class="skip" href="#${page.home ? 'main' : 'inner'}">Skip to content</a>
<canvas id="gl" aria-hidden="true"></canvas>
<header class="head${page.scene || page.home || page.sky ? '' : ' solid'}"><a class="mark" href="/" aria-label="Project Kitab, home"></a>
  <nav id="nav" aria-label="Main">${NAV.map(([u, t]) => a(u, t, u === page.nav ? ' class="nav-on"' : '')).join('')}</nav>
  <button id="sound" aria-pressed="false" aria-label="Sound"><i aria-hidden="true"><b></b><b></b><b></b></i></button>
  <a class="btn line vol" href="/get-involved">Volunteer</a><a class="btn" href="/donate">Donate</a>
  <button class="menu" aria-label="Menu" aria-expanded="false" aria-controls="nav">${icon('M2 7h18M2 15h18', 22)}</button></header>
<main id="${page.home ? 'main' : 'inner'}" data-nav="${page.nav || ''}"${page.scene ? ` data-scene="${page.scene}"` : ''}${page.sky ? ' data-sky="1"' : ''}>
${body}
</main>
<footer><p class="deva" lang="hi">हर हाथ में किताब</p><div><nav aria-label="Footer">${FOOT.map(([u, t]) => a(u, t)).join('')}</nav><p>A more informed. A kinder. A brighter tomorrow.<br>© 2026 Project Kitab. All rights reserved.</p></div></footer>
<div id="hold" role="dialog" aria-label="Your book cover" tabindex="-1" hidden><img id="holdimg" alt="Your Project Kitab book cover"><p>Press and hold the picture, or right-click it, to save.</p><button class="btn">Close</button></div>
<dialog id="view" aria-label="Photo"><img alt=""><button class="spin prev" aria-label="Previous photo">${icon('M15 5l-7 7 7 7')}</button><button class="spin nxt" aria-label="Next photo">${icon('M9 5l7 7-7 7')}</button><button class="spin shut" aria-label="Close">${icon('M6 6l12 12M18 6L6 18')}</button></dialog>
</body></html>`;
}
const words = (h, t, acts) => `<section class="lost"><h1 tabindex="-1">${h}</h1><p>${t}</p><div class="acts">${acts}</div></section>`;
export const missing = () => shell({ title: 'Page not found' }, words('This page isn’t on the shelf.', 'It may have moved, or been taken down.', '<a class="btn" href="/">Go to the homepage</a><a class="btn line" href="/blog">Read our blogs</a>'), null);
export const resting = () => shell({ title: 'Blog not available', nav: '/blog' }, words('This blog won’t open right now.', 'It’s a problem on our side. Please try again in a few minutes.', '<a class="btn" href="/blog">All blogs</a>'), null);
