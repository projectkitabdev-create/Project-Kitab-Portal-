import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/**
 * Pictures and Drive links in Messages (migration 8030; spec docs/MESSAGING.md, 14 Dec 2026).
 * A picture is shrunk in the browser to about 200 KB and stored in the private bucket
 * "message-files", in the sender's own folder. PDFs, Docs and Sheets are never uploaded:
 * the message holds their Drive link, shown here as a preview.
 */
const BUCKET = 'message-files';
const TARGET = 200 * 1024;
const MAX = 400 * 1024;
const SIDE = 1600;

export type Prepared = { blob: Blob; width: number; height: number };

/** Re-encodes a picked picture as a JPEG of at most about 200 KB and 1600 px. */
export async function shrinkImage(file: File): Promise<Prepared> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('IMAGE_TYPE_INVALID');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('IMAGE_UNREADABLE'); }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('IMAGE_UNREADABLE');
  let best: Prepared | null = null;
  // Lower the quality first; if the picture is still too big, make it smaller and try again.
  for (let side = SIDE; side >= 500 && !(best && best.blob.size <= TARGET); side = Math.round(side * 0.75)) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    ctx.fillStyle = '#fff';   // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.68, 0.55]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) throw new Error('IMAGE_UNREADABLE');
      best = { blob, width: canvas.width, height: canvas.height };
      if (blob.size <= TARGET) break;
    }
  }
  bitmap.close();
  if (!best || best.blob.size > MAX) throw new Error('IMAGE_TOO_LARGE');
  return best;
}

/** Uploads into the member's own folder and returns the path for api.send_image. */
export async function uploadImage(memberId: string, image: Prepared): Promise<string> {
  const path = `${memberId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, image.blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
  if (error) throw new Error('IMAGE_UPLOAD_FAILED');
  return path;
}

export async function removeImages(paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 100) {
    await supabase.storage.from(BUCKET).remove(paths.slice(i, i + 100));
  }
}

export async function downloadImage(path: string): Promise<Blob | null> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  return error ? null : data;
}

// One signed link per picture, reused for 50 minutes (they last an hour).
const links = new Map<string, { url: string; at: number }>();

export function useImageUrl(path: string): string | null {
  const [url, setUrl] = useState<string | null>(() => links.get(path)?.url ?? null);
  useEffect(() => {
    let live = true;
    const hit = links.get(path);
    if (hit && Date.now() - hit.at < 50 * 60e3) { setUrl(hit.url); return; }
    void supabase.storage.from(BUCKET).createSignedUrl(path, 3600).then(({ data }) => {
      if (!data?.signedUrl) return;
      links.set(path, { url: data.signedUrl, at: Date.now() });
      if (live) setUrl(data.signedUrl);
    });
    return () => { live = false; };
  }, [path]);
  return url;
}

export type DriveLink = { url: string; embed: string; label: string };
const DOCS = /^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{20,})/;
const FILE = /^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=)([A-Za-z0-9_-]{20,})/;
const KINDS = { document: 'Google Doc', spreadsheets: 'Google Sheet', presentation: 'Google Slides' } as const;

/** A Google Docs or Drive address as something that can be previewed, or null. */
export function driveLink(url: string): DriveLink | null {
  const doc = DOCS.exec(url);
  if (doc) return { url, embed: `https://docs.google.com/${doc[1]}/d/${doc[2]}/preview`, label: KINDS[doc[1] as keyof typeof KINDS] };
  const file = FILE.exec(url);
  if (file) return { url, embed: `https://drive.google.com/file/d/${file[1]}/preview`, label: 'Drive file' };
  return null;
}

export const driveLinks = (text: string): DriveLink[] =>
  (text.match(/https:\/\/(?:docs|drive)\.google\.com\/\S+/g) ?? []).map(driveLink).filter((x): x is DriveLink => x !== null).slice(0, 3);
