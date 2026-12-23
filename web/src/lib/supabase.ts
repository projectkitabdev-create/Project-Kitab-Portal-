import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when the build was given the two public Supabase settings. */
export const isConfigured = Boolean(url && anonKey && !url.includes('YOUR-PROJECT-REF'));

export const supabase: SupabaseClient = createClient(url ?? 'https://not-configured.invalid', anonKey ?? 'not-configured', {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

/* While the sign-in can't be renewed (no signal), every request would first wait about 30 seconds
   for another try, then go out as an anonymous visitor. Failing it at once, as a lost connection,
   lets each screen show its saved copy. lib/session.tsx turns this on and off. */
const readSession = supabase.auth.getSession.bind(supabase.auth);
let renewing = false;
export const setRenewing = (on: boolean): void => { renewing = on; };
// ABORT_ERR: supabase-js retries a lost connection for 7 seconds per read, but never an aborted one.
const noSignal = () => Object.assign(new TypeError('Failed to fetch'), { code: 'ABORT_ERR' });
supabase.auth.getSession = () => (renewing ? Promise.reject(noSignal()) : readSession());
/** The session itself, renewed if it can be: for lib/session.tsx only. */
export const currentSession = readSession;

/** The sign-in kept on this device, even when its hourly pass has run out and could not be renewed
    yet (no signal). getSession() answers null then, which does not mean the member signed out:
    supabase-js removes this entry itself when a sign-in has really ended. */
export function storedSession(): Session | null {
  try {
    const raw = localStorage.getItem(`sb-${new URL(url ?? '').hostname.split('.')[0]}-auth-token`);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s?.refresh_token && s.user?.id ? s : null;
  } catch { return null; }
}

/** Workflow functions live in the `api` schema (the only write path). */
export const api = () => supabase.schema('api');
