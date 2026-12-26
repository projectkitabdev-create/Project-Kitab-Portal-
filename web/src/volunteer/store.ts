import { isPractice, rpc } from './server';
import { messageFor } from '../lib/errors';
import { isNetworkFailure, readSaved, saveRead } from '../lib/offline';
import type { MyVolunteer, VolunteerNotice } from '../lib/volunteer';
import type { LearnItem, LearnLibrary } from '../lib/learn';
import type { Drives } from './model';

/* The volunteer's drives, kept on the phone so the ticket and briefing open with no signal. Four
   answers (I'm coming, I've read the briefing, I've read the module, I'm running late) can be given with no signal: they wait here
   and go out when the connection is back. Joining and leaving always need a connection, because
   someone else may take the place. Everything is cleared on sign-out (lib/offline.ts). */

export type Answer = { fn: 'volunteer_confirm_drive' | 'volunteer_read_briefing' | 'volunteer_running_late' | 'learn_read';
  /** The drive, or for learn_read the version of the module. */
  driveId: string; minutes?: number; at: string };
export type Loaded = { data: Drives; mine: MyVolunteer | null; news: VolunteerNotice[] | null; learn: LearnItem[]; savedAt: number | null; waiting: Answer[]; refused: string | null };

const DRIVES = 'volunteer-drives';
const LEARN = 'volunteer-learn';
const WAITING = 'volunteer-waiting';
const readWaiting = async (): Promise<Answer[]> => (await readSaved<Answer[]>(WAITING))?.data ?? [];

const send = (a: Answer) => a.fn === 'learn_read' ? rpc(a.fn, { p_version_id: a.driveId }) : rpc(a.fn, { p_drive_id: a.driveId, ...(a.minutes ? { p_minutes: a.minutes } : {}) });

/** Shows an answer on the ticket before the server has it. */
function withAnswers(data: Drives, answers: Answer[]): Drives {
  if (!answers.length) return data;
  return { ...data, drives: data.drives.map((x) => {
    const d = x.module && answers.some((a) => a.fn === 'learn_read' && a.driveId === x.module!.versionId) ? { ...x, module: { ...x.module, read: true } } : x;
    const own = d.mine ? answers.filter((a) => a.driveId === d.driveId) : [];
    if (!own.length) return d;
    const mine = { ...d.mine! };
    for (const a of own) {
      if (a.fn === 'volunteer_confirm_drive') mine.confirmedAt ??= a.at;
      if (a.fn === 'volunteer_read_briefing') mine.briefedAt ??= a.at;
      if (a.fn === 'volunteer_running_late') mine.lateMinutes = a.minutes ?? null;
    }
    return { ...d, mine };
  }) };
}

const withRead = (items: LearnItem[], answers: Answer[]) => items.map((i) => (answers.some((a) => a.fn === 'learn_read' && a.driveId === i.versionId) ? { ...i, read: true } : i));
const keptLearn = async () => (await readSaved<LearnItem[]>(LEARN))?.data ?? [];
/** What there is to read. Paused accounts are refused it; a failure never hides the ticket. */
async function learn(): Promise<LearnItem[]> {
  try {
    const { items } = await rpc<LearnLibrary>('learn');
    if (!isPractice()) await saveRead(LEARN, items);
    return items;
  } catch (e) { return isNetworkFailure(e) ? keptLearn() : []; }
}

let sending: Promise<string | null> | null = null;
/** Sends what is waiting, oldest first. Returns the reason if the server refused one. */
function flush(): Promise<string | null> {
  sending ??= (async () => {
    let refused: string | null = null;
    for (;;) {
      const [next] = await readWaiting();
      if (!next) return refused;
      try { await send(next); } catch (e) {
        if (isNetworkFailure(e)) return refused;
        refused = messageFor(e, 'One of your saved answers could not be sent.');
      }
      await saveRead(WAITING, (await readWaiting()).slice(1));
    }
  })().finally(() => { sending = null; });
  return sending;
}

/** The drives saved on this phone, with any answers still waiting to go. */
export async function saved(): Promise<Loaded | null> {
  if (isPractice()) return null;
  const kept = await readSaved<Drives>(DRIVES);
  if (!kept) return null;
  const waiting = await readWaiting();
  return { data: withAnswers(kept.data, waiting), mine: null, news: null, learn: withRead(await keptLearn(), waiting), savedAt: kept.savedAt, waiting, refused: null };
}

/** Fresh drives, or the ones saved on this phone when there is no signal. Null: nothing to show. */
export async function load(): Promise<Loaded> {
  if (isPractice()) {
    return { data: await rpc<Drives>('volunteer_drives'), mine: await rpc<MyVolunteer>('my_volunteer'), news: await rpc<VolunteerNotice[]>('volunteer_notices'), learn: await learn(), savedAt: null, waiting: [], refused: null };
  }
  try {
    const refused = await flush();
    const [data, mine, news, items] = await Promise.all([rpc<Drives>('volunteer_drives'), rpc<MyVolunteer>('my_volunteer'),
      rpc<VolunteerNotice[]>('volunteer_notices').catch(() => null), learn()]);   // the ticket never waits for the list of updates
    await saveRead(DRIVES, data);
    const waiting = await readWaiting();
    return { data: withAnswers(data, waiting), mine, news, learn: withRead(items, waiting), savedAt: null, waiting, refused };
  } catch (e) {
    const kept = isNetworkFailure(e) ? await saved() : null;
    if (!kept) throw e;
    return kept;
  }
}

/** Gives an answer. True: sent. False: no signal, so it is saved and goes out later. */
export async function answer(a: Omit<Answer, 'at'>): Promise<boolean> {
  const full: Answer = { ...a, at: new Date().toISOString() };
  try { await send(full); return true; } catch (e) {
    if (!isNetworkFailure(e)) throw e;
    // A changed answer replaces the one still waiting.
    const others = (await readWaiting()).filter((w) => w.driveId !== a.driveId || w.fn !== a.fn);
    await saveRead(WAITING, [...others, full]);
    return false;
  }
}
