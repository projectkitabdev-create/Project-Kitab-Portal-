import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { api, currentSession, isConfigured, setRenewing, storedSession, supabase } from './supabase';
import { markArrival } from './arrival';
import { codeOf, messageFor } from './errors';
import { clearOfflineCache, isNetworkFailure, readProfile, retryOffline, saveProfile, setCacheOwner } from './offline';
import { forgetAccount, lastAccount, rememberAccount } from './lastAccount';
import type { MyVolunteer } from './volunteer';
import { removeAllPush, resyncPush, turnOffPush } from './push';

export type Profile = {
  member: {
    memberId: string;
    displayName: string;
    email: string;
    memberType: 'regular_member' | 'appointed_role';
    tier: string | null;
    primaryDepartmentId: string | null;
  };
  departments: string[];
  roles: { roleCode: string; departmentId: string | null }[];
  /** Role groups the member's roles give (migration 4100). Read them through inGroup() in access.ts.
      Optional only because a profile saved by an older version of the site may not have them. */
  groups?: { group: string; departmentId: string | null }[];
  capabilities: { code: string; departmentId: string | null }[];
  unreadNotifications: number;
};

export type SessionState =
  | { status: 'config-missing' }
  | { status: 'loading' }
  | { status: 'signed-out'; notice?: string }
  | { status: 'not-member'; email: string; message: string }
  /** Not a member: a volunteer account, or someone volunteer sign-up is open to. */
  | { status: 'volunteer'; email: string; mine: MyVolunteer }
  | { status: 'error'; message: string }
  | { status: 'ready'; session: Session; profile: Profile };

type SessionApi = {
  state: SessionState;
  /** Goes to the account last used here; another = true opens Google's account chooser. */
  signIn: (another?: boolean) => Promise<void>;
  /** Leaves this device only. */
  signOut: () => Promise<void>;
  /** Ends the sign-in on every device. Throws if the server could not be reached. */
  signOutEverywhere: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  /** Organisation-wide capability (department-scoped grants do not count). */
  can: (capability: string) => boolean;
  /** Capability for a specific department (department-scoped role) OR organisation-wide. */
  canInDepartment: (capability: string, departmentId: string) => boolean;
  setUnread: (count: number) => void;
  /** The volunteer app has a newer copy of the account: keep it for opening with no signal. */
  keepVolunteer: (mine: MyVolunteer) => void;
};

// Set while a member signs out on purpose, so other tabs don't call it an unexpected end.
const LEAVING = 'pk-signing-out';
const markLeaving = () => { try { localStorage.setItem(LEAVING, String(Date.now())); } catch { /* private mode */ } };
const isLeaving = () => { try { return Date.now() - Number(localStorage.getItem(LEAVING)) < 60_000; } catch { return false; } };

/** Asks the browser not to clear this site's storage (the sign-in lives there) when space runs low.
    Firefox would show a permission question, so it is not asked there. */
function keepStorage(): void {
  if (/firefox/i.test(navigator.userAgent)) return;
  void navigator.storage?.persist?.().catch(() => undefined);
}

/** A volunteer's account as kept on this device, under the Google account's ID. */
type SavedVolunteer = { email: string; mine: MyVolunteer };
const volunteerKey = (authUserId: string) => `${authUserId}|volunteer`;
function saveVolunteer(authUserId: string, email: string, mine: MyVolunteer): void {
  if (!mine.volunteer) return;
  setCacheOwner(mine.volunteer.volunteerId);
  void saveProfile(volunteerKey(authUserId), { email, mine } satisfies SavedVolunteer);
  rememberAccount({ name: mine.volunteer.name, email });
  keepStorage();
}

/** What this device saved for this person, so the site opens with no connection. */
async function savedState(session: Session): Promise<SessionState | null> {
  const profile = await readProfile<Profile>(session.user.id);
  if (profile) {
    setCacheOwner(profile.member.memberId);
    return { status: 'ready', session, profile };
  }
  const kept = await readProfile<SavedVolunteer>(volunteerKey(session.user.id));
  if (!kept?.mine.volunteer) return null;
  setCacheOwner(kept.mine.volunteer.volunteerId);
  return { status: 'volunteer', ...kept };
}
/** Signed in and open: a check in the background must not close what is on screen. */
const isOpen = (s: SessionState) => s.status === 'ready' || s.status === 'volunteer';

