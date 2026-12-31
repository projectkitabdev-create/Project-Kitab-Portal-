/**
 * What the member profile (/members?person=) loads. It adds no access: every part is read with the
 * viewer's own rights, through the same tables and functions as the page that already shows it, and a
 * part the viewer has no right to is never asked for. The database still decides what comes back.
 */
import { supabase } from './supabase';
import { rows, rpc } from './data';
import { inGroup, useCanSeeCouncil, useCanSeeMembers, useHrDepartments } from './access';
import { useProfile, useSession } from './session';
import { loadTitles } from './titles';
import type { Leave } from '../pages/Leaves';

export type FileAccess = {
  me: string; records: boolean; hrDepartments: string[]; hrLead: boolean; council: boolean; votes: boolean;
  work: boolean; drives: boolean; hours: boolean; onboarding: boolean; signsOff: boolean; leave: boolean;
  allFlags: boolean; conduct: boolean; complaints: boolean; audit: boolean;
};

export function useFileAccess(): FileAccess {
  const profile = useProfile();
  const { can } = useSession();
  const records = useCanSeeMembers();
  const council = useCanSeeCouncil();
  const hrDepartments = useHrDepartments();
  const has = (role: string) => profile.roles.some((r) => r.roleCode === role);
  const hr = hrDepartments.length > 0;
  return {
    me: profile.member.memberId, records, hrDepartments, council,
    hrLead: has('hr_admin'), votes: has('executive_council') && can('admin.members.manage'),
    work: can('work.read.all'), drives: can('work.assign.all'), hours: can('hr.volunteering.read') || hr,
    onboarding: can('hr.onboarding.read') || hr, signsOff: can('hr.onboarding.review') || hr,
    leave: inGroup(profile, 'leave_viewer') || hr,
    allFlags: can('hr.members.read') || can('operations.read.all'),
    conduct: can('hr.members.read') || inGroup(profile, 'board') || hr,
    complaints: has('hr_admin') || has('executive_council'), audit: can('hr.audit.read') || council
  };
}

/** Integrated Operations has no member records, but reads everyone's work, leave and activity. */
export function useCanSeeWorkFiles(): boolean {
  const { can } = useSession();
  const roles = useProfile().roles;
  return can('work.read.all') && roles.some((r) => r.roleCode === 'integrated_operations' || r.roleCode === 'integrated_operations_director');
}

export type Person = {
  id: string; name: string; status: string; tier: string | null; appointed: boolean;
  departments: { id: string; role: string }[]; roles: { roleCode: string; departmentId: string | null }[];
};
export type Flag = { member_id: string; last_activity_at: string | null; inactive: boolean; check_in_due: string | null; no_shows: number; on_no_show_list: boolean };
export type Conduct = { noteId: string; memberId: string; driveTitle: string; severity: string; whatHappened: string; status: string; recordedAt: string; decisionNote: string | null; canDecide: boolean };
export type Complaint = { complaint_id: string; ref: string; title: string; status: string; filed_at: string; outcome: string | null; against_member_id: string | null; filed_by_member_id: string };
type Open = { member_id: string; status: string; due_date: string | null };

/** India's date, as the database counts days and months. */
export const istDay = (at: string | number | Date = Date.now()) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const isLate = (t: { status: string; due_date: string | null }) => !!t.due_date && t.due_date < istDay() && !['approved', 'cancelled', 'submitted'].includes(t.status);

