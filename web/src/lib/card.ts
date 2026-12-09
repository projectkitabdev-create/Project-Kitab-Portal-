import { useEffect, useState } from 'react';
import { rpc } from './data';
import { supabase } from './supabase';

/**
 * The member card on the Profile page (migration 3100).
 * The design choice and the photo's record go through api.* functions; the photo file itself
 * goes to the private Storage bucket "member-photos", into the member's own folder (the only
 * place the Storage policies let them write).
 */
export type CardStyle = 'sun_halo' | 'torn_sheet';
export type PhotoVisibility = 'members' | 'only_me';
export type MyCard = { style: CardStyle; photoPath: string | null; photoVisibility: PhotoVisibility; memberSince: string | null };
export type VerifiedMember = {
  memberId: string; displayName: string; status: string; current: boolean; memberType: string;
  tier: string | null; memberSince: string | null; departments: string[]; photoPath: string | null;
};

export const CARD_STYLES: { value: CardStyle; label: string }[] = [
  { value: 'sun_halo', label: 'Sun halo' },
  { value: 'torn_sheet', label: 'Torn sheet' }
];

const BUCKET = 'member-photos';
/** Owner decision (4 Dec 2026): 2 MB per photo. The photo is shrunk well below this before upload. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const PHOTO_SIDE = 800;

export const loadMyCard = () => rpc<MyCard>('my_card');
export const setCardStyle = (style: CardStyle) => rpc('set_card_style', { p_style: style });
export const setPhotoVisibility = (visibility: PhotoVisibility) => rpc('set_card_photo_visibility', { p_visibility: visibility });
export const verifyMember = (memberId: string) => rpc<VerifiedMember>('verify_member', { p_member_id: memberId });

/** A short-lived link to a photo the caller is allowed to see (Storage checks the policy). */
export async function photoUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return error ? null : data.signedUrl;
}

/** Crops the picked image to a centred square and re-encodes it as an 800 px JPEG. */
export async function preparePhoto(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('PHOTO_TYPE_INVALID');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('PHOTO_UNREADABLE'); }
  const side = Math.min(bitmap.width, bitmap.height);
  const out = Math.min(PHOTO_SIDE, side);
  const canvas = document.createElement('canvas');
  canvas.width = out; canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PHOTO_UNREADABLE');
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  if (!blob) throw new Error('PHOTO_UNREADABLE');
  if (blob.size > PHOTO_MAX_BYTES) throw new Error('PHOTO_TOO_LARGE');
  return blob;
}

/** Uploads a prepared photo, records it, then deletes the photo it replaced. */
export async function savePhoto(memberId: string, photo: Blob, visibility: PhotoVisibility) {
  const path = `${memberId}/${crypto.randomUUID()}.jpg`;
  const store = supabase.storage.from(BUCKET);
  const { error } = await store.upload(path, photo, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
  if (error) throw new Error('PHOTO_UPLOAD_FAILED');
  let previous: string | null = null;
  try {
    previous = (await rpc<{ previousPath: string | null }>('set_card_photo', { p_path: path, p_visibility: visibility })).previousPath;
  } catch (e) {
    await store.remove([path]);   // not recorded, so don't leave the file behind
    throw e;
  }
  if (previous) await store.remove([previous]);   // best effort: an old file left over is only ever visible to its owner
  announcePhotoChange();
  return path;
}

export async function removePhoto() {
  const { previousPath } = await rpc<{ previousPath: string | null }>('clear_card_photo');
  if (previousPath) await supabase.storage.from(BUCKET).remove([previousPath]);
  announcePhotoChange();
}

const PHOTO_CHANGED = 'kitab:photo-changed';
const announcePhotoChange = () => window.dispatchEvent(new Event(PHOTO_CHANGED));

/**
 * The signed-in member's own card photo, for the menu's round icon. Reloads when the photo is
 * changed or removed, and every 50 minutes because the signed link lasts an hour.
 */
export function useMyPhoto(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => {
      loadMyCard().then((c) => photoUrl(c?.photoPath ?? null)).then((u) => { if (live) setUrl(u || null); }).catch(() => { /* keep the initials */ });
    };
    load();
    const timer = window.setInterval(load, 50 * 60e3);
    window.addEventListener(PHOTO_CHANGED, load);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener(PHOTO_CHANGED, load); };
  }, []);
  return url;
}