const SLOW_START_MS = 4000;

const SessionContext = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>(isConfigured ? { status: 'loading' } : { status: 'config-missing' });
  const loadingFor = useRef<string | null>(null);
  const signedInAs = useRef<{ id: string; email: string } | null>(null);

  const loadMember = useCallback(async (session: Session) => {
    if (loadingFor.current === session.access_token) return;
    loadingFor.current = session.access_token;
    signedInAs.current = { id: session.user.id, email: session.user.email ?? '' };
    setState((s) => (isOpen(s) ? s : { status: 'loading' }));
    try {
      // First sign-in links a pending invitation; afterwards this is a harmless no-op.
      const claim = await api().rpc('claim_invitation');
      if (claim.error && codeOf(claim.error) !== 'NOT_PROVISIONED') throw claim.error;

      const { data, error } = await api().rpc('my_profile');
      if (error) throw error;
      if (!data || data.ok !== true) {
        const own = await api().rpc('my_volunteer');
        // No signal is not an answer: fall back to the saved copy below, never to "not a member".
        if (own.error && isNetworkFailure(own.error)) throw own.error;
        const mine = own.error ? null : own.data as MyVolunteer | null;
        if (mine?.volunteer || mine?.signupOpen) {
          saveVolunteer(session.user.id, session.user.email ?? '', mine);
          setState({ status: 'volunteer', email: session.user.email ?? '', mine });
          return;
        }
        setState({ status: 'not-member', email: session.user.email ?? '', message: messageFor(data?.code ?? 'NOT_PROVISIONED') });
        return;
      }
      setCacheOwner((data as Profile).member.memberId);
      void saveProfile(session.user.id, data);
      const { displayName, email } = (data as Profile).member;
      rememberAccount({ name: displayName, email: session.user.email ?? email });
      keepStorage();
      setState({ status: 'ready', session, profile: data as Profile });
      void resyncPush();
    } catch (error) {
      loadingFor.current = null;
      // No connection: open with the profile saved last time, so saved pages can be read.
      const saved = isNetworkFailure(error) ? await savedState(session) : null;
      if (saved) {
        const retry = () => { window.removeEventListener('online', retry); void loadMember(session); };
        window.addEventListener('online', retry);
        setState((s) => (isOpen(s) ? s : saved));
        return;
      }
      setState({ status: 'error', message: messageFor(error, 'We could not verify your membership.') });
    }
  }, []);

  useEffect(() => {
    if (!isConfigured) return;
    let active = true;
    let started = false;   // the first getSession() has answered
    let held = false;      // signed in, but the sign-in could not be renewed yet

    const arrived = (session: Session) => {
      const wasHeld = held;
      held = false;
      setRenewing(false);
      void loadMember(session).then(() => { if (wasHeld && active) retryOffline(); });
    };
    const signedOut = (notice?: string) => {
      held = false;
      setRenewing(false);
      setCacheOwner(null);
      void clearOfflineCache();
      loadingFor.current = null;
      setState({ status: 'signed-out', notice });
    };
    // Weak or no signal: the member is still signed in. Open with what this device saved, and keep
    // trying (when the connection or the app comes back, and on supabase-js's own timer).
    const hold = async (kept: Session, sayWhy: boolean) => {
      held = true;
      setRenewing(true);
      signedInAs.current = { id: kept.user.id, email: kept.user.email ?? '' };
      const saved = await savedState(kept);
      if (!active || !held) return;
      if (saved) {
        setState((s) => (isOpen(s) ? s : saved));
      } else if (sayWhy) {
        setState((s) => (isOpen(s) ? s : { status: 'error', message: 'You’re still signed in, but the portal can’t be reached. Check your connection and try again.' }));
      }
    };
    const noSession = () => {
      const kept = storedSession();
      if (kept) void hold(kept, true); else signedOut();
    };
    const retry = () => {
      if (!held || document.visibilityState === 'hidden') return;
      void currentSession().then(({ data }) => { if (active && held && data.session) arrived(data.session); });
    };

    currentSession().then(({ data }) => {
      if (!active) return;
      started = true;
      if (data.session) arrived(data.session);
      else if (storedSession()) noSession();
      // Nothing kept: signed out. If the sign-in ended just now, SIGNED_OUT has already said why.
      else setState((s) => (s.status === 'signed-out' ? s : { status: 'signed-out' }));
    });
    // Renewing can take half a minute on a bad connection: show saved pages meanwhile.
    const slow = setTimeout(() => {
      const kept = started ? null : storedSession();
      if (kept) void hold(kept, false);
    }, navigator.onLine === false ? 0 : SLOW_START_MS);

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        signedOut(isLeaving() ? undefined : 'Your sign-in on this device has ended. Sign in again to carry on.');
      } else if (!session) {
        if (storedSession()) noSession();
        else setState((s) => (s.status === 'signed-out' ? s : { status: 'signed-out' }));
      } else if (event === 'SIGNED_IN') {
        arrived(session);
      } else if (event === 'TOKEN_REFRESHED') {
        if (held) arrived(session);
        else setState((s) => (s.status === 'ready' ? { ...s, session } : s));
      }
    });
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      active = false;
      setRenewing(false);
      clearTimeout(slow);
      sub.subscription.unsubscribe();
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [loadMember]);

  const signIn = useCallback(async (another = false) => {
    markArrival();
    if (another) forgetAccount();
    const last = lastAccount();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin, queryParams: last ? { login_hint: last.email } : { prompt: 'select_account' } }
    });
    if (error) setState({ status: 'signed-out', notice: messageFor(error, 'Google sign-in could not start.') });
  }, []);

  const signOut = useCallback(async () => {
    markLeaving();
    setRenewing(false);
    try {
      // A shared phone must not keep showing this member's notifications after they leave.
      await Promise.race([turnOffPush().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]);
      await clearOfflineCache();
      // This device only: supabase-js signs out every device unless told otherwise.
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      // Full reload clears every cached screen and dataset from memory (audit SEC-006).
      window.location.replace('/');
    }
  }, []);

  const signOutEverywhere = useCallback(async () => {
    await removeAllPush();
    markLeaving();
    const { error } = await supabase.auth.signOut({ scope: 'global' });
    if (error) throw error;
    await clearOfflineCache();
    window.location.replace('/');
  }, []);

  const refreshProfile = useCallback(async () => {
    if (state.status !== 'ready') return;
    const { data, error } = await api().rpc('my_profile');
    if (!error && data?.ok) setState({ status: 'ready', session: state.session, profile: data as Profile });
  }, [state]);

  // Stable identity, and no state change when the count is unchanged. Otherwise every
  // update re-created this function, re-ran the Inbox's count effect and looped forever.
  const setUnread = useCallback((count: number) => setState((s) => {
    const next = Math.max(0, count);
    if (s.status !== 'ready' || s.profile.unreadNotifications === next) return s;
    return { ...s, profile: { ...s.profile, unreadNotifications: next } };
  }), []);

  const keepVolunteer = useCallback((mine: MyVolunteer) => {
    const who = signedInAs.current;
    if (who) saveVolunteer(who.id, who.email, mine);
  }, []);

  const value = useMemo<SessionApi>(() => {
    const caps = state.status === 'ready' ? state.profile.capabilities : [];
    return {
      state, signIn, signOut, signOutEverywhere, refreshProfile,
      can: (c) => caps.some((x) => x.code === c && !x.departmentId),
      canInDepartment: (c, d) => caps.some((x) => x.code === c && (!x.departmentId || x.departmentId === d)),
      setUnread, keepVolunteer
    };
  }, [state, signIn, signOut, signOutEverywhere, refreshProfile, setUnread, keepVolunteer]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionApi {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

/** Convenience for screens that only render when signed in and provisioned. */
export function useProfile(): Profile {
  const { state } = useSession();
  if (state.status !== 'ready') throw new Error('Profile requested before the session was ready');
  return state.profile;
}
