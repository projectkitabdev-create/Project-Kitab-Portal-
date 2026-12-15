import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { api, isConfigured, supabase } from './supabase';
import { markArrival } from './arrival';
import { codeOf, messageFor } from './errors';
import { clearOfflineCache, isNetworkFailure, readProfile, saveProfile, setCacheOwner } from './offline';
import { resyncPush, turnOffPush } from './push';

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
  | { status: 'error'; message: string }
  | { status: 'ready'; session: Session; profile: Profile };

type SessionApi = {
  state: SessionState;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  /** Organisation-wide capability (department-scoped grants do not count). */
  can: (capability: string) => boolean;
  /** Capability for a specific department (department-scoped role) OR organisation-wide. */
  canInDepartment: (capability: string, departmentId: string) => boolean;
  setUnread: (count: number) => void;
};

const SessionContext = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>(isConfigured ? { status: 'loading' } : { status: 'config-missing' });
  const loadingFor = useRef<string | null>(null);

  const loadMember = useCallback(async (session: Session) => {
    if (loadingFor.current === session.access_token) return;
    loadingFor.current = session.access_token;
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    try {
      // First sign-in links a pending invitation; afterwards this is a harmless no-op.
      const claim = await api().rpc('claim_invitation');
      if (claim.error && codeOf(claim.error) !== 'NOT_PROVISIONED') throw claim.error;

      const { data, error } = await api().rpc('my_profile');
      if (error) throw error;
      if (!data || data.ok !== true) {
        setState({ status: 'not-member', email: session.user.email ?? '', message: messageFor(data?.code ?? 'NOT_PROVISIONED') });
        return;
      }
      setCacheOwner((data as Profile).member.memberId);
      void saveProfile(session.user.id, data);
      setState({ status: 'ready', session, profile: data as Profile });
      void resyncPush();
    } catch (error) {
      loadingFor.current = null;
      // No connection: open with the profile saved last time, so saved pages can be read.
      const saved = isNetworkFailure(error) ? await readProfile<Profile>(session.user.id) : null;
      if (saved) {
        setCacheOwner(saved.member.memberId);
        const retry = () => { window.removeEventListener('online', retry); void loadMember(session); };
        window.addEventListener('online', retry);
        setState({ status: 'ready', session, profile: saved });
        return;
      }
      setState({ status: 'error', message: messageFor(error, 'We could not verify your membership.') });
    }
  }, []);

  useEffect(() => {
    if (!isConfigured) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) void loadMember(data.session);
      else setState({ status: 'signed-out' });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT' || !session) {
        setCacheOwner(null);
        void clearOfflineCache();
        loadingFor.current = null;
        setState({ status: 'signed-out' });
      } else if (event === 'SIGNED_IN') {
        void loadMember(session);
      } else if (event === 'TOKEN_REFRESHED') {
        setState((s) => (s.status === 'ready' ? { ...s, session } : s));
      }
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, [loadMember]);

  const signIn = useCallback(async () => {
    markArrival();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin, queryParams: { prompt: 'select_account' } }
    });
    if (error) setState({ status: 'signed-out', notice: messageFor(error, 'Google sign-in could not start.') });
  }, []);

  const signOut = useCallback(async () => {
    try {
      // A shared phone must not keep showing this member's notifications after they leave.
      await Promise.race([turnOffPush().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]);
      await clearOfflineCache();
      await supabase.auth.signOut();
    } finally {
      // Full reload clears every cached screen and dataset from memory (audit SEC-006).
      window.location.replace('/');
    }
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

  const value = useMemo<SessionApi>(() => {
    const caps = state.status === 'ready' ? state.profile.capabilities : [];
    return {
      state, signIn, signOut, refreshProfile,
      can: (c) => caps.some((x) => x.code === c && !x.departmentId),
      canInDepartment: (c, d) => caps.some((x) => x.code === c && (!x.departmentId || x.departmentId === d)),
      setUnread
    };
  }, [state, signIn, signOut, refreshProfile, setUnread]);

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