async function people(a: FileAccess, activeDepartments: string[]): Promise<Person[]> {
  if (!a.records) {
    type Row = { member_id: string; display_name: string; member_type: string; tier: string | null; department_role: string };
    const found = new Map<string, Person>();
    const lists = await Promise.all(activeDepartments.map((d) => rpc<Row[]>('department_roster', { p_department_id: d })));
    lists.forEach((list, i) => list.forEach((m) => {
      const p = found.get(m.member_id) ?? { id: m.member_id, name: m.display_name, status: 'active', tier: m.tier, appointed: m.member_type === 'appointed_role', departments: [], roles: [] };
      p.departments.push({ id: activeDepartments[i], role: m.department_role });
      found.set(m.member_id, p);
    }));
    return [...found.values()];
  }
  const [members, departments, roles] = await Promise.all([
    rows<{ member_id: string; display_name: string; member_type: string; status: string; tier: string | null; primary_department_id: string | null }>(
      supabase.from('members').select('member_id, display_name, member_type, status, tier, primary_department_id').neq('status', 'invited')),
    rows<{ member_id: string; department_id: string; department_role: string }>(supabase.from('member_departments').select('member_id, department_id, department_role')),
    rows<{ member_id: string; role_code: string; department_id: string | null }>(supabase.from('role_assignments').select('member_id, role_code, department_id').is('revoked_at', null))
  ]);
  return members.filter((m) => m.status !== 'invited').map((m) => ({
    id: m.member_id, name: m.display_name, status: m.status, tier: m.tier, appointed: m.member_type === 'appointed_role',
    departments: departments.filter((d) => d.member_id === m.member_id).map((d) => ({ id: d.department_id, role: d.department_role }))
      .sort((x, y) => Number(y.id === m.primary_department_id) - Number(x.id === m.primary_department_id)),
    roles: roles.filter((r) => r.member_id === m.member_id).map((r) => ({ roleCode: r.role_code, departmentId: r.department_id }))
  }));
}

/** Everyone the viewer may open, and what is waiting on the viewer about each of them. */
export async function loadPeople(a: FileAccess, activeDepartments: string[]) {
  const none = <T,>() => Promise.resolve([] as T[]);
  const [list, leaves, flags, runs, open, conduct, complaints, appointments, approvals, titles] = await Promise.all([
    people(a, activeDepartments),
    a.leave ? rpc<Leave[]>('leaves') : none<Leave>(),
    a.allFlags ? rpc<Flag[]>('member_activity_flags')
      : Promise.all(a.hrDepartments.map((d) => rpc<Flag[]>('member_activity_flags', { p_department_id: d }))).then((x) => x.flat()),
    a.onboarding ? rows<{ member_id: string; review_status: string; member_completed_at: string | null }>(
      supabase.from('onboarding_runs').select('member_id, review_status, member_completed_at').eq('review_status', 'pending_hr_or_department_review')) : none<never>(),
    a.work ? rows<Open>(supabase.from('work_assignments').select('member_id, status, due_date').eq('is_demo', false).in('status', ['assigned', 'in_progress', 'submitted', 'changes_requested'])) : none<Open>(),
    a.conduct ? rpc<Conduct[]>('conduct_notes') : none<Conduct>(),
    a.complaints ? rows<Complaint>(supabase.from('complaints').select('complaint_id, ref, title, status, filed_at, outcome, against_member_id, filed_by_member_id').not('against_member_id', 'is', null).order('filed_at', { ascending: false })) : none<Complaint>(),
    a.votes ? rows<{ request_id: string; target_member_id: string; requested_by_member_id: string; status: string }>(
      supabase.from('appointment_requests').select('request_id, target_member_id, requested_by_member_id, status').eq('status', 'pending_approval')) : none<never>(),
    a.votes ? rows<{ request_id: string; member_id: string }>(supabase.from('appointment_approvals').select('request_id, member_id').eq('member_id', a.me)) : none<never>(),
    loadTitles()
  ]);
  return {
    people: list, leaves, flags, titles, conduct,
    runs: runs.filter((r) => r.review_status === 'pending_hr_or_department_review'),
    open: open.filter((t) => !['approved', 'cancelled'].includes(t.status)),
    // Someone who filed a complaint can read their own row; that is not the same as handling it.
    complaints: complaints.filter((c) => a.hrLead || c.filed_by_member_id !== a.me),
    appointments: appointments.filter((r) => r.status === 'pending_approval' && r.requested_by_member_id !== a.me
      && !approvals.some((v) => v.request_id === r.request_id && v.member_id === a.me))
  };
}
export type People = Awaited<ReturnType<typeof loadPeople>>;

