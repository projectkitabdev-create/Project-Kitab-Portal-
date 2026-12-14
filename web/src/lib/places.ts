/** Shared by the Places page, its map and the pipeline summary in Reports. */

export const STAGES = ['Signal', 'Scout', 'Set up', 'Pilot', 'Sustain', 'Grow'];
export const stageName = (n: number | null) => (n === null ? '' : `${n} ${STAGES[n] ?? ''}`);

export const DAYS: [string, string][] = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
export const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '');
const dayList = (d: string[] | null) => (d ?? []).map((k) => DAYS.find(([v]) => v === k)?.[1] ?? k).join(', ');
export const driveTimes = (r: { drive_days: string[] | null; drive_from: string | null; drive_to: string | null }) =>
  [dayList(r.drive_days), r.drive_from ? `${hhmm(r.drive_from)} to ${hhmm(r.drive_to)}` : ''].filter(Boolean).join(' · ');

/** One row of api.places_overview. */
export type PlaceRow = {
  place_id: string; kind: string; parent_id: string | null; name: string; stage: number | null; stage_entered_on: string | null;
  paused: boolean; paused_reason: string | null; lead_name: string | null; area: string | null; poc_member_id: string | null;
  poc_name: string | null; drive_days: string[] | null; drive_from: string | null; drive_to: string | null; status: string;
  gate: string | null; gate_status: string | null; checkin_due: string | null; partner_name: string | null; can_edit: boolean;
  sites: number | null; next_drive: string | null;
};

// ---- Pins (migration 8200) ----

export type LatLng = [number, number];
export type Pin = { place_id: string; lat: number; lng: number };

/** The same box as the places_pin_india constraint. */
export const inIndiaBox = (lat: number, lng: number) => lat >= 6 && lat <= 37.6 && lng >= 68 && lng <= 97.5;

export const googleMapsUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
export const directionsUrl = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

/** "19.076, 72.8777", as Google Maps copies it; null when it is not two numbers. */
export function parsePair(text: string): LatLng | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
