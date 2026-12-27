import { useEffect, useState } from 'react';
import { rpc } from './data';
import { supabase } from './supabase';
import { preparePhoto } from './card';

/**
 * Meet the team (migration 9100; spec docs/departments/meet-the-team.md).
 * The team is a list of seats in three groups. api.meet_team() returns everything the page and
 * the tour need; managers (Council, Trustee, HR) change it through the team_* functions.
 * Team photos live in the private bucket "team-photos", read by every active member.
 */
export type TeamGroup = 'council' | 'operations' | 'campaigns' | 'leads';
export type Seat = {
  seatId: string; group: TeamGroup; title: string; position: number; open: boolean;
  memberId: string | null; name: string | null; photoPath: string | null;
  ask: string | null; about: string | null; since: string;
};
export type PastEntry = { pastId: string; memberId: string; name: string; group: TeamGroup; title: string; since: string; until: string; photoPath: string | null };
export type TeamChange = {
  version: number; kind: 'add' | 'replace'; seatId: string; group: TeamGroup; title: string;
  memberId: string; previousMemberId: string | null; previousName: string | null; at: string;
};
export type Team = {
  version: number; seenVersion: number | null; toured: boolean; canManage: boolean;
  mine: { ask: string | null; about: string | null } | null;
  seats: Seat[]; past: PastEntry[]; changes: TeamChange[];
};

export const GROUPS: { id: TeamGroup; name: string; blurb: string }[] = [
  { id: 'council', name: 'Executive Council', blurb: 'Sets direction, approves big decisions and appoints leads.' },
  { id: 'operations', name: 'Integrated Operations', blurb: 'Keeps every department moving together, week to week.' },
  { id: 'campaigns', name: 'Campaigns team', blurb: 'Plans and runs the campaigns, from first idea to the last report.' },
  { id: 'leads', name: 'Department leads', blurb: 'Run a department and review its work. Ask them first.' }
];
export const groupName = (g: TeamGroup) => GROUPS.find((x) => x.id === g)?.name ?? g;

/** Seats with a current holder, in page order. Open seats stay off the tour. */
export const filled = (t: Team) => t.seats.filter((s) => !s.open && s.memberId);
/** What this member has not seen yet: the whole tour, the changes since last time, or nothing. */
export function pendingTour(t: Team): 'full' | 'changes' | null {
  if (!filled(t).length) return null;
  if (!t.toured) return 'full';
  return t.changes.length ? 'changes' : null;
}

// ---------------------------------------------------------------- the state --
// One copy for the rail badge, the tour and the page; any change reloads it everywhere.
const CHANGED = 'pk-team-changed';
let cache: Team | null = null;
let inflight: Promise<Team> | null = null;

/** Fills in anything missing, so a partial answer can never break the portal around it. */
function normalise(t: Partial<Team>): Team {
  return { version: t.version ?? 0, seenVersion: t.seenVersion ?? null, toured: t.toured ?? true, canManage: t.canManage ?? false,
    mine: t.mine ?? null, seats: t.seats ?? [], past: t.past ?? [], changes: t.changes ?? [] };
}

export function loadTeam(force = false): Promise<Team> {
  if (cache && !force) return Promise.resolve(cache);
  if (inflight && !force) return inflight;
  inflight = rpc<Team>('meet_team').then((raw) => { const t = normalise(raw); cache = t; inflight = null; window.dispatchEvent(new Event(CHANGED)); return t; },
    (e) => { inflight = null; throw e; });
  return inflight;
}

/** The team, kept current: null while loading or if it cannot be read (the portal never waits on it). */
export function useTeam(): Team | null {
  const [team, setTeam] = useState<Team | null>(cache);
  useEffect(() => {
    const read = () => setTeam(cache);
    window.addEventListener(CHANGED, read);
    loadTeam().then(read, () => undefined);
    return () => window.removeEventListener(CHANGED, read);
  }, []);
  return team;
}

export async function markSeen(version: number) {
  await rpc('team_mark_seen', { p_version: version });
  await loadTeam(true);
}

// ---------------------------------------------------------------- photos --
const BUCKET = 'team-photos';
const urlCache = new Map<string, { url: string; at: number }>();
const TTL = 50 * 60_000;

