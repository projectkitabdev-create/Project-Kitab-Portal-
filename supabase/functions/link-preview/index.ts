// Supabase Edge Function "link-preview" (Deno): title, description and a small picture for the
// first link in a message (migration 20261217000300; spec docs/MESSAGING-2.md).
//
// The author's browser calls it after sending, with {"messageId": "MSG-…"} and their own sign-in.
//  1. api.link_preview_target, as that member, says which link (if any) and rate-limits them.
//  2. The page is fetched: https by name only, every address it resolves to must be public,
//     redirects are followed by hand and checked again, with a time and size limit.
//  3. The picture is shrunk to a JPEG of about 20 KB and saved with api.save_link_preview,
//     which only the service role may call.
// A site that changes its DNS answer between the check and the fetch could still slip through;
// what comes back is only ever a title, two lines of text and a re-encoded picture.
//
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase: no secrets to set.
// Deploy: npx.cmd supabase functions deploy link-preview

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { decode, Image } from 'https://deno.land/x/imagescript@1.2.17/mod.ts';
import { isPublicAddress, safeUrl } from './guard.ts';

const PORTAL_URL = (Deno.env.get('PORTAL_URL') ?? 'https://kitab-portal.projectkitabdev.workers.dev').replace(/\/+$/, '');
const HTML_MAX = 512 * 1024, IMAGE_MAX = 1536 * 1024, PIXELS_MAX = 16_000_000;

const cors = {
  'Access-Control-Allow-Origin': PORTAL_URL,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function addresses(host: string): Promise<string[]> {
  const out: string[] = [];
  for (const type of ['A', 'AAAA'] as const) {
    try { out.push(...await Deno.resolveDns(host, type)); }
    catch {
      // Not every Edge runtime resolves names itself; ask Cloudflare's resolver instead.
      try {
        const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
          { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(3000) });
        const body = await r.json() as { Answer?: { type: number; data: string }[] };
        out.push(...(body.Answer ?? []).filter((a) => a.type === (type === 'A' ? 1 : 28)).map((a) => a.data));
      } catch { /* no records of this type */ }
    }
  }
  return out;
}

async function fetchSafely(raw: string, accept: string, max: number): Promise<{ url: URL; type: string; bytes: Uint8Array } | null> {
  let url = safeUrl(raw);
  const signal = AbortSignal.timeout(7000);
  for (let hop = 0; url && hop < 4; hop++) {
    const ips = await addresses(url.hostname);
    if (ips.length === 0 || !ips.every(isPublicAddress)) return null;
    const res = await fetch(url, { redirect: 'manual', signal, headers: { accept, 'user-agent': 'KitabPortalLinkPreview/1.0' } });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location');
      await res.body?.cancel();
      url = next ? safeUrl(new URL(next, url).toString()) : null;
      continue;
    }
    if (!res.ok || !res.body) { await res.body?.cancel(); return null; }
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body) {
      parts.push(chunk); size += chunk.length;
      if (size > max) break;          // leaving the loop cancels the download
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.length; }
    return { url, type: (res.headers.get('content-type') ?? '').toLowerCase(), bytes };
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const clean = (s: string) => s
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  })
  .replace(/\s+/g, ' ').trim();

/** The content of the first <meta> named (or with property) one of these. */
function meta(html: string, ...names: string[]): string {
  const tags = html.match(/<meta\b[^>]{0,2000}>/gi) ?? [];
  for (const name of names) {
    for (const tag of tags) {
      const key = /\b(?:property|name)\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.toLowerCase();
      const value = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
      if (key === name && value) return clean(value[1] ?? value[2] ?? '');
    }
  }
  return '';
}

/** Width times height from a PNG or JPEG header, so a huge picture is refused before decoding. */
function pixels(b: Uint8Array): number {
  const view = new DataView(b.buffer);
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return view.getUint32(16) * view.getUint32(20);
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return view.getUint16(i + 5) * view.getUint16(i + 7);
      i += 2 + view.getUint16(i + 2);
    }
  }
  return Infinity;      // anything else (WebP, GIF, SVG) gets no thumbnail
}

async function thumbnail(src: string): Promise<string | null> {
  const got = await fetchSafely(src, 'image/jpeg,image/png', IMAGE_MAX);
  if (!got || got.bytes.length > IMAGE_MAX || pixels(got.bytes) > PIXELS_MAX) return null;
  const image = await decode(got.bytes);
  if (!(image instanceof Image)) return null;
  if (image.width > 240) image.resize(240, Image.RESIZE_AUTO);
  const jpeg = await image.encodeJPEG(65);
  if (jpeg.length > 30 * 1024) return null;
  return 'data:image/jpeg;base64,' + btoa(String.fromCharCode(...jpeg));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'method' });
  let messageId = '';
  try { messageId = String((await req.json())?.messageId ?? ''); } catch { /* handled below */ }
  if (!/^MSG-[A-Za-z0-9_-]{1,64}$/.test(messageId)) return json(400, { error: 'message' });

  const auth = { persistSession: false, autoRefreshToken: false };
  const base = Deno.env.get('SUPABASE_URL') ?? '';
  const member = createClient(base, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    auth, db: { schema: 'api' }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }
  });
  const { data: target, error } = await member.rpc('link_preview_target', { p_message: messageId });
  if (error) return json(403, { error: 'message' });
  const link = (target as { url: string | null }).url;
  if (!link) return json(200, { preview: false });

  try {
    const page = await fetchSafely(link, 'text/html', HTML_MAX);
    if (!page || !page.type.includes('text/html')) return json(200, { preview: false });
    const html = new TextDecoder().decode(page.bytes.subarray(0, HTML_MAX));
    const title = meta(html, 'og:title', 'twitter:title') || clean(/<title[^>]*>([^<]{0,500})/i.exec(html)?.[1] ?? '');
    if (!title) return json(200, { preview: false });
    const picture = meta(html, 'og:image', 'twitter:image');
    let image: string | null = null;
    if (picture) {
      try { image = await thumbnail(new URL(picture, page.url).toString()); } catch { /* a preview without a picture */ }
    }
    const service = createClient(base, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth, db: { schema: 'api' } });
    const saved = await service.rpc('save_link_preview', {
      p_message: messageId, p_url: link, p_title: title,
      p_description: meta(html, 'og:description', 'description'), p_image: image
    });
    return saved.error ? json(500, { error: 'save' }) : json(200, { preview: true });
  } catch {
    return json(200, { preview: false });
  }
});
