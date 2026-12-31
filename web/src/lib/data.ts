import { useCallback, useEffect, useRef, useState } from 'react';
import { haptic } from './feedback';
import { api } from './supabase';
import { messageFor } from './errors';
import { OFFLINE_WRITE_MESSAGE, hashKey, isNetworkFailure, keepRecent, markStale, readRecent, readSaved, saveRead, useOnRetry } from './offline';

/**
 * Calls an api.* workflow function (the ONLY write path). Server errors arrive as stable
 * codes in error.message; they are thrown as Error(code) for messageFor() to translate.
 */
export async function rpc<T = Record<string, unknown>>(name: string, params: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await api().rpc(name, params);
  if (error) throw new Error(error.message || error.code || 'UNKNOWN_ERROR');
  return data as T;
}

/** Awaits a PostgREST query builder and returns its rows (RLS decides which rows exist). */
export async function rows<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

type LoadOptions = {
  /** Where the last good result is kept for offline use. Default: the page's path, the
      loader's source and the deps. Pass false for data that must never be kept on the
      device (complaints, for example). */
  cacheKey?: string | false;
};

/** Where a load is kept. The loader's source tells two loads on one page apart. */
function keyFor(cacheKey: string | false | undefined, load: () => unknown, deps: unknown[]): string | null {
  if (cacheKey === false) return null;
  try { return cacheKey ?? `${window.location.pathname}|${hashKey(load.toString())}|${JSON.stringify(deps)}`; } catch { return null; }
}

/**
 * Loads data for a screen; `reload` re-runs it after an action. Stale responses are ignored.
 * When the network fails, the last good result for this member is returned instead, with
 * `stale` set and `savedAt` the time it was saved (see lib/offline.ts).
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], options: LoadOptions = {}) {
  // A page opened earlier in this visit shows what it had, then refreshes.
  const [data, setData] = useState<T | null>(() => readRecent<T>(keyFor(options.cacheKey, load, deps)));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const seq = useRef(0);
  const id = useRef(Symbol('load'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const { cacheKey } = options;
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    const key = keyFor(cacheKey, run, deps);
    setLoading(true);
    try {
      const result = await run();
      if (mine === seq.current) { setData(result); setError(''); setSavedAt(null); markStale(id.current, null); }
      if (key) { keepRecent(key, result); void saveRead(key, result); }
    } catch (e) {
      if (mine !== seq.current) return;
      const saved = key && isNetworkFailure(e) ? await readSaved<T>(key) : null;
      if (mine !== seq.current) return;
      if (saved) { setData(saved.data); setError(''); setSavedAt(saved.savedAt); markStale(id.current, saved.savedAt); }
      else setError(messageFor(e, 'This page could not be loaded.'));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
    // deps are already in `run`; the key reads them as they were when `run` was made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, cacheKey]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { const me = id.current; return () => markStale(me, null); }, []);
  useOnRetry(reload, savedAt !== null);
  return { data, error, loading, reload, stale: savedAt !== null, savedAt };
}

/**
 * Runs one action at a time and reports the outcome in a polite live region.
 * `run` returns true on success so forms can clear themselves. Offline, nothing is sent:
 * writes are never queued, because the server decides every one of them.
 */
/** Fired on window after any successful save, so counts such as "Needs you" refresh. */
export const SAVED_EVENT = 'pk-saved';

export function useAction(after?: () => Promise<void> | void) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const run = useCallback(async (action: () => Promise<unknown>, success: string): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNotice({ kind: 'error', text: OFFLINE_WRITE_MESSAGE });
      haptic('error');
      return false;
    }
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice({ kind: 'ok', text: success });
      haptic('success');
      window.dispatchEvent(new Event(SAVED_EVENT));
      if (after) await after();
      return true;
    } catch (e) {
      setNotice({ kind: 'error', text: messageFor(e, 'That could not be saved.') });
      haptic('error');
      return false;
    } finally {
      setBusy(false);
    }
  }, [after]);
  return { busy, notice, run };
}

/** "pending_review" → "Pending review". */
export function humanize(code: string | null | undefined): string {
  if (!code) return '—';
  const s = code.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(d);
}
