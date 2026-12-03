import { supabase } from './supabase';
import { rows } from './data';

/** The kinds of record that carry a reference (decisions R4 and R6). Complaints are kept out on purpose. */
export type RecordKind = 'task' | 'request' | 'issue' | 'campaign' | 'leave';

/** One row in the Records index, the same shape for every kind. */
export type RecordRow = {
  kind: RecordKind; id: string; ref: string; title: string; status: string;
  department: string | null; person: string | null; opened: string; due: string | null;
};

export type HistoryEvent = { at: string; event: string; actor: string | null; note: string | null; details: Record<string, string> };
export type History = { ref: string; kind: RecordKind; id: string; title: string; status: string; mine: boolean; events: HistoryEvent[] };

export const KIND_LABEL: Record<RecordKind, string> = { task: 'Task', request: 'Request', issue: 'Issue', campaign: 'Campaign', leave: 'Leave' };
export const KIND_PLURAL: Record<RecordKind, string> = { task: 'Tasks', request: 'Requests', issue: 'Issues', campaign: 'Campaigns', leave: 'Leave' };

/** Where each kind is worked on, for the "Open" link in a record's history. Someone else's task lives on the board. */
export function recordHome(kind: RecordKind, id: string, mine: boolean): string {
  if (kind === 'task') return mine ? `/work?task=${encodeURIComponent(id)}` : '/workspace';
  if (kind === 'request') return '/requests';
  if (kind === 'issue') return '/issues';
  if (kind === 'leave') return '/leaves';
  return '/campaigns';
}

/** The words a history line uses for each event; unknown events fall back to their code. */
const EVENT_WORDS: Record<string, string> = {
  'work.assigned': 'Assigned', 'work.started': 'Started', 'work.submitted': 'Submitted for review',
  'work.approved': 'Approved', 'work.changes_requested': 'Changes requested', 'work.cancelled': 'Cancelled',
  'work.stage_moved': 'Moved stage',
  'request.sent': 'Sent', 'request.accepted': 'Accepted', 'request.returned': 'Returned to the sender',
  'request.resent': 'Sent again', 'request.delivered': 'Delivered', 'request.withdrawn': 'Withdrawn',
  'issue.raised': 'Raised', 'issue.response': 'Responded', 'issue.escalated': 'Escalated',
  'issue.tagged_allowed': 'Board allowed it', 'issue.sent_back': 'Sent back', 'issue.settled': 'Settled',
  'campaign.created': 'Created', 'campaign.updated': 'Updated', 'campaign.milestone_created': 'Milestone added',
  'campaign.milestone_status_changed': 'Milestone updated', 'campaign.workstream_created': 'Deliverable added',
  'campaign.workstream_status_changed': 'Deliverable updated',
  'leave.requested': 'Asked for', 'leave.approved': 'Approved by HR', 'leave.declined': 'Declined by HR', 'leave.withdrawn': 'Withdrawn'
};
const LEVEL: Record<string, string> = { department: 'department', operations: 'Integrated Operations', io_director: 'IO Director', board: 'the board' };

