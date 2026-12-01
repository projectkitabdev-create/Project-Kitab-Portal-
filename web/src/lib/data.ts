import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './supabase';
import { messageFor } from './errors';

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

/** Loads data for a screen; `reload` re-runs it after an action. Stale responses are ignored. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const result = await run();
      if (mine === seq.current) { setData(result); setError(''); }
    } catch (e) {
      if (mine === seq.current) setError(messageFor(e, 'This page could not be loaded.'));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [run]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload };
}

/**
 * Runs one action at a time and reports the outcome in a polite live region.
 * `run` returns true on success so forms can clear themselves.
 */
export function useAction(after?: () => Promise<void> | void) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const run = useCallback(async (action: () => Promise<unknown>, success: string): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice({ kind: 'ok', text: success });
      if (after) await after();
      return true;
    } catch (e) {
      setNotice({ kind: 'error', text: messageFor(e, 'That could not be saved.') });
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
