import { rpc } from './data';
import { isNetworkFailure, readSaved, saveRead } from './offline';
import { supabase } from './supabase';

/** A drive's thumbnail photo (migration 20270117000100): cropped to 3:2 and made a small WebP in
    this browser, then kept in the private bucket "drive-covers", in the drive's own folder. */
const BUCKET = 'drive-covers';
const WIDTH = 1200;   // sharp across a phone's whole screen
const TARGET = 160 * 1024;
const MAX = 400 * 1024;

/* ---- showing ---- */
const DAY = 86_400_000;
const KEEP = 6 * DAY;   // links last 7 days; the same link lets the browser reuse the picture it has
type Links = Record<string, { url: string; at: number }>;
let links: Links = {};
let read = false;

export const coverUrl = (path: string | null | undefined): string | null => (path && links[path]?.url) || null;

/** Gets links for these photos. True when there is something new to show. */
export async function loadCovers(paths: (string | null | undefined)[]): Promise<boolean> {
  const want = [...new Set(paths.filter((p): p is string => !!p))];
  if (!want.length) return false;
  const before = want.map(coverUrl).join();
  if (!read) { read = true; links = { ...(await readSaved<Links>('drive-covers'))?.data, ...links }; }
  const due = want.filter((p) => !links[p] || Date.now() - links[p].at > KEEP);
  if (due.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(due, 7 * 24 * 3600);
    (data ?? []).forEach((s, i) => { if (s.signedUrl) links[due[i]] = { url: s.signedUrl, at: Date.now() }; });
    links = Object.fromEntries(Object.entries(links).filter(([, l]) => Date.now() - l.at < 7 * DAY));
    void saveRead('drive-covers', links);
  }
  return want.map(coverUrl).join() !== before;
}

/* ---- adding ---- */
function encodeHere(picture: ImageData, quality: number, worker: Worker): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('PHOTO_COMPRESS_FAILED'));
    worker.onerror = fail;
    worker.onmessage = (e: MessageEvent<{ bytes?: ArrayBuffer }>) => (e.data.bytes ? resolve(new Blob([e.data.bytes], { type: 'image/webp' })) : fail());
    worker.postMessage({ picture, quality });
  });
}

/** A canvas as a small WebP: high quality first; lower only while the file is still heavy. */
export async function smallWebp(canvas: HTMLCanvasElement, target: number, max: number): Promise<Blob> {
  const ctx = canvas.getContext('2d');
  let worker: Worker | null = null;
  let best: Blob | null = null;
  try {
    for (const quality of [0.84, 0.76, 0.68, 0.6]) {
      best = worker ? null : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
      if (best?.type !== 'image/webp') {   // Safari answers with a PNG
        if (!ctx) break;
        worker ??= new Worker(new URL('./webpWorker.ts', import.meta.url), { type: 'module' });
        best = await encodeHere(ctx.getImageData(0, 0, canvas.width, canvas.height), quality, worker);
      }
      if (best.size <= target) break;
    }
  } finally { worker?.terminate(); }
  if (!best || best.size > max) throw new Error('PHOTO_COMPRESS_FAILED');
  return best;
}

export async function prepareCover(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('PHOTO_TYPE_INVALID');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('PHOTO_UNREADABLE'); }
  const w = Math.min(bitmap.width, bitmap.height * 1.5);
  const h = w / 1.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(Math.min(WIDTH, w));
  canvas.height = Math.round(canvas.width / 1.5);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PHOTO_UNREADABLE');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return smallWebp(canvas, TARGET, MAX);
}

const record = (driveId: string, path: string | null) => rpc<{ previousPath: string | null }>('set_drive_cover', { p_drive_id: driveId, p_path: path });

export async function saveCover(driveId: string, file: File): Promise<void> {
  const photo = await prepareCover(file);
  const store = supabase.storage.from(BUCKET);
  const path = `${driveId}/${crypto.randomUUID()}.webp`;
  const { error } = await store.upload(path, photo, { contentType: 'image/webp', upsert: false, cacheControl: '31536000' });
  if (error) throw new Error('PHOTO_UPLOAD_FAILED');
  let previous: string | null;
  try { previous = (await record(driveId, path)).previousPath; } catch (e) {
    // With no answer it may have been saved; the server refuses to delete a photo in use either way.
    if (!isNetworkFailure(e)) await store.remove([path]);
    throw e;
  }
  if (previous) await store.remove([previous]);
}

export async function removeCover(driveId: string): Promise<void> {
  const { previousPath } = await record(driveId, null);
  if (previousPath) await supabase.storage.from(BUCKET).remove([previousPath]);
}
