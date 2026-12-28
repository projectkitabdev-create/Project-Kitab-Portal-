import { rpc } from './data';
import { smallWebp } from './driveCover';
import { supabase } from './supabase';

/** The website blog (migration 20270125000100, docs/departments/website-blog.md). A blog's text is a list
    of plain blocks, never web code; this file turns them into an editable page and back. */

/** False until the new website, and its blog pages, are open. */
export const WEBSITE_HAS_BLOG = false;

export type Span = { x: string; b?: true; i?: true; a?: string };
export type TextKind = 'p' | 'h' | 's' | 'q' | 'ul' | 'ol';
export type Block = { t: TextKind; c: Span[] } | { t: 'img'; path: string; alt: string };
export type Source = { url: string; title: string };
export type Stage = 'draft' | 'review' | 'scheduled' | 'published' | 'taken_down';
export type NameShown = 'full' | 'first' | 'none';
export type BlogContent = {
  title: string; summary: string; slug: string; body: Block[]; coverPath: string | null; coverAlt: string;
  showsPeople: 'none' | 'adults' | 'children' | null; sources: Source[]; ownExperience: boolean; showSources: boolean;
};
export type Blog = BlogContent & {
  blogId: string; stage: Stage; rev: number; live: boolean; slugFixed: boolean; words: number; nameShown: NameShown; byline: string; writer: string; mine: boolean;
  updatedAt: string; publishAt: string | null; publishedAt: string | null; lastNote: string | null; lastNoteBy: string | null;
  consentAt: string | null; consentBy: string | null; consentNote: string | null;
  canEdit: boolean; canSend: boolean; canTakeBack: boolean; canPublish: boolean; canCorrect: boolean; canTakeDown: boolean; canDrop: boolean;
  history: { event: string; at: string; by: string | null; note: string | null }[];
};
export type BlogRow = {
  blogId: string; stage: Stage; live: boolean; title: string; summary: string; cover: string | null; words: number; writer: string; mine: boolean;
  updatedAt: string; sentAt: string | null; publishAt: string | null; publishedAt: string | null; corrected: boolean; sentBack: boolean; canDecide: boolean;
};
export type BlogDesk = { canWrite: boolean; isHead: boolean; blogs: BlogRow[] };

/* ---- small things ---- */
export const isLink = (v: string) => v.length <= 500 && /^https?:\/\/[^\s"'<>\\]+\.[^\s"'<>\\]+$/i.test(v.trim());
export const isSlug = (v: string) => v.length >= 3 && v.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v);
export const slugFrom = (title: string) => title.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '');
export const wordsIn = (body: Block[]) => body.reduce((n, b) => n + (b.t === 'img' ? 0 : (b.c.map((s) => s.x).join('').match(/\S+/g)?.length ?? 0)), 0);
export const photosIn = (body: Block[]) => body.filter((b): b is Extract<Block, { t: 'img' }> => b.t === 'img');

/** What still has to be done before a blog can go for review, in the order of the page. */
export function missing(c: BlogContent): string[] {
  const out: string[] = [];
  if (c.title.trim().length < 4) out.push('A title');
  if (c.summary.trim().length < 10) out.push('A summary of at least 10 characters');
  if (!isSlug(c.slug)) out.push('A web address');
  if (!c.coverPath) out.push('A cover photo');
  else if (c.coverAlt.trim().length < 3) out.push('A description of the cover photo');
  if (wordsIn(c.body) === 0) out.push('The blog itself');
  if (photosIn(c.body).some((p) => p.alt.trim().length < 3)) out.push('A description of every photo in the text');
  if (!c.showsPeople) out.push('Who the photos show');
  if (!c.ownExperience && !c.sources.some((s) => isLink(s.url))) out.push('A source, or “from my own experience”');
  return out;
}

/** What is sent to the server: half-typed links and addresses wait until they are whole. */
export const toSave = (c: BlogContent): BlogContent => ({
  ...c, slug: isSlug(c.slug) ? c.slug : '', sources: c.sources.filter((s) => isLink(s.url)).map((s) => ({ url: s.url.trim(), title: s.title.trim() }))
});

