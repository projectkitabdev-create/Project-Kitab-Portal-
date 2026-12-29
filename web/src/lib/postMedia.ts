import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/**
 * Pictures on a planned post (migration 20270130000100). They wait in the private bucket "post-media",
 * in the member's own folder, until the post is out; the social-post function then deletes them.
 */
const BUCKET = 'post-media';
const SIDE = 1800;
const MAX = 3 * 1024 * 1024;

export type PostPicture = { blob: Blob; width: number; height: number };

/** Re-encodes a picked picture as a JPEG, large enough for Instagram and LinkedIn. */
export async function preparePicture(file: File): Promise<PostPicture> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('IMAGE_TYPE_INVALID');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('IMAGE_UNREADABLE'); }
  const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('IMAGE_UNREADABLE');
  ctx.fillStyle = '#fff';   // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.92, 0.85, 0.75]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('IMAGE_UNREADABLE');
    if (blob.size <= MAX) return { blob, width: canvas.width, height: canvas.height };
  }
  throw new Error('IMAGE_TOO_LARGE');
}

export async function uploadPicture(memberId: string, picture: PostPicture): Promise<string> {
  const path = `${memberId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, picture.blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('IMAGE_UPLOAD_FAILED');
  return path;
}

export const VIDEO_MAX = 50 * 1024 * 1024;   // the most the free Supabase plan takes in one file
export const isVideo = (path: string) => /\.(mp4|mov)$/.test(path);

/** What this device can tell about a video, or null when it cannot open it (some iPhone videos on Windows). */
export function readVideo(url: string): Promise<{ seconds: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const done = (r: { seconds: number; width: number; height: number } | null) => { clearTimeout(timer); v.removeAttribute('src'); v.load(); resolve(r); };
    const timer = setTimeout(() => done(null), 8000);
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? { seconds: v.duration, width: v.videoWidth, height: v.videoHeight } : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

/** Uploads a video as it is, telling how far it has got (0 to 1). */
export async function uploadVideo(memberId: string, file: File, onProgress: (share: number) => void, signal: AbortSignal): Promise<string> {
  const type = file.type === 'video/quicktime' || /\.mov$/i.test(file.name) ? 'mov' : 'mp4';
  if (type === 'mp4' && file.type !== 'video/mp4') throw new Error('VIDEO_TYPE_INVALID');
  if (file.size > VIDEO_MAX) throw new Error('VIDEO_TOO_LARGE');
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('VIDEO_UPLOAD_FAILED');
  const token = data.session.access_token;
  const path = `${memberId}/${crypto.randomUUID()}.${type}`;
  await new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();   // fetch cannot say how much has been sent
    x.open('POST', `${import.meta.env.VITE_SUPABASE_URL as string}/storage/v1/object/${BUCKET}/${path}`);
    x.setRequestHeader('Authorization', `Bearer ${token}`);
    x.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_ANON_KEY as string);
    x.setRequestHeader('Content-Type', type === 'mov' ? 'video/quicktime' : 'video/mp4');
    x.setRequestHeader('x-upsert', 'false');
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) resolve();
      else reject(new Error(/row-level security/i.test(x.responseText) ? 'VIDEO_NO_ROOM' : 'VIDEO_UPLOAD_FAILED'));
    };
    x.onerror = () => reject(new Error('VIDEO_UPLOAD_FAILED'));
    x.onabort = () => reject(new Error('VIDEO_STOPPED'));
    signal.addEventListener('abort', () => x.abort());
    x.send(file);
  });
  return path;
}

const links = new Map<string, { url: string; at: number }>();

/** A signed link to a picture, reused for 50 minutes (it lasts an hour). */
export function usePictureUrl(path: string): string | null {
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
