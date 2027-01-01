import type { ComponentType } from 'react';
import { isNetworkFailure } from '../lib/offline';
import type { Who } from './who';

/* Every part of Today that belongs to a department is a tool (docs/TAILORED-TODAY.md). A tool is
   registered once, in TOOLS (tools.tsx): who it is for, which page it comes from, what it reads, and
   the numbers, alerts, shortcut and block it adds. Building a new department tool means adding one
   entry; the page lays itself out again. */

export type Num = { n: string | number; label: string; note?: string; tone?: 'ok' | 'late' };
export type Alert = { key: string; title: string; note?: string; late?: boolean; to: string };
export type View<D> = ComponentType<{ d: D; w: Who }>;

export type Tool<D = unknown> = {
  key: string;
  /** The menu page it comes from. Not in the member's menu: not on their Today. */
  page: string;
  /** Who it is for, among those who can open the page. */
  for: (w: Who) => boolean;
  /** The block that makes this department's page its own. It comes first. */
  own?: (w: Who) => boolean;
  /** Shown only while the department's own tool has nothing to show. */
  standIn?: boolean;
  /** Which column it sits in on a laptop. */
  col?: 'main' | 'side';
  /** Reads through the same rules as the page. Null: nothing to show, so no block. */
  load: (w: Who) => Promise<D | null>;
  numbers?: (d: D, w: Who) => Num[];
  alerts?: (d: D, w: Who) => Alert[];
  /** True on this tool's big day (a drive today): its block moves above the numbers. */
  big?: (d: D, w: Who) => boolean;
  shortcut?: (w: Who) => { label: string; to: string } | null;
  View: View<D>;
};
/** Keeps each tool's own types while the list holds them all. */
export const tool = <D,>(t: Tool<D>): Tool => t as unknown as Tool;

/** This person's tools, their own department's first. */
export function toolsFor(all: Tool[], w: Who): Tool[] {
  const mine = all.filter((t) => w.pages.has(t.page) && t.for(w));
  const own = mine.filter((t) => t.own?.(w));
  return [...own, ...mine.filter((t) => !own.includes(t))];
}

export type Loaded = Record<string, unknown>;
/** The tools with something to show. */
export function toolsWithData(tools: Tool[], loaded: Loaded | null, w: Who): Tool[] {
  const full = tools.filter((t) => loaded?.[t.key] != null);
  return full.some((t) => !t.standIn && t.own?.(w)) ? full.filter((t) => !t.standIn) : full;
}
/** One tool that cannot load leaves only its own block out. With no signal, the last saved page is used instead. */
export async function loadTools(tools: Tool[], w: Who): Promise<Loaded> {
  const parts = await Promise.all(tools.map((t) => t.load(w).catch((e) => { if (isNetworkFailure(e)) throw e; return null; })));
  return Object.fromEntries(tools.map((t, i) => [t.key, parts[i]]));
}
