/**
 * How a planned post will look once it is out (docs/departments/social-media-marketing.md, "Post preview").
 * Plain sums only, so the screen (components/PostPreview.tsx) just draws them.
 *
 * Instagram's limits are from Meta's own reference (read 2 Jan 2027): pictures between 4:5 and 1.91:1,
 * 30 hashtags, 20 @ tags, Reels at 9:16, and every slide cropped to the shape of the first. Where a caption
 * is cut is not published by either network; those numbers are what most guides report.
 */
export type Network = 'instagram' | 'linkedin';
export type Shape = { kind: 'picture' | 'video'; ratio: number | null };   // width ÷ height; null until it has loaded
export type Note = { stop: boolean; text: string };

export const TALLEST = 4 / 5;
export const WIDEST = 1.91;
export const GRID = 3 / 4;
const CLOSE = 0.02;   // a hair's difference in shape is not worth a word
const FOLD: Record<Network, { chars: number; lines: number }> = { instagram: { chars: 125, lines: 2 }, linkedin: { chars: 140, lines: 3 } };

/** The part of a caption people see before pressing "more", or null when all of it shows. */
export function foldCaption(caption: string, network: Network): string | null {
  const { chars, lines } = FOLD[network];
  const text = caption.trim();
  let cut = text.split('\n').slice(0, lines).join('\n');
  const letters = Array.from(cut);
  if (letters.length > chars) {
    cut = letters.slice(0, chars).join('');
    const space = cut.search(/\s+\S*$/);
    if (space > chars * 0.6) cut = cut.slice(0, space);
  }
  cut = cut.trimEnd();
  return cut === text ? null : cut;
}

/** A text in pieces, its hashtags and @ tags apart. No lookbehind: older iPhones cannot read one. */
export function splitTags(text: string): { text: string; tag: boolean }[] {
  const out: { text: string; tag: boolean }[] = [];
  let from = 0;
  for (const m of text.matchAll(/(^|[^\p{L}\p{N}\p{M}_/&])(#[\p{L}\p{N}\p{M}_]+|@[\p{L}\p{N}\p{M}_]+(?:\.[\p{L}\p{N}\p{M}_]+)*)/gu)) {
    const start = m.index + m[1].length;
    if (start > from) out.push({ text: text.slice(from, start), tag: false });
    out.push({ text: m[2], tag: true });
    from = start + m[2].length;
  }
  if (from < text.length) out.push({ text: text.slice(from), tag: false });
  return out;
}
const count = (text: string, mark: string) => splitTags(text).filter((p) => p.tag && p.text.startsWith(mark)).length;

/** The shape Instagram shows every slide in: the first picture's, kept inside what it accepts. */
export const feedShape = (shapes: Shape[]) => Math.min(WIDEST, Math.max(TALLEST, shapes[0]?.ratio ?? 1));

/** What to look at before this goes out. `stop` marks what the network would refuse. */
export function postNotes(network: Network, caption: string, shapes: Shape[]): Note[] {
  const notes: Note[] = [];
  const say = (stop: boolean, text: string) => notes.push({ stop, text });
  if (network === 'instagram') {
    const name = (i: number) => (shapes.length > 1 ? `Picture ${i + 1}` : 'The picture');
    if (!shapes.length) say(true, 'Instagram needs a picture or a video.');
    const frame = feedShape(shapes);
    shapes.forEach(({ kind, ratio }, i) => {
      if (ratio === null) return;
      if (kind === 'video') {
        if (Math.abs(ratio / (9 / 16) - 1) > 0.05) say(false, 'The video is not 9:16, so Instagram crops it or adds empty space.');
      } else if (ratio < TALLEST - CLOSE) say(true, `${name(i)} is too tall. Crop it to 4:5 or wider.`);
      else if (ratio > WIDEST + CLOSE) say(true, `${name(i)} is too wide. Crop it to 1.91:1 or narrower.`);
      else if (i > 0 && Math.abs(ratio / frame - 1) > CLOSE) say(false, `${name(i)} loses its ${ratio > frame ? 'sides' : 'top and bottom'}: every slide takes the shape of the first.`);
    });
    const tags = count(caption, '#');
    if (tags > 30) say(true, `${tags} hashtags. Instagram takes 30 at most.`);
    else if (tags > 5) say(false, `${tags} hashtags. Instagram is reported to allow only 5 now, so keep the best five.`);
    const people = count(caption, '@');
    if (people > 20) say(true, `${people} @ tags. Instagram takes 20 at most.`);
    if (/https?:\/\/|www\./i.test(caption)) say(false, 'Nobody can tap a link in an Instagram caption. Put it in the profile and say so.');
  }
  return notes;
}
