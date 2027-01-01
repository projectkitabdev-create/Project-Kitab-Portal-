import { inIndiaBox, type LatLng } from './places';

/**
 * The outreach tools on Partners (docs/departments/partner-register.md, "Outreach tools"). All of it
 * runs in the browser; only the map search leaves it, and that sends a point and what to look for.
 */

// ---- Messages ----------------------------------------------------------------

type Fill = { contact: string; partner: string; me: string };
/** None of these promises dates, volunteers or money: that needs the owning department's yes first. */
export const MESSAGES: { key: string; label: string; subject: string; text: (f: Fill) => string }[] = [
  { key: 'hello', label: 'First hello', subject: 'Reading sessions with Project Kitab',
    text: (f) => `Hello ${f.contact}, I’m ${f.me} from Project Kitab, a volunteer-run group that helps children enjoy reading. We would love to explore working with ${f.partner}. Could we speak for 10 minutes this week? Tell me a time that suits you.` },
  { key: 'meeting', label: 'Confirm a meeting', subject: 'Our meeting',
    text: (f) => `Hello ${f.contact}, this is ${f.me} from Project Kitab. I’m confirming our meeting on [day] at [time], at [place]. Please tell me if anything changes. Looking forward to it.` },
  { key: 'thanks', label: 'Thank you after meeting', subject: 'Thank you for your time',
    text: (f) => `Hello ${f.contact}, thank you for your time today. It was good to hear about ${f.partner}. As agreed, I will [next step] by [date]. ${f.me}, Project Kitab` },
  { key: 'nudge', label: 'Gentle reminder', subject: 'Following up',
    text: (f) => `Hello ${f.contact}, this is ${f.me} from Project Kitab. I’m following up on my last message about working with ${f.partner}. Is this a good time to talk, or should I try again later?` },
  { key: 'checkin', label: 'Monthly check-in', subject: 'How are things going?',
    text: (f) => `Hello ${f.contact}, this is ${f.me} from Project Kitab with our monthly check-in. How are things going at ${f.partner}? Is there anything we should change or do better?` }
];
/** Parts left for the sender to write: [day], [time], [next step]. */
export const unfilled = (text: string) => /\[[^\]]*\]/.test(text);