/* ---- blocks to an editable page ---- */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const TAG: Record<TextKind, string> = { p: 'p', h: 'h2', s: 'h3', q: 'blockquote', ul: 'li', ol: 'li' };
const spanHtml = (s: Span) => {
  let h = esc(s.x);
  if (s.i) h = `<i>${h}</i>`;
  if (s.b) h = `<b>${h}</b>`;
  return s.a ? `<a href="${esc(s.a)}">${h}</a>` : h;
};
export const figureHtml = (path: string, url: string | null) => `<figure data-path="${esc(path)}" contenteditable="false"><img alt=""${url ? ` src="${esc(url)}"` : ''}></figure>`;
export function toHtml(body: Block[]): string {
  let out = '';
  let list: 'ul' | 'ol' | null = null;
  for (const b of body) {
    const want = b.t === 'ul' || b.t === 'ol' ? b.t : null;
    if (list !== want) { if (list) out += `</${list}>`; if (want) out += `<${want}>`; list = want; }
    out += b.t === 'img' ? figureHtml(b.path, photoUrl(b.path)) : `<${TAG[b.t]}>${b.c.map(spanHtml).join('')}</${TAG[b.t]}>`;
  }
  return out + (list ? `</${list}>` : '') || '<p><br></p>';
}

/* ---- a page, or anything pasted from Google Docs or Word, back to blocks ---- */
const KIND: Record<string, TextKind> = { H1: 'h', H2: 'h', H3: 's', H4: 's', H5: 's', H6: 's', BLOCKQUOTE: 'q' };
const BREAKS = /^(P|DIV|H[1-6]|BLOCKQUOTE|LI|UL|OL|SECTION|ARTICLE|MAIN|HEADER|FOOTER|TABLE|TBODY|THEAD|TR|TD|TH|PRE|HR|FIGURE)$/;
const SKIP = /^(STYLE|SCRIPT|META|TITLE|LINK|HEAD|NOSCRIPT|TEMPLATE|IFRAME|OBJECT|SVG|BUTTON)$/;
type Look = { b: boolean; i: boolean; a?: string };

const linkOf = (el: Element): string | undefined => {
  let href = el.getAttribute('href') ?? '';
  // Google Docs sends links through its own address.
  try { const u = new URL(href); if (/(^|\.)google\.com$/.test(u.hostname) && u.pathname === '/url') href = u.searchParams.get('q') ?? href; } catch { /* not a whole address */ }
  return isLink(href) ? href.trim() : undefined;
};

/** `altOf` gives the description kept for a photo; photos not from this blog are left out and counted. */
export function readBlocks(root: Node, altOf: (path: string) => string | null): { body: Block[]; skipped: number } {
  const body: Block[] = [];
  let skipped = 0;
  let line: Span[] = [];
  const end = (kind: TextKind) => {
    const c: Span[] = [];
    for (const s of line) {
      const last = c[c.length - 1];
      const x = last ? (last.x.endsWith(' ') ? s.x.replace(/^ +/, '') : s.x) : s.x.replace(/^ +/, '');
      if (!x) continue;
      if (last && last.b === s.b && last.i === s.i && last.a === s.a) last.x += x; else c.push({ ...s, x });
    }
    const tail = c[c.length - 1];
    if (tail) { tail.x = tail.x.replace(/ +$/, ''); if (!tail.x) c.pop(); }
    if (c.some((s) => /\S/.test(s.x))) body.push({ t: kind, c });
    line = [];
  };
  const visit = (node: Node, look: Look, kind: TextKind) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const x = (node.textContent ?? '').replace(/[\s\u200b]+/g, ' ');
      if (x) line.push({ x, ...(look.b && kind !== 'h' && kind !== 's' ? { b: true as const } : {}), ...(look.i ? { i: true as const } : {}), ...(look.a ? { a: look.a } : {}) });
      return;
    }
    if (!(node instanceof Element) && node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (SKIP.test(tag)) return;
    if (tag === 'BR') { end(kind); return; }
    if (tag === 'IMG' || tag === 'FIGURE') {
      end(kind);
      const path = el.getAttribute('data-path');
      const alt = path ? altOf(path) : null;
      if (path && alt !== null) { if (!photosIn(body).some((p) => p.path === path)) body.push({ t: 'img', path, alt }); } else skipped++;
      return;
    }
    const next: Look = { ...look };
    if (tag === 'B' || tag === 'STRONG') next.b = true;
    if (tag === 'I' || tag === 'EM') next.i = true;
    if (tag === 'A') next.a = linkOf(el);
    const weight = el.style?.fontWeight;
    if (weight) next.b = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
    if (el.style?.fontStyle) next.i = el.style.fontStyle === 'italic';
    const breaks = BREAKS.test(tag);
    const own: TextKind = KIND[tag] ?? (tag === 'LI' ? (el.closest('ol,ul')?.tagName === 'OL' ? 'ol' : 'ul') : kind);
    if (breaks) end(kind);
    el.childNodes.forEach((n) => visit(n, next, own));
    if (breaks) end(own);
  };
  root.childNodes.forEach((n) => visit(n, { b: false, i: false }, 'p'));
  end('p');
  return { body, skipped };
}

