/* Joint onboarding: the link a host shares, and the lobby's state (api.joint_session_*). */

export type JointPerson = { memberId: string; name: string; department: string; you: boolean };
export type JointState = {
  sessionId: string;
  status: 'open' | 'started' | 'ended';
  startsAt: string | null;
  serverNow: string;
  isHost: boolean;
  host: { memberId: string; name: string };
  people: JointPerson[];
};

const KEY = 'kitab-joint-link';
const PATH = /^\/join\/(JNT-[A-Za-z0-9]{4,20})\/?$/;

/**
 * Called once when the site loads. A member who opens /join/JNT-… may still have to sign in,
 * and Google sends them back to the site's front door, so the session is kept for this tab
 * and the address is tidied back to Home.
 */
export function captureJoinLink(): void {
  if (typeof window === 'undefined') return;
  const m = window.location.pathname.match(PATH);
  if (!m) return;
  try { sessionStorage.setItem(KEY, m[1].toUpperCase()); } catch { /* private mode: the link only works while signed in */ }
  window.history.replaceState(null, '', '/');
}

export function pendingJoinCode(): string | null {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}
export function clearJoinCode(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}
export function joinLink(sessionId: string): string {
  return `${window.location.origin}/join/${sessionId}`;
}
