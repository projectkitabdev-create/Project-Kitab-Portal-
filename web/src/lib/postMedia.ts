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
