import { useEffect, useSyncExternalStore } from 'react';
import { clear, createStore, get, set } from 'idb-keyval';

/* Offline reads: the last good result of each screen's data is kept in IndexedDB, under the
   signed-in member, so a member on a train still sees what they saw last. Writes are never
   queued: every write is checked by the server, so it needs a connection.

   The store is emptied on sign-out (and when another member signs in on this browser). */

const store = typeof indexedDB === 'undefined' ? null : createStore('pk-offline', 'reads');
const VERSION = 1;

let owner: string | null = null;
/** Called by the session once the member is known; their reads are kept under their ID. */
export function setCacheOwner(memberId: string | null): void {
  if (memberId && owner && owner !== memberId) void clearOfflineCache();
  owner = memberId;
}

type Saved<T> = { v: number; data: T; savedAt: number };

/* What this visit has already loaded, so going back to a page shows it at once while it refreshes.
   Memory only; it goes with the tab, on sign-out, and when another member signs in. */
const recent = new Map<string, { data: unknown; at: number }>();
const RECENT_MS = 15 * 60_000;
export function keepRecent(key: string, data: unknown): void {
  recent.delete(key);
  recent.set(key, { data, at: Date.now() });
  if (recent.size > 80) recent.delete(recent.keys().next().value as string);
}
export function readRecent<T>(key: string | null): T | null {
  const hit = key ? recent.get(key) : undefined;
  return hit && Date.now() - hit.at < RECENT_MS ? hit.data as T : null;
}

export async function saveRead<T>(key: string, data: T): Promise<void> {
  if (!store || !owner) return;
  try { await set(`${owner}|${key}`, { v: VERSION, data, savedAt: Date.now() } satisfies Saved<T>, store); } catch { /* quota or private mode */ }
}

export async function readSaved<T>(key: string): Promise<Saved<T> | null> {
  if (!store || !owner) return null;
  try {
    const saved = await get<Saved<T>>(`${owner}|${key}`, store);
    return saved && saved.v === VERSION ? saved : null;
  } catch { return null; }
}

export async function clearOfflineCache(): Promise<void> {
  recent.clear();
  if (!store) return;
  try { await clear(store); } catch { /* nothing to clear */ }
}

/** True when a failure looks like the network, not the server saying no. */
export function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = error instanceof Error ? error.message : typeof error === 'string' ? error : String((error as { message?: unknown })?.message ?? '');
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timed? ?out/i.test(msg);
}

/* ---- online state and the screens currently showing saved data (for the banner) ---- */

type State = { online: boolean; staleSince: number | null };
let state: State = { online: typeof navigator === 'undefined' ? true : navigator.onLine, staleSince: null };
const stale = new Map<symbol, number>();
const listeners = new Set<() => void>();

function emit() {
  const times = [...stale.values()];
  const next: State = { online: typeof navigator === 'undefined' ? true : navigator.onLine, staleSince: times.length ? Math.min(...times) : null };
  if (next.online === state.online && next.staleSince === state.staleSince) return;
  state = next;
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { emit(); retryOffline(); });
  window.addEventListener('offline', emit);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useOfflineState(): State {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** A screen reports that it is showing saved data (savedAt) or fresh data (null). */
export function markStale(id: symbol, savedAt: number | null): void {
  if (savedAt === null) stale.delete(id); else stale.set(id, savedAt);
  emit();
}

const RETRY = 'pk-offline-retry';
/** Asks every screen showing saved data to try the network again. */
export function retryOffline(): void {
  window.dispatchEvent(new Event(RETRY));
}

export function useOnRetry(handler: () => void, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    window.addEventListener(RETRY, handler);
    return () => window.removeEventListener(RETRY, handler);
  }, [handler, active]);
}

/** Short, stable hash of a string (FNV-1a), for cache keys. */
export function hashKey(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

export const OFFLINE_WRITE_MESSAGE = 'You’re offline. This needs a connection; nothing was sent.';

/* The member's own profile, so the portal still opens with no connection. Kept under the
   Google account's ID because the member ID is not known until the profile arrives. */
export async function saveProfile<T>(authUserId: string, profile: T): Promise<void> {
  if (!store) return;
  try { await set(`profile|${authUserId}`, { v: VERSION, data: profile, savedAt: Date.now() } satisfies Saved<T>, store); } catch { /* quota */ }
}
export async function readProfile<T>(authUserId: string): Promise<T | null> {
  if (!store) return null;
  try {
    const saved = await get<Saved<T>>(`profile|${authUserId}`, store);
    return saved && saved.v === VERSION ? saved.data : null;
  } catch { return null; }
}
