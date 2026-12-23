import { supabase } from './supabase';
import { rpc } from './data';

/* Push notifications for this device. The server side is migration 4000 (subscriptions),
   4001 (hand-off) and supabase/functions/send-push. */

/** Which account this device's notifications belong to. Volunteers have their own list (migration 20270105000500). */
let saveFn = 'save_push_subscription';
let removeFn = 'remove_push_subscription';
export function pushForVolunteers(): void { saveFn = 'volunteer_save_push'; removeFn = 'volunteer_remove_push'; }

const PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '';

export type PushSupport =
  | 'ready'            // can be turned on here
  | 'not-configured'   // this build has no push key yet (owner step)
  | 'ios-install'      // iPhone/iPad in Safari: add to Home Screen first
  | 'unsupported';     // this browser has no web push

export function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function pushSupport(): PushSupport {
  if (!PUBLIC_KEY) return 'not-configured';
  if (isIos() && !isStandalone()) return 'ios-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'ready';
}

const keyBytes = (b64url: string) => {
  const b64 = (b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const b64url = (buf: ArrayBuffer | null) =>
  buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';

async function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.ready;
}

/** This device's current subscription, if push is on here. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ready') return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

async function save(sub: PushSubscription): Promise<void> {
  await rpc(saveFn, {
    p_endpoint: sub.endpoint, p_p256dh: b64url(sub.getKey('p256dh')), p_auth: b64url(sub.getKey('auth'))
  });
}

/** Asks permission (the browser's own prompt) and saves this device. */
export async function turnOnPush(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'PUSH_PERMISSION_DENIED' : 'PUSH_PERMISSION_DISMISSED');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older key cannot receive our pushes: replace it.
  if (sub && b64url(sub.options.applicationServerKey) !== PUBLIC_KEY.replace(/=+$/, '')) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) });
  await save(sub);
}

export async function turnOffPush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await rpc(removeFn, { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** Stops notifications on every device of this member (signing out everywhere, e.g. a lost phone). */
export async function removeAllPush(): Promise<void> {
  const { data, error } = await supabase.from('push_subscriptions').select('endpoint');
  if (error) throw error;
  await Promise.all((Array.isArray(data) ? (data as { endpoint: string }[]) : []).map((s) => rpc('remove_push_subscription', { p_endpoint: s.endpoint })));
  await (await currentSubscription())?.unsubscribe();
}

/** On each sign-in, re-save this device if push is on, so a renewed subscription or a
    different member on a shared browser is kept up to date. Quiet on failure. */
export async function resyncPush(): Promise<void> {
  try {
    if (pushSupport() !== 'ready' || Notification.permission !== 'granted') return;
    const sub = await currentSubscription();
    if (sub) await save(sub);
  } catch { /* offline or not signed in: next time */ }
}
