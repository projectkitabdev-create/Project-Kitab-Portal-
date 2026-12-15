// The arrival (components/Arrival.tsx) plays once, on the first signed-in load after a Google
// sign-in started in this tab; never on an ordinary open of the portal or a reload.

const ARRIVE_FLAG = 'pk-arrive';
const FRESH_MS = 10 * 60 * 1000;
let taken: boolean | null = null;

/** Called just before handing over to Google: the next signed-in load of this tab plays the arrival. */
export function markArrival(): void {
  try { sessionStorage.setItem(ARRIVE_FLAG, String(Date.now())); } catch { /* storage blocked: no arrival */ }
}

/** True for the first signed-in load after markArrival(), if Google sent the member back within ten
 *  minutes. Read once per page load, so React rendering twice cannot lose it. */
export function takeArrival(): boolean {
  if (taken !== null) return taken;
  try {
    const at = Number(sessionStorage.getItem(ARRIVE_FLAG));
    sessionStorage.removeItem(ARRIVE_FLAG);
    taken = at > 0 && Date.now() - at < FRESH_MS;
  } catch { taken = false; }
  return taken;
}

let finished = false;

/** True while a pending arrival has not played or been cancelled. The loading stages before it
 *  (session check, intro check, the shell's own code) show the arrival's ground instead of the
 *  "Connecting your workspace" panel, so sign-in runs straight into the Lid off. */
export function arrivalPending(): boolean {
  return !finished && takeArrival();
}

/** The arrival played, was skipped, or gave way to the intro or a joint lobby. */
export function finishArrival(): void {
  finished = true;
}