type Task = { assignment_id: string; ref: string; title: string; status: string; due_date: string | null; updated_at: string; member_id: string };
type Sent = { assignment_id: string; submitted_at: string; reviewed_at: string | null; review_status: string; member_id: string };
type Entry = { approved_hours: number; status: string; reviewed_at: string | null; member_id: string };
type Rsvp = { drive_id: string; status: string; outcome: string | null; member_id: string };
type Drive = { drive_id: string; title: string; starts_at: string; status: string };
type Kpi = { period: string; mark: string | null; member_id: string };
type Event = { created_at: string; event_type: string; target_member_id: string | null };
type Intern = { member_id: string; started_on: string; planned_end_on: string; status: string; supervisor_member_id: string };

/** The last six calendar months in India, newest first, as "2026-12". */
export function lastMonths(): string[] {
  const [y, m] = istDay().split('-').map(Number);
  return Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}

/** One person's record, only the parts this viewer may read. A null part is one they may not. */
export async function loadFile(a: FileAccess, p: Person) {
  const id = p.id, from = `${lastMonths()[5]}-01`, since = `${from}T00:00:00+05:30`;
  const no = Promise.resolve(null);
  const mine = <T extends { member_id: string }>(list: T[]) => list.filter((x) => x.member_id === id);
  const [tasks, sent, entries, attended, kpis, events, interns, skills] = await Promise.all([
    a.work ? rows<Task>(supabase.from('work_assignments').select('assignment_id, ref, title, status, due_date, updated_at, member_id').eq('member_id', id).eq('is_demo', false).neq('status', 'cancelled').order('updated_at', { ascending: false }).limit(500)) : no,
    a.work ? rows<Sent>(supabase.from('work_submissions').select('assignment_id, submitted_at, reviewed_at, review_status, member_id').eq('member_id', id).eq('review_status', 'approved').gte('reviewed_at', since)) : no,
    a.hours ? rows<Entry>(supabase.from('volunteering_entries').select('approved_hours, status, reviewed_at, member_id').eq('member_id', id).in('status', ['approved', 'adjusted']).gte('reviewed_at', since)) : no,
    a.drives ? rows<Rsvp>(supabase.from('drive_rsvps').select('drive_id, status, outcome, member_id').eq('member_id', id).eq('status', 'going').limit(200)).then(async (list) => {
      const went = mine(list).filter((r) => r.status === 'going');
      if (!went.length) return [];
      const drives = await rows<Drive>(supabase.from('drives').select('drive_id, title, starts_at, status').in('drive_id', went.map((r) => r.drive_id)));
      return went.flatMap((r) => { const d = drives.find((x) => x.drive_id === r.drive_id); return d && d.status !== 'cancelled' ? [{ ...d, outcome: r.outcome }] : []; })
        .sort((x, y) => y.starts_at.localeCompare(x.starts_at));
    }) : no,
    a.hrLead ? rows<Kpi>(supabase.from('member_kpi_items').select('period, mark, member_id').eq('member_id', id).gte('period', from)) : no,
    a.audit ? rows<Event>(supabase.from('audit_log').select('created_at, event_type, target_member_id').eq('target_member_id', id).order('created_at', { ascending: false }).limit(60)) : no,
    a.records ? rows<Intern>(supabase.from('internships').select('member_id, started_on, planned_end_on, status, supervisor_member_id').eq('member_id', id).neq('status', 'closed')) : no,
    a.drives ? Promise.all(p.departments.map((d) => rpc<{ member_id: string; skills: string; days: string[] }[]>('department_skills', { p_department_id: d.id })))
      .then((x) => x.flat().find((s) => s.member_id === id) ?? { skills: '', days: [] as string[] }) : no
  ]);
  return {
    tasks: tasks && mine(tasks), sent: sent && mine(sent).filter((s) => s.review_status === 'approved' && s.reviewed_at),
    entries: entries && mine(entries).filter((e) => e.status === 'approved' || e.status === 'adjusted'), drives: attended,
    kpis: kpis && mine(kpis), events: events && events.filter((e) => e.target_member_id === id),
    intern: interns ? mine(interns)[0] ?? null : null, skills
  };
}
export type MemberFile = Awaited<ReturnType<typeof loadFile>>;
