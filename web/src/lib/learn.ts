/** Learn: teaching modules and pre-drive instructions (docs/LEARN.md, migration 20270118000100). */
export type LearnStep = { name: string; minutes: number | null; text: string };
export type LearnHindi = { title: string; goal: string; bring: string; steps: string[] };
/** One approved version, as api.learn and api.learn_desk return it. */
export type LearnVersion = {
  versionId: string; itemId: string; kind: 'module' | 'instruction'; title: string; topic: string; ageGroup: string | null;
  goal: string; bring: string; steps: LearnStep[]; hindi: LearnHindi | null; driveUrl: string | null;
};
/** live: in use now. False for a version only the reader's own drive still uses. */
export type LearnItem = LearnVersion & { live: boolean; read: boolean };
export type LearnLibrary = { items: LearnItem[] };

export const AGES = ['5-7', '8-10', '11-14'];
export const ageWords = (a: string | null) => (a ? `Ages ${a.replace('-', ' to ')}` : 'All ages');
export const minutesOf = (v: { steps: LearnStep[] }) => v.steps.reduce((n, s) => n + (s.minutes ?? 0), 0);
/** The module's words in one language. Hindi is complete or absent (app.learn_hindi). */
export function inWords(v: LearnVersion, hindi: boolean): { title: string; goal: string; bring: string; steps: LearnStep[] } {
  return hindi && v.hindi ? { ...v.hindi, steps: v.steps.map((s, i) => ({ ...s, text: v.hindi!.steps[i] })) } : v;
}
/** Only Google Drive and Docs links are ever opened, whatever the server sends. */
export const safeDriveUrl = (url: string | null) => (url && /^https:\/\/(drive|docs)\.google\.com\//.test(url) ? url : null);
