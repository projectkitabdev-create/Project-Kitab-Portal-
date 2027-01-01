/** Shared by the Applicants page and the public apply page (migration 20270203000100). */
export type AgeBand = 'under_18' | '18_24' | '25_34' | '35_plus';
export const AGE_BANDS: Record<AgeBand, string> = { under_18: 'Under 18', '18_24': '18 to 24', '25_34': '25 to 34', '35_plus': '35 or over' };

const IST = { timeZone: 'Asia/Kolkata' } as const;
/** "Tue 5 Jan, 4:30 pm", always India time. */
export const slotTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-GB', { ...IST, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}, ${d.toLocaleTimeString('en-US', { ...IST, hour: 'numeric', minute: '2-digit' }).toLowerCase()}`;
};
export const longDate = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00+05:30`).toLocaleDateString('en-GB', { ...IST, day: 'numeric', month: 'long', year: 'numeric' });
/** Today in India, as YYYY-MM-DD. */
export const todayIst = () => new Date().toLocaleDateString('en-CA', IST);

/** Start times from one clock time to another on one day, each `minutes` long. */
export function timesBetween(day: string, from: string, to: string, minutes: number): string[] {
  const end = new Date(`${day}T${to}:00+05:30`).getTime();
  const out: string[] = [];
  for (let t = new Date(`${day}T${from}:00+05:30`).getTime(); t + minutes * 60_000 <= end && out.length < 41; t += minutes * 60_000) out.push(new Date(t).toISOString());
  return out;
}

/* /apply has no account of its own. Google sends people back to the front page, so this remembers,
   for this tab, that they set out from /apply. */
const FROM_APPLY = 'pk-from-apply';
export const markFromApply = () => { try { sessionStorage.setItem(FROM_APPLY, '1'); } catch { /* private mode */ } };
export function isApplyPage(): boolean {
  if (/^\/apply(\/|$)/.test(location.pathname)) return true;
  const back = location.pathname === '/' && /[?&](code|error)=/.test(location.search);
  try { if (sessionStorage.getItem(FROM_APPLY)) { sessionStorage.removeItem(FROM_APPLY); return back; } } catch { /* private mode */ }
  return false;
}
