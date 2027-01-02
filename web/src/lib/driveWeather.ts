/**
 * Rain and heat on a drive (docs/departments/volunteer-management.md, "Drive weather").
 * The browser asks Open-Meteo, which is free for non-profits and needs no key. It is sent the drive's
 * hours and its pin rounded to about 1 km: no title, no names, no member. Its terms ask for a link
 * beside every forecast shown.
 */
export const WEATHER_DAYS = 7;
const HOUR = 3600e3;
const KEEP_MS = 30 * 60e3;

export type WeatherWarning = { kind: 'storm' | 'rain' | 'heat'; title: string; advice: string };
export type DriveForecast = { low: number; high: number; feels: number; rainMm: number; rainChance: number; warnings: WeatherWarning[] };
type Hourly = Record<'temperature_2m' | 'apparent_temperature' | 'precipitation' | 'precipitation_probability' | 'weather_code', (number | null)[]>;

/** India keeps one time all year, 5:30 ahead of UTC. */
const indiaHour = (ms: number) => `${new Date(ms + 5.5 * HOUR).toISOString().slice(0, 13)}:00`;
const numbers = (list: (number | null)[] | undefined) => (list ?? []).filter((n): n is number => typeof n === 'number');

/** Our own limits: cautious, because children are there and many sessions are outdoors. */
export function readForecast(h: Hourly): DriveForecast | null {
  const temps = numbers(h.temperature_2m), feel = numbers(h.apparent_temperature), rain = numbers(h.precipitation);
  if (!temps.length || !rain.length) return null;
  const high = Math.max(...temps), feels = Math.max(high, ...feel), rainMm = rain.reduce((a, b) => a + b, 0), rainChance = Math.max(0, ...numbers(h.precipitation_probability));
  const warnings: WeatherWarning[] = [];
  if (numbers(h.weather_code).some((c) => c >= 95)) warnings.push({ kind: 'storm', title: 'Thunderstorm possible', advice: 'Stay indoors, or move the drive to another day.' });
  if (rainMm >= 15 || Math.max(...rain) >= 7.5) warnings.push({ kind: 'rain', title: 'Heavy rain likely', advice: 'Have an indoor space ready, check the way there, and keep the books covered.' });
  else if (rainMm >= 2 || (rainMm >= 0.5 && rainChance >= 60)) warnings.push({ kind: 'rain', title: 'Rain likely', advice: 'Have an indoor space ready, and keep the books covered.' });
  if (feels >= 41 || high >= 40) warnings.push({ kind: 'heat', title: 'Very hot', advice: 'Stay indoors, or move to early morning. Water for everyone, with a break every 20 minutes.' });
  else if (feels >= 37) warnings.push({ kind: 'heat', title: 'Hot', advice: 'Find shade, bring water for everyone and take breaks.' });
  return { low: Math.round(Math.min(...temps)), high: Math.round(high), feels: Math.round(feels), rainMm: Math.round(rainMm * 10) / 10, rainChance, warnings };
}

type When = { lat?: number | null; lng?: number | null; starts_at: string; ends_at: string };
export const inForecast = (d: When, now = Date.now()) => new Date(d.ends_at).getTime() > now && new Date(d.starts_at).getTime() - now <= WEATHER_DAYS * 24 * HOUR;

const kept = new Map<string, { at: number; answer: Promise<DriveForecast | null> }>();

/** From the hour before the start, when people travel, to the end. Null when there is no forecast. */
export function driveForecast(d: When): Promise<DriveForecast | null> {
  const ask = new URLSearchParams({
    latitude: Number(d.lat).toFixed(2), longitude: Number(d.lng).toFixed(2),
    hourly: 'temperature_2m,apparent_temperature,precipitation,precipitation_probability,weather_code', timezone: 'Asia/Kolkata',
    // Each hour's rain is what fell in the hour before it.
    start_hour: indiaHour(new Date(d.starts_at).getTime()), end_hour: indiaHour(new Date(d.ends_at).getTime() + HOUR - 1)
  }).toString();
  const had = kept.get(ask);
  if (had && Date.now() - had.at < KEEP_MS) return had.answer;
  const answer = fetch(`https://api.open-meteo.com/v1/forecast?${ask}`, { referrerPolicy: 'no-referrer', credentials: 'omit' })
    .then(async (r) => (r.ok ? readForecast(((await r.json()) as { hourly: Hourly }).hourly) : null))
    .catch(() => null)
    .then((f) => { if (!f) kept.delete(ask); return f; });
  kept.set(ask, { at: Date.now(), answer });
  return answer;
}