export function readPasted(data: DataTransfer, altOf: (path: string) => string | null): { html: string; skipped: number } {
  const html = data.getData('text/html');
  // An inert document: nothing in it runs or loads.
  const read = html ? readBlocks(new DOMParser().parseFromString(html, 'text/html').body, altOf)
    : { skipped: 0, body: data.getData('text/plain').split(/\r?\n/).filter((l) => l.trim()).map((l): Block => ({ t: 'p', c: [{ x: l.trim() }] })) };
  const only = read.body.length === 1 ? read.body[0] : null;
  return { skipped: read.skipped, html: !read.body.length ? '' : only && only.t === 'p' ? only.c.map(spanHtml).join('') : toHtml(read.body) };
}

/* ---- photos ---- */
const BUCKET = 'blog-photos';
const LASTS = 3600;
const links = new Map<string, { url: string; at: number }>();
export const photoUrl = (path: string | null | undefined): string | null => (path && links.get(path)?.url) || null;

/** Gets links for these photos. True when there is something new to show. */
export async function loadPhotos(paths: (string | null | undefined)[]): Promise<boolean> {
  const due = [...new Set(paths.filter((p): p is string => !!p))].filter((p) => Date.now() - (links.get(p)?.at ?? 0) > (LASTS - 600) * 1000);
  if (!due.length) return false;
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(due, LASTS);
  (data ?? []).forEach((s, i) => { if (s.signedUrl) links.set(due[i], { url: s.signedUrl, at: Date.now() }); });
  return due.some((p) => links.has(p));
}

/** Shrinks a photo in this browser, whole and never cropped, then uploads it to the blog's own folder. */
export async function uploadPhoto(blogId: string, file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('PHOTO_TYPE_INVALID');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('PHOTO_UNREADABLE'); }
  const fit = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * fit));
  canvas.height = Math.max(1, Math.round(bitmap.height * fit));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PHOTO_UNREADABLE');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const photo = await smallWebp(canvas, 200 * 1024, 400 * 1024);
  const path = `${blogId}/${crypto.randomUUID()}.webp`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, photo, { contentType: 'image/webp', upsert: false, cacheControl: '31536000' });
  if (error) throw new Error('PHOTO_UPLOAD_FAILED');
  links.set(path, { url: URL.createObjectURL(photo), at: Date.now() });
  return path;
}

/** Sends a blog for review, then deletes the uploads it ended up not using. */
export async function sendBlog(blogId: string, rev: number, wroteIt: boolean, peopleAgreed: boolean): Promise<void> {
  const { unused } = await rpc<{ unused?: string[] }>('blog_send', { p_blog_id: blogId, p_rev: rev, p_wrote_it: wroteIt, p_people_agreed: peopleAgreed });
  if (unused?.length) await supabase.storage.from(BUCKET).remove(unused).catch(() => undefined);
}

/* ---- times, always India's ---- */
export const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
export const istInput = (at: Date) => new Date(at.getTime() + 5.5 * 3600_000).toISOString().slice(0, 16);
export const fromIst = (value: string) => new Date(`${value}:00+05:30`).toISOString();
