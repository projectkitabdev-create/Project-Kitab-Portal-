/* Screens are written as templates. h`…` escapes every value put into it, so a name, a drive title
   or a briefing can never become markup. Only another h`…`, or raw() on our own drawings, passes. */
export class Html { constructor(readonly text: string) {} }
export type Part = Html | string | number | false | null | undefined | Part[];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (v: Part): string =>
  v === false || v === null || v === undefined ? '' : v instanceof Html ? v.text : Array.isArray(v) ? v.map(out).join('') : esc(String(v));

export const raw = (s: string): Html => new Html(s);
export const h = (t: TemplateStringsArray, ...values: Part[]): Html => new Html(t.reduce((all, s, i) => all + out(values[i - 1]) + s));