/** Signed links for these team photos, by path. */
export function useTeamPhotos(paths: (string | null | undefined)[]): Record<string, string> {
  const key = [...new Set(paths.filter(Boolean) as string[])].sort().join('|');
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) { setUrls({}); return; }
    let live = true;
    const want = key.split('|');
    const read = () => Object.fromEntries(want.flatMap((p) => { const c = urlCache.get(p); return c ? [[p, c.url]] : []; }));
    setUrls(read());
    const stale = want.filter((p) => { const c = urlCache.get(p); return !c || Date.now() - c.at > TTL; });
    if (stale.length) {
      void supabase.storage.from(BUCKET).createSignedUrls(stale, 3600).then(({ data }) => {
        (data ?? []).forEach((s, i) => { if (s.signedUrl) urlCache.set(stale[i], { url: s.signedUrl, at: Date.now() }); });
        if (live) setUrls(read());
      });
    }
    return () => { live = false; };
  }, [key]);
  return urls;
}

/** Uploads a team photo for a member (managers only), records it, then deletes the one it replaced. */
export async function saveTeamPhoto(memberId: string, file: File) {
  const photo = await preparePhoto(file);
  const path = `${memberId}/${crypto.randomUUID()}.jpg`;
  const store = supabase.storage.from(BUCKET);
  const { error } = await store.upload(path, photo, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
  if (error) throw new Error('PHOTO_UPLOAD_FAILED');
  let previous: string | null = null;
  try {
    previous = (await rpc<{ previousPath: string | null }>('team_set_photo', { p_member: memberId, p_path: path })).previousPath;
  } catch (e) {
    await store.remove([path]);
    throw e;
  }
  if (previous) await store.remove([previous]);
  void centreFaces();
}

let centring = false;
/** Finds the face in each team photo not looked at yet, so the volunteer portal can centre it
    (managers only). Quiet: if it cannot run here, the photo shows whole and it is tried again later. */
export async function centreFaces(): Promise<void> {
  if (centring) return;
  centring = true;
  try {
    const tried = new Set<string>();
    for (;;) {
      const path = (await rpc<string[]>('team_faces_due')).find((p) => !tried.has(p));
      if (!path) return;
      tried.add(path);
      const { data } = await supabase.storage.from(BUCKET).download(path);
      if (!data) continue;
      const { findFace } = await import('./faceFinder');
      const face = await findFace(data);
      await rpc('team_set_face', { p_path: path, p_x: face?.x ?? null, p_y: face?.y ?? null, p_size: face?.size ?? null });
    }
  } catch { /* tried again the next time a manager opens the page */ } finally { centring = false; }
}

export async function clearTeamPhoto(memberId: string) {
  const { previousPath } = await rpc<{ previousPath: string | null }>('team_clear_photo', { p_member: memberId });
  if (previousPath) await supabase.storage.from(BUCKET).remove([previousPath]);
}

// --------------------------------------------------------------- managing --
/** invited: they have an invitation but have not signed in yet. They can hold a seat all the same. */
export interface Candidate { memberId: string; name: string; invited?: boolean }
export const teamCandidates = () => rpc<Candidate[]>('team_candidates');
export const addSeat = (group: TeamGroup, title: string, member: string, announce: boolean) =>
  rpc('team_add_seat', { p_group: group, p_title: title, p_member: member, p_announce: announce });
export const replaceHolder = (seat: string, member: string, announce: boolean) =>
  rpc('team_replace_holder', { p_seat: seat, p_member: member, p_announce: announce });
export const removeSeat = (seat: string) => rpc('team_remove_seat', { p_seat: seat });
export const reorderSeats = (group: TeamGroup, ids: string[]) => rpc('team_reorder', { p_group: group, p_seat_ids: ids });
export const setSeatTitle = (seat: string, title: string) => rpc('team_set_title', { p_seat: seat, p_title: title });
export const removePast = (past: string) => rpc('team_remove_past', { p_past: past });
export const clearLines = (member: string) => rpc('team_clear_lines', { p_member: member });
export const setTeamLines = (ask: string, about: string) => rpc('set_team_lines', { p_ask: ask, p_about: about });
/** "Mar 2024" */
export function monthYear(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

// ------------------------------------------------------------- "New" stickers --
// The people a change deck just introduced keep a "New" sticker on the page until the member's
// next visit (this browser tab's session).
const NEW_KEY = 'pk-team-new';
export function rememberNew(ids: string[]) {
  if (!ids.length) return;
  try { sessionStorage.setItem(NEW_KEY, JSON.stringify(ids)); } catch { /* storage blocked */ }
}
export function newIds(): Set<string> {
  try { return new Set(JSON.parse(sessionStorage.getItem(NEW_KEY) ?? '[]') as string[]); } catch { return new Set(); }
}
