/** Days as yyyy-mm-dd in India, and how Today says them. */
export const indiaDay = (at: string | number | Date = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(at));
const num = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
export const daysTo = (iso: string) => num(iso) - num(indiaDay());
export const addDays = (iso: string, n: number) => new Date((num(iso) + n) * 864e5).toISOString().slice(0, 10);
export const say = (iso: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Intl.DateTimeFormat('en-IN', { ...o, timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));
export const clock = (at: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(at));
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "Today", "Tomorrow", "In 6 days", "3 days late". */
export function whenIs(iso: string): string {
  const d = daysTo(iso);
  return d < 0 ? `${plural(-d, 'day')} late` : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d <= 14 ? `In ${d} days` : say(iso, { day: 'numeric', month: 'short' });
}
