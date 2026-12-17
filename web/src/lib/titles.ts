/**
 * Executive Council titles (migration 6700), such as Chief Executive Officer. A title is a name
 * only: it shows on the profile, the Members list and the member card and never changes what
 * anyone can do. Every active member can read who holds which title.
 */
import { supabase } from './supabase';
import { rows } from './data';

export type CouncilTitle = { title_code: string; name: string; description: string; status: string };
export type TitleHolder = { title_code: string; member_id: string; assigned_at: string };

export async function loadTitles(): Promise<{ titles: CouncilTitle[]; holders: TitleHolder[] }> {
  const [titles, holders] = await Promise.all([
    rows<CouncilTitle>(supabase.from('council_titles').select('title_code, name, description, status').order('name')),
    rows<TitleHolder>(supabase.from('member_council_titles').select('title_code, member_id, assigned_at').is('ended_at', null))
  ]);
  // Tolerate a reply that is not a list (as from the UI check's catch-all mock).
  return { titles: Array.isArray(titles) ? titles : [], holders: Array.isArray(holders) ? holders : [] };
}

/** A Managing Trustee with their own title is shown by it, not also as "Founder / Managing Trustee". */
export function rolesBesideTitles<T extends { roleCode: string }>(roles: T[], titles: string[]): T[] {
  return titles.includes('CEO & Managing Trustee') ? roles.filter((r) => r.roleCode !== 'managing_trustee') : roles;
}

/** The names of the titles a member holds, in name order. */
export function titlesOf(memberId: string, data: { titles: CouncilTitle[]; holders: TitleHolder[] } | null | undefined): string[] {
  if (!data) return [];
  const codes = new Set(data.holders.filter((h) => h.member_id === memberId).map((h) => h.title_code));
  return data.titles.filter((t) => codes.has(t.title_code)).map((t) => t.name);
}