export function eventWords(e: HistoryEvent): string {
  const base = EVENT_WORDS[e.event] ?? e.event.replace(/^[a-z]+\./, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const { from, to } = e.details ?? {};
  if (e.event === 'work.stage_moved' && to) return from ? `Moved from ${from} to ${to}` : `Moved to ${to}`;
  if (e.event === 'issue.escalated' && to) return `Escalated to ${LEVEL[to] ?? to}`;
  return base;
}

/** Strips characters that would break a PostgREST or() filter; the rest is matched as text. */
const clean = (q: string) => q.replace(/[,()%*\\"]/g, ' ').trim();

type TaskRow = { assignment_id: string; ref: string; title: string; status: string; department_id: string; assigned_at: string; due_date: string | null; members: { display_name: string } | null };
type RequestRow = { request_id: string; ref: string; title: string; status: string; to_department_id: string; sent_at: string; needed_by: string };
type IssueRow = { issue_id: string; ref: string; title: string; status: string; department_id: string; raised_at: string };
type LeaveRow = { leave_id: string; ref: string; kind: string; status: string; department_id: string | null; requested_at: string; starts_on: string; ends_on: string; members: { display_name: string } | null };
const LEAVE_KIND: Record<string, string> = { personal: 'Personal', medical: 'Medical', exams: 'Exams', family: 'Family', other: 'Other' };
const day = (d: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(d));
type CampaignRow = { campaign_id: string; ref: string; title: string; status: string; created_at: string; target_date: string };

/**
 * Reads one kind of record through RLS (only what this person may see), newest first.
 * `query` narrows by reference or title; `limit` keeps search quick.
 */
export async function loadRecords(kind: RecordKind, query = '', limit = 500): Promise<RecordRow[]> {
  const q = clean(query);
  const like = q ? `ref.ilike.%${q}%,title.ilike.%${q}%` : '';
  if (kind === 'task') {
    let b = supabase.from('work_assignments')
      .select('assignment_id, ref, title, status, department_id, assigned_at, due_date, members!work_assignments_member_id_fkey(display_name)');
    if (like) b = b.or(like);
    return (await rows<TaskRow>(b.order('ref_no', { ascending: false }).limit(limit))).map((r) => ({
      kind, id: r.assignment_id, ref: r.ref, title: r.title, status: r.status, department: r.department_id,
      person: r.members?.display_name ?? null, opened: r.assigned_at, due: r.due_date
    }));
  }
  if (kind === 'request') {
    let b = supabase.from('department_requests').select('request_id, ref, title, status, to_department_id, sent_at, needed_by');
    if (like) b = b.or(like);
    return (await rows<RequestRow>(b.order('ref_no', { ascending: false }).limit(limit))).map((r) => ({
      kind, id: r.request_id, ref: r.ref, title: r.title, status: r.status, department: r.to_department_id,
      person: null, opened: r.sent_at, due: r.needed_by
    }));
  }
  if (kind === 'issue') {
    let b = supabase.from('issues').select('issue_id, ref, title, status, department_id, raised_at');
    if (like) b = b.or(like);
    return (await rows<IssueRow>(b.order('ref_no', { ascending: false }).limit(limit))).map((r) => ({
      kind, id: r.issue_id, ref: r.ref, title: r.title, status: r.status, department: r.department_id,
      person: null, opened: r.raised_at, due: null
    }));
  }
  if (kind === 'leave') {
    // Leaves have no title; the reference and the member's name are what people search by.
    let b = supabase.from('leaves').select('leave_id, ref, kind, status, department_id, requested_at, starts_on, ends_on, members!leaves_member_id_fkey(display_name)');
    if (q) b = b.ilike('ref', `%${q}%`);
    return (await rows<LeaveRow>(b.order('ref_no', { ascending: false }).limit(limit))).map((r) => ({
      kind, id: r.leave_id, ref: r.ref, title: `${LEAVE_KIND[r.kind] ?? r.kind} leave, ${day(r.starts_on)} to ${day(r.ends_on)}`, status: r.status,
      department: r.department_id, person: r.members?.display_name ?? null, opened: r.requested_at, due: r.ends_on
    }));
  }
  let b = supabase.from('campaigns').select('campaign_id, ref, title, status, created_at, target_date');
  if (like) b = b.or(like);
  return (await rows<CampaignRow>(b.order('ref_no', { ascending: false }).limit(limit))).map((r) => ({
    kind, id: r.campaign_id, ref: r.ref, title: r.title, status: r.status, department: null,
    person: null, opened: r.created_at, due: r.target_date
  }));
}

/** Finds records of every kind by reference or title. A kind the person cannot read simply returns nothing. */
export async function searchRecords(query: string, perKind = 5): Promise<RecordRow[]> {
  if (clean(query).length < 2) return [];
  const kinds: RecordKind[] = ['task', 'request', 'issue', 'campaign', 'leave'];
  const found = await Promise.all(kinds.map((k) => loadRecords(k, query, perKind).catch(() => [] as RecordRow[])));
  return found.flat();
}

/** A CSV an auditor can open in any spreadsheet. Every cell is quoted; formulas are defused. */
export function toCsv(headers: string[], body: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [headers, ...body].map((r) => r.map(cell).join(',')).join('\r\n');
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