/** An Indian mobile, or any number written with its country code, as wa.me wants it. Null for landlines. */
export function whatsappNumber(phone: string | null): string | null {
  const raw = (phone ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (/^(\+|00)/.test(raw) && !/^(\+|00)\s*91/.test(raw)) { const n = digits.replace(/^00/, ''); return n.length >= 8 && n.length <= 15 ? n : null; }
  const local = digits.replace(/^(00)?91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : null;
}
export const whatsappUrl = (phone: string | null, text: string) => `https://wa.me/${whatsappNumber(phone) ?? ''}?text=${encodeURIComponent(text)}`;
export const mailUrl = (email: string, subject: string, text: string) => `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

// ---- Business cards ------------------------------------------------------------

export type Card = { name: string; role: string; org: string; phone: string; email: string };
const ORG = /\b(school|vidyalaya|vidya|mandir|trust|foundation|college|university|institute|academy|library|society|association|sangh|samiti|sanstha|ngo|centre|center|pvt|ltd|limited|llp|inc|company|media|news|times|council|department)\b/i;
const ROLE = /\b(principal|head|director|manager|coordinator|co-ordinator|founder|teacher|officer|president|secretary|trustee|editor|reporter|journalist|ceo|chair\w*|professor|lecturer|librarian|executive|lead|partner|consultant|warden|superintendent)\b/i;

/** Sorts the words read from a card into the form's fields. A person always checks them before saving. */
export function readCard(text: string): Card {
  const lines = text.split('\n').map((l) => l.replace(/[|_~*«»]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => l.length > 2);
  const email = text.replace(/\s*@\s*/g, '@').match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0].toLowerCase() ?? '';
  const numbers = lines.flatMap((l) => l.match(/(?:\+|\(|\b)[\d][\d ()-]{7,17}\d/g) ?? []).map((n) => n.trim().slice(0, 20));
  const phone = numbers.find((n) => whatsappNumber(n)) ?? numbers.find((n) => n.replace(/\D/g, '').length >= 8) ?? '';
  const words = lines.filter((l) => !/@|www\.|https?:|\d{3}/i.test(l));
  const org = words.find((l) => ORG.test(l)) ?? '';
  const role = words.find((l) => l !== org && ROLE.test(l)) ?? '';
  const name = words.find((l) => l !== org && l !== role && /^(?:(?:dr|mr|mrs|ms|prof|smt|shri)\.? )?\p{L}[\p{L}.'’-]*(?: \p{L}[\p{L}.'’-]*){1,3}$/iu.test(l)) ?? '';
  return { name: name.slice(0, 120), role: role.slice(0, 120), org: org.slice(0, 160), phone, email };
}

/** Reads a photo of a card on this device (Tesseract, Apache licence). The photo is never uploaded or kept.
    Its files are in /ocr (vite.config.ts), about 5 MB, downloaded only by someone who scans a card. */
export async function scanCard(photo: Blob): Promise<Card> {
  const { createWorker } = await import('tesseract.js');
  const bitmap = await createImageBitmap(photo);
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * scale); c.height = Math.round(bitmap.height * scale);
  c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let timer = 0;
  try {
    const read = (async () => {
      worker = await createWorker('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr/core.wasm.js', langPath: '/ocr', workerBlobURL: false, cacheMethod: 'none' });
      return readCard((await worker.recognize(c)).data.text);
    })();
    return await Promise.race([read, new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Error('CARD_SLOW')), 90_000); })]);
  } finally { clearTimeout(timer); void worker?.terminate(); }
}

// ---- Finding partners on the open map ------------------------------------------

export const LOOK_FOR: { key: string; label: string; kind: string; tags: string[] }[] = [
  { key: 'school', label: 'Schools', kind: 'school', tags: ['"amenity"~"^(school|kindergarten)$"'] },
  { key: 'library', label: 'Libraries', kind: 'community', tags: ['"amenity"="library"'] },
  { key: 'ngo', label: 'NGOs and community centres', kind: 'ngo', tags: ['"office"~"^(ngo|association|foundation|charity)$"', '"amenity"~"^(community_centre|social_centre|social_facility)$"'] },
  { key: 'college', label: 'Colleges', kind: 'college', tags: ['"amenity"~"^(college|university)$"'] }
];
export type Found = { id: string; name: string; kind: string; what: string; city: string; area: string; at: LatLng; km: number };

export function kmBetween([a, b]: LatLng, [c, d]: LatLng): number {
  const r = Math.PI / 180;
  const h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export const kmText = (km: number) => (km < 1 ? `${Math.max(50, Math.round(km * 20) * 50)} m` : `${km.toFixed(1)} km`);

/** What is around a point, nearest first, from OpenStreetMap's free search. Sends the point, never who asks. */
export async function findNearby(at: LatLng, km: number, keys: string[]): Promise<Found[]> {
  const around = `(around:${km * 1000},${at[0].toFixed(5)},${at[1].toFixed(5)})`;
  const parts = LOOK_FOR.filter((l) => keys.includes(l.key)).flatMap((l) => l.tags.map((t) => `nwr[${t}]["name"]${around};`));
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', body: new URLSearchParams({ data: `[out:json][timeout:25];(${parts.join('')});out tags center 300;` }), signal: AbortSignal.timeout(35_000)
  });
  if (!res.ok) throw new Error('MAP_BUSY');
  const { elements = [] } = await res.json() as { elements?: { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags: Record<string, string> }[] };
  return elements.flatMap((e): Found[] => {
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon, t = e.tags;
    if (lat === undefined || lng === undefined || !inIndiaBox(lat, lng)) return [];
    const type = t.amenity === 'library' ? LOOK_FOR[1] : /school|kindergarten/.test(t.amenity ?? '') ? LOOK_FOR[0] : /college|university/.test(t.amenity ?? '') ? LOOK_FOR[3] : LOOK_FOR[2];
    return [{ id: `${e.type}/${e.id}`, name: (t['name:en'] || t.name).slice(0, 160), kind: type.kind,
      what: (t.amenity ?? t.office ?? '').replaceAll('_', ' '), city: (t['addr:city'] ?? '').slice(0, 80),
      area: t['addr:suburb'] ?? t['addr:street'] ?? '', at: [lat, lng], km: kmBetween(at, [lat, lng]) }];
  }).sort((a, b) => a.km - b.km);
}
/** The same key as app.partner_key, to spot places already in the register. */
export const partnerKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const DIRECTORIES = [
  { label: 'UDISE+ (schools)', url: 'https://udiseplus.gov.in/' },
  { label: 'NGO Darpan (NGOs)', url: 'https://ngodarpan.gov.in/' }
];

// ---- A day of visits -------------------------------------------------------------

export const MAX_STOPS = 8;
/** The shortest order through every stop, in straight lines. Tries them all, so keep to MAX_STOPS. */
export function bestOrder<T extends { at: LatLng }>(stops: T[], from: LatLng | null): { stops: T[]; km: number } {
  let best = { stops, km: Infinity };
  const walk = (done: T[], left: T[], at: LatLng | null, km: number) => {
    if (km >= best.km) return;
    if (!left.length) { best = { stops: done, km }; return; }
    for (const s of left) walk([...done, s], left.filter((x) => x !== s), s.at, km + (at ? kmBetween(at, s.at) : 0));
  };
  walk([], stops, from, 0);
  return best;
}
export function routeUrl(stops: LatLng[], from: LatLng | null): string {
  const all = (from ? [from, ...stops] : stops).map((p) => p.join(','));
  const q = new URLSearchParams({ api: '1', destination: all[all.length - 1] });
  if (all.length > 1) q.set('origin', all[0]);
  if (all.length > 2) q.set('waypoints', all.slice(1, -1).join('|'));
  return `https://www.google.com/maps/dir/?${q}`;
}

// ---- News about us -----------------------------------------------------------------
// Links a person opens. The news sites' feeds forbid automatic use, so nothing is fetched for them.
export const NEWS_SEARCHES = [
  { label: 'Google News', url: 'https://news.google.com/search?q=%22Project%20Kitab%22&hl=en-IN&gl=IN&ceid=IN:en' },
  { label: 'Bing News', url: 'https://www.bing.com/news/search?q=%22Project+Kitab%22' }
];
