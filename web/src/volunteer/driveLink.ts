/* The shareable drive link, volunteer.projectkitab.org/d/<drive id>. The drive is remembered on this
   device through Google's sign-in, sign-up and approval, then opened once in the app. */
const KEY = 'pk-volunteer-drive';
const KEEP = 30 * 86_400_000;

/** The drive in this page's address, if it is a drive link. */
export const linkedDrive = (): string | null => /^\/d\/(DRV-[A-Z0-9]{1,24})\/?$/i.exec(location.pathname)?.[1].toUpperCase() ?? null;

/** Opened from the link on this visit, so it opens now even for someone still waiting for approval. */
let now = false;
export const openNow = () => now;
export function wantDrive(id: string): void {
  now = true;
  try { localStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() })); } catch { /* storage blocked: they can find it under Drives */ }
}
export function wantedDrive(): string | null {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { id: string; at: number } | null;
    return w && Date.now() - w.at < KEEP ? w.id : null;
  } catch { return null; }
}
export function driveShown(forget: boolean): void {
  now = false;
  if (forget) try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
