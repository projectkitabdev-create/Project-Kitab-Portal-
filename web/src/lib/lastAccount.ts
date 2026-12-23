/* The account last used on this device, so signing in again is one press: "Continue as Asha" goes
   straight to that Google account instead of Google's account chooser. Only a name and an email,
   kept on this device; "Use another account" forgets it. It is not a sign-in: Google still checks. */

export type LastAccount = { name: string; email: string };
const KEY = 'pk-last-account';

export function lastAccount(): LastAccount | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<LastAccount> | null;
    return v && typeof v.name === 'string' && typeof v.email === 'string' && v.name && v.email ? { name: v.name, email: v.email } : null;
  } catch { return null; }
}
export function rememberAccount(a: LastAccount): void {
  try { localStorage.setItem(KEY, JSON.stringify({ name: a.name, email: a.email })); } catch { /* private mode */ }
}
export function forgetAccount(): void {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}
