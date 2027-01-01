import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useNeeds, type Need } from '../lib/needs';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useProfile, useSession } from '../lib/session';
import { rows, useLoad } from '../lib/data';
import { firstName } from '../lib/labels';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { departmentColour } from '../lib/departmentColours';
import { useNextStep } from '../lib/nextStep';
import { calLink, calSub, loadOrgCalendar, onDay as calOnDay } from '../lib/orgCalendar';
import { freshMilestone, hoursText, loadContribution, markMilestoneSeen, type Contribution } from '../lib/contribution';
import { applies } from '../lib/access';
import { closeGap, coinToTray, onScreen, snapshotRows } from '../lib/motion';
import { Notice } from '../components/Ui';
import { SkeletonList } from '../components/Skeleton';
import { OneTaskDrawer } from '../components/TaskPanel';
import { IosList, type IosRow } from '../components/IosList';
import { useIosPhone } from '../lib/ios';
import { useWho } from '../today/who';
import { loadTools, toolsFor, toolsWithData, type Num, type Tool } from '../today/registry';
import { TOOLS } from '../today/tools';
import { Numbers } from '../today/Numbers';
import { Folders } from '../today/Folders';
import { Guard, attempt } from '../today/Guard';
import { useLater } from '../today/later';
import '../styles/today.css';

type Assignment = { assignment_id: string; ref: string | null; member_id: string; department_id: string; title: string; status: string; priority: string | null; due_date: string | null; assigned_at: string };
type MyDrive = { drive_id: string; kind: string; title: string; starts_at: string; ends_at: string; status: string; department_id: string };
type MyRsvp = { drive_id: string; member_id: string; status: string; confirmed_at: string | null };
/** What Today lists under the week: things that happen, not tasks. */
const HAPPENS = ['date', 'reading', 'drive', 'meeting', 'chat'];

/** One thing in the box: a task, or a drive the member said they are going to. */
type Line =
  | { kind: 'task'; key: string; date: string | null; late: boolean; x: Assignment }
  | { kind: 'drive'; key: string; date: string; late: false; d: MyDrive; confirmed: boolean };
type Submission = { assignment_id: string; member_id: string; review_status: string; review_note: string | null; submitted_at: string; reviewed_at?: string | null; revision_number: number };
type OnbTemplate = { template_id: string; scope_type: string; scope_id: string };
type OnbItem = { template_id: string; item_id: string; title: string; required: boolean; sort_order: number };
type OnbRun = { member_id: string; status: string; review_status: string };
/** A coin in the week tray: work handed in, or a drive confirmed, in the last seven days. */
type Coin = { key: string; at: string; title: string; detail: string };

const OPEN = ['assigned', 'in_progress', 'changes_requested', 'submitted'];
const VERB: Record<string, string> = { changes_requested: 'Resume', in_progress: 'Continue', assigned: 'Start', submitted: 'View' };
const STATE: Record<string, { text: string; key: string }> = {
  changes_requested: { text: 'Changes requested', key: 'changes' }, in_progress: { text: 'In progress', key: 'doing' },
  assigned: { text: 'Not started', key: 'todo' }, submitted: { text: 'With your reviewer', key: 'review' }
};
const SOCKETS = 5;

/** A read that may be closed to this member: an empty list instead of a broken Home. */
const soft = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);

/** Today's date in India as yyyy-mm-dd, re-read every five minutes along with the greeting hour. */
function indiaNow() {
  const now = new Date();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { day, hour: get('hour') + get('minute') / 60 };
}
function useIndiaNow() {
  const [now, setNow] = useState(indiaNow);
  useEffect(() => { const id = window.setInterval(() => setNow(indiaNow()), 5 * 60 * 1000); return () => window.clearInterval(id); }, []);
  return now;
}

const greeting = (h: number) => (h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 16.5 ? 'Good afternoon' : 'Good evening');

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
const daysFrom = (today: string, iso: string) => dayNumber(iso.slice(0, 10)) - dayNumber(today);
const addDays = (iso: string, n: number) => new Date((dayNumber(iso) + n) * 864e5).toISOString().slice(0, 10);
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { ...o, timeZone: 'UTC' }).format(new Date(iso.slice(0, 10) + 'T00:00:00Z'));
const longToday = (iso: string) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const indiaDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
const indiaClock = (iso: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "3 days late", "Today", "Tomorrow", "Tue 15 Dec", or "No date". */
function whenText(today: string, iso: string | null) {
  if (!iso) return 'No date';
  const d = daysFrom(today, iso);
  return d < 0 ? `${plural(-d, 'day', 'days')} late` : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
}
/** When a coin was earned, as a short day: "Today", "Yesterday" or the weekday. */
function coinDay(today: string, at: string) {
  const d = daysFrom(today, indiaDay(at));
  return d === 0 ? 'Today' : d === -1 ? 'Yesterday' : fmt(indiaDay(at), { weekday: 'long' });
}

/**
 * Home, "The Geometry Box" (comp D, DESIGN.md › Layout › Home). The head says how much is in the
 * box, with today's date on a coin. Under it, a bento: the gold lid holds the one thing to do now
 * (late work first, then work sent back, then by due date) with the page's only primary button;
 * the teal lid shows the next seven days, and pressing a day shows only that day in the well; the
 * navy tray keeps what was handed in or confirmed in the last seven days as coins; the well holds
 * everything else as tiles, with work waiting on a reviewer folded at its foot. Onboarding is a
 * tile until HR signs it off, and a new milestone is a tile until the member closes it.
 * Every read is the member's own rows through RLS; a read they cannot make shows empty.
 *
 * A task tile or the gold lid's button opens the task in a drawer. Handing it in closes the drawer,
 * moves focus to the next tile (or the gold lid), and plays the coin into the tray; the data
 * reloads once the coin has landed, and the live region says "Handed in: <title>". When the tray
 * is scrolled out of sight (a low tile on a short laptop screen), a coin would land unseen, so the
 * usual stamped slip plays instead.
 */
export function HomePage() {
  const ios = useIosPhone();
  const profile = useProfile();
  const { can } = useSession();
  const { byId } = useDepartments();
  const now = useIndiaNow();
  const fallback = useNextStep();
  const me = profile.member.memberId;
  const seesWork = can('work.read.self');

  const { data, reload } = useLoad(async () => {
    const [assignments, submissions, contribution, templates, items, done, runs, rsvps] = await Promise.all([
      seesWork ? soft(rows<Assignment>(supabase.from('work_assignments').select('assignment_id, ref, member_id, department_id, title, status, priority, due_date, assigned_at').eq('member_id', me))) : Promise.resolve([] as Assignment[]),
      seesWork ? soft(rows<Submission>(supabase.from('work_submissions').select('assignment_id, member_id, review_status, review_note, submitted_at, reviewed_at, revision_number').eq('member_id', me).order('revision_number', { ascending: false }))) : Promise.resolve([] as Submission[]),
      loadContribution().catch(() => null as Contribution | null),
      soft(rows<OnbTemplate>(supabase.from('onboarding_templates').select('template_id, scope_type, scope_id').eq('status', 'published'))),
      soft(rows<OnbItem>(supabase.from('onboarding_template_items').select('template_id, item_id, title, required, sort_order').order('sort_order'))),
      soft(rows<{ template_id: string; item_id: string }>(supabase.from('onboarding_item_completions').select('template_id, item_id').eq('member_id', me))),
      soft(rows<OnbRun>(supabase.from('onboarding_runs').select('member_id, status, review_status').eq('member_id', me))),
      soft(rows<MyRsvp>(supabase.from('drive_rsvps').select('drive_id, member_id, status, confirmed_at').eq('member_id', me).eq('status', 'going')))
    ]);
    const mine = <T extends { member_id: string }>(list: T[]) => list.filter((x) => x.member_id === me);
    const going = mine(rsvps).filter((r) => r.status === 'going');
    const allDrives = going.length ? await soft(rows<MyDrive>(supabase.from('drives').select('drive_id, kind, title, starts_at, ends_at, status, department_id')
      .in('drive_id', going.map((r) => r.drive_id)))) : [];
    return { assignments: mine(assignments), submissions: mine(submissions), contribution, templates, items, done, run: mine(runs)[0] ?? null,
      rsvps: going, allDrives,
      drives: allDrives.filter((d) => d.status === 'open' && going.some((r) => r.drive_id === d.drive_id) && Date.parse(d.ends_at) > Date.now()) };
  }, [me, seesWork]);

  const today = now.day;
  // Whose page this is, and the tools that make it theirs (docs/TAILORED-TODAY.md).
  const who = useWho();
  const tools = toolsFor(TOOLS, who);
  const { data: loaded } = useLoad(() => loadTools(tools, who), [who.level, who.dept, who.divisionId, tools.map((t) => t.key).join()]);
  const live = toolsWithData(tools, loaded, who);
  const later = useLater(today);
  // What is on in the next fortnight (docs/ORG-CALENDAR.md). If it cannot load, the week still shows tasks.
  const { data: cal } = useLoad(() => loadOrgCalendar(today, addDays(today, 13)).catch(() => null), [today]);
  const happening = (cal?.items ?? []).filter((x) => HAPPENS.includes(x.type));

  // The task drawer, and the hand-in that plays the coin.
  const [opened, setOpened] = useState<{ id: string; from: 'focus' | 'tile' } | null>(null);
  const [said, setSaid] = useState<{ kind: 'ok'; text: string; coin: boolean } | null>(null);
  const wellRef = useRef<HTMLElement>(null);
  const afterRender = useRef<(() => void) | null>(null);
  useEffect(() => { const f = afterRender.current; afterRender.current = null; f?.(); }, [data]);
  /** A plain click opens the drawer; Ctrl, Cmd or a middle click still opens My work in a new tab. */
  const openFrom = (id: string, from: 'focus' | 'tile') => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    setOpened({ id, from });
  };
  async function handIn(x: { assignment_id: string; title: string }) {
    const from = opened?.from ?? 'tile';
    const well = wellRef.current;
    const source = from === 'focus' ? document.querySelector<HTMLElement>('.home .box-focus')
      : well?.querySelector<HTMLElement>(`[data-flip="${CSS.escape(x.assignment_id)}"] .tile`) ?? null;
    const sockets = [...document.querySelectorAll<HTMLElement>('.home .box-tray .socket')];
    const inTray = sockets.find((el) => !el.querySelector('.disc')) ?? sockets[sockets.length - 1] ?? null;
    // The tray if it shows, else the small socket by the list, else (phones) the tab where the work now waits.
    const socket = [inTray, ...document.querySelectorAll<HTMLElement>('.home .td-dish, .tabbar .tab:is([href="/work"], [href="/workspace"]) svg')].find((el) => onScreen(el)) ?? null;
    // Focus goes to the next tile (or the one before), else to the gold lid's button.
    const tiles = [...(well?.querySelectorAll<HTMLElement>('a.tile') ?? [])].filter((t) => t.getClientRects().length > 0);
    const at = source ? tiles.indexOf(source) : -1;
    const next = at >= 0 ? tiles[at + 1] ?? tiles[at - 1] ?? null : null;
    const lidButton = () => document.querySelector<HTMLElement>('.home .box-focus .btn-primary');
    const before = snapshotRows(well);
    // Clear the last message, so the same title handed in twice is announced twice.
    flushSync(() => { setOpened(null); setSaid(null); });
    (next ?? lidButton())?.focus({ preventScroll: true });
    const seen = onScreen(socket);
    const release = seen ? await coinToTray(source, socket) : () => undefined;
    // Once the reload has rendered: drop the stand-in disc, close the gap, settle focus, announce.
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      release();
      closeGap(wellRef.current, before);
      if (!next || !next.isConnected) lidButton()?.focus({ preventScroll: true });
      setSaid({ kind: 'ok', text: `Handed in: ${x.title}`, coin: seen });
    };
    afterRender.current = finish;
    await reload();
    requestAnimationFrame(finish);   // a reload that failed renders nothing new
  }
  const a = data?.assignments ?? [];
  const open = a.filter((x) => OPEN.includes(x.status));
  const isLate = (x: Assignment) => !!x.due_date && x.status !== 'submitted' && daysFrom(today, x.due_date) < 0;
  const overdue = open.filter(isLate);
  const waiting = open.filter((x) => x.status === 'submitted');
  const sentBack = open.filter((x) => x.status === 'changes_requested');
  const latestSub = (id: string) => data?.submissions.find((s) => s.assignment_id === id);

  // The one thing to do now: late work first, then work sent back, then by due date.
  const rank = (x: Assignment) => (isLate(x) ? 0 : x.status === 'changes_requested' ? 1 : 2);
  const todo = open.filter((x) => x.status !== 'submitted')
    .sort((x, y) => rank(x) - rank(y) || (x.due_date ?? '9999').localeCompare(y.due_date ?? '9999') || x.assigned_at.localeCompare(y.assigned_at));
  // "Do this later" moves a task behind the rest until tomorrow.
  todo.sort((x, y) => later.at(x.assignment_id) - later.at(y.assignment_id));
  // What waits on you as a leader (api.my_needs): the same feed as the rail's Needs you.
  const needs = useNeeds();
  // For someone who leads, other people's waiting comes before their own next task, unless theirs is late or sent back.
  const firstNeed = [...needs].sort((x, y) => later.at(x.key) - later.at(y.key))[0] ?? null;
  const ownFirst = !!todo[0] && (rank(todo[0]) < 2 && !later.has(todo[0].assignment_id) || !!firstNeed && later.has(firstNeed.key) && later.at(todo[0].assignment_id) < later.at(firstNeed.key));
  const leadNeed = who.kind !== 'own' && !ownFirst ? firstNeed : null;
  const top = leadNeed ? undefined : todo[0];

  // Everything in the box: tasks and the drives the member is going to, in date order.
  const lines: Line[] = [
    ...todo.map((x): Line => ({ kind: 'task', key: x.assignment_id, date: x.due_date, late: isLate(x), x })),
    ...(data?.drives ?? []).map((d): Line => ({ kind: 'drive', key: d.drive_id, date: indiaDay(d.starts_at), late: false, d,
      confirmed: !!data?.rsvps.find((r) => r.drive_id === d.drive_id)?.confirmed_at }))
  ].sort((x, y) => (x.date ?? '9999').localeCompare(y.date ?? '9999'));

  // The next seven days, plus Late. Pressing a day shows only that day in the well (decision 6).
  const [pick, setPick] = useState<string | null>(null);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const onDay = (iso: string) => lines.filter((l) => !l.late && l.date === iso);
  const weekLines = lines.filter((l) => !l.late && l.date !== null && daysFrom(today, l.date) >= 0 && daysFrom(today, l.date) <= 6);
  const dueThisWeek = weekLines.length;
  const picked = pick ? onDay(pick) : null;
  const countOn = (iso: string) => onDay(iso).filter((l) => l.kind === 'task').length + (cal ? happening.filter((x) => x.day === iso).length : onDay(iso).filter((l) => l.kind === 'drive').length);
  const whatsOn = pick ? happening.filter((x) => calOnDay(x, pick)) : happening.filter((x) => !x.endsAt || Date.parse(x.endsAt) > Date.now()).slice(0, 3);

  // The well: everything except the one on the gold lid, as Due now, This week and Later.
  const rest = (picked ?? lines).filter((l) => !(l.kind === 'task' && l.x === top));
  // One list, in the order to do it. What is more than a week away folds under Later.
  const daysTo = (l: Line) => (l.date ? daysFrom(today, l.date) : 99);
  const soon = picked ? rest : rest.filter((l) => l.late || daysTo(l) <= 7);
  const further = picked ? [] : rest.filter((l) => !soon.includes(l));

  // One sentence on what needs attention; overdue in bold.
  const summary: ReactNode = !seesWork ? 'Your role has no assigned work. Your Inbox has what is addressed to you.'
    : open.length === 0 ? 'Nothing is assigned to you right now. New work from your head arrives in your Inbox.'
    : overdue.length || sentBack.length
      ? <>You have {overdue.length > 0 && <b>{plural(overdue.length, 'overdue task', 'overdue tasks')}</b>}{overdue.length > 0 && sentBack.length > 0 && ' and '}{sentBack.length > 0 && plural(sentBack.length, 'change request', 'change requests')}.{overdue.length ? '' : ' Everything else is on time.'}</>
      : dueThisWeek ? `${plural(dueThisWeek, 'thing is', 'things are')} due this week. Nothing is late.` : 'Nothing is late or due this week.';

  // The week tray: work handed in (and not sent back since) and drives confirmed, in the last seven days.
  const c = data?.contribution ?? null;
  const weekAgo = Date.now() - 7 * 864e5;
  const coins: Coin[] = [
    ...a.flatMap((x): Coin[] => {
      const s = latestSub(x.assignment_id);
      if (!s || s.review_status === 'changes_requested' || Date.parse(s.submitted_at) < weekAgo) return [];
      const credit = c?.credits.find((w) => w.assignmentId === x.assignment_id);
      const detail = s.review_status === 'approved' ? `Approved${credit?.reviewer ? ` by ${credit.reviewer}` : ''}` : 'With your reviewer';
      return [{ key: `w-${x.assignment_id}`, at: s.submitted_at, title: x.title, detail }];
    }),
    ...(data?.rsvps ?? []).flatMap((r): Coin[] => {
      const d = data?.allDrives.find((v) => v.drive_id === r.drive_id);
      return d && r.confirmed_at && Date.parse(r.confirmed_at) >= weekAgo ? [{ key: `d-${r.drive_id}`, at: r.confirmed_at, title: d.title, detail: 'You confirmed you’re coming' }] : [];
    })
  ].sort((x, y) => y.at.localeCompare(x.at));

  // The rare moment: a milestone reached in the last fortnight, until the member closes it.
  const [closedLevel, setClosedLevel] = useState<number | null>(null);
  const moment = c ? freshMilestone(me, c.milestones) : null;
  const showMoment = moment && moment.level !== closedLevel ? moment : null;

  // Onboarding stays on Home until HR has signed it off.
  const onb = (() => {
    if (!data || data.run?.review_status === 'approved' || data.run?.status === 'completed') return null;
    const mineT = data.templates.filter((t) => applies(t, profile)).map((t) => t.template_id);
    const required = data.items.filter((i) => i.required && mineT.includes(i.template_id));
    if (!required.length) return null;
    const doneKeys = new Set(data.done.map((d) => `${d.template_id}/${d.item_id}`));
    const left = required.filter((i) => !doneKeys.has(`${i.template_id}/${i.item_id}`));
    return { total: required.length, done: required.length - left.length, next: left[0]?.title ?? null };
  })();

  const ready = !!data;
  const dept = (id: string) => <span className="dept" style={{ '--c': departmentColour(byId, id) } as CSSProperties}>{departmentName(byId, id)}</span>;
  const pickLabel = pick ? fmt(pick, { weekday: 'long', day: 'numeric', month: 'long' }) : '';

  // One sentence under the greeting. The gold card says what the first thing is.
  const lead: ReactNode = !ready ? '\u00a0' : leadNeed ? (needs.length > 1 ? 'Other people are waiting on you. Start with the first.' : 'Someone is waiting on you.') : !top && who.kind !== 'own' ? 'Here is where things stand.' : !top ? summary
    : overdue.length > 1 ? <><b>{overdue.length} tasks are late.</b> Start with the first.</>
    : overdue.length === 1 ? 'One thing is late. The rest can wait until it’s done.'
    : sentBack.length ? 'Your reviewer asked for changes.' : 'Nothing is late. Here is what’s next.';
  const hello = greeting(now.hour).replace(/^Good /, '').replace(/^./, (ch) => ch.toUpperCase());

  // What else the tools want done, and the numbers: the department's own first, then the person's.
  const allAlerts = live.flatMap((t) => attempt(() => t.alerts?.(loaded![t.key], who) ?? [], []))
    .filter((x) => !needs.some((n) => n.to === x.to));   // already said by Needs you
  // With no task and nobody waiting, a tool's first alert is the thing to do now.
  const leadAlert = !top && !leadNeed && ready ? allAlerts[0] ?? null : null;
  const alerts = allAlerts.filter((x) => x !== leadAlert);
  const others = needs.filter((x) => x !== leadNeed);
  const own: Num[] = !ready || !seesWork ? [] : [
    { n: waiting.length, label: 'with a reviewer' },
    ...(c ? [{ n: hoursText(c.totals.hours), label: 'approved so far', note: c.nextMilestone ? `${hoursText(Math.max(0, c.nextMilestone.hours - c.totals.hours))} to ${c.nextMilestone.title}` : undefined }] : []),
    { n: todo.length, label: todo.length === 1 ? 'task to do' : 'tasks to do', note: overdue.length ? `${overdue.length} late` : 'nothing late', tone: overdue.length ? 'late' as const : 'ok' as const },
    ...(c ? [{ n: c.totals.tasks, label: c.totals.tasks === 1 ? 'task finished' : 'tasks finished' }] : [])
  ];
  const fromTools = who.level === 'tier_1' ? [] : live.flatMap((t) => attempt(() => t.numbers?.(loaded![t.key], who) ?? [], []));
  const numbers = !loaded ? [] : [...fromTools.slice(0, who.kind === 'own' ? 2 : 4), ...own].slice(0, 4);
  const show = (t: Tool) => <Guard key={t.key}><t.View d={loaded![t.key]} w={who} /></Guard>;
  const big = live.filter((t) => attempt(() => t.big?.(loaded![t.key], who) ?? false, false));
  const main = live.filter((t) => t.col !== 'side' && !big.includes(t));
  const side = live.filter((t) => t.col === 'side' && !big.includes(t));
  const shortcuts = tools.flatMap((t) => t.shortcut?.(who) ?? []).slice(0, 2);
  const canWait = (leadNeed ? needs.length + todo.length : todo.length) > 1;

  const goldLid = leadNeed ? (
          <section className="lid lid--gold daylit box-focus" aria-labelledby="focus-heading">
            <div className="box-focus-top">
              <span className="box-knob" aria-hidden="true">{ICON.work}</span>
              <span className="status-pill">{leadNeed.label}</span>
            </div>
            <h2 id="focus-heading">{leadNeed.reason.replace(/^./, (ch) => ch.toUpperCase())}</h2>
            {waited(leadNeed) >= 1 && <p className="box-focus-meta"><span>The oldest has waited {plural(waited(leadNeed), 'day', 'days')}</span></p>}
            <div className="box-focus-act">
              <Link className="btn btn-primary" to={leadNeed.to}>Open</Link>
              {canWait && <button type="button" className="td-later" onClick={() => later.add(leadNeed.key)}>Do this later</button>}
            </div>
          </section>
        ) : top ? (
          <section className="lid lid--gold daylit box-focus" aria-labelledby="focus-heading">
            <div className="box-focus-top">
              <span className="box-knob" aria-hidden="true">{ICON.work}</span>
              <TaskState x={top} today={today} late={isLate(top)} />
              <span className="box-focus-when"><DueSlip date={top.due_date} today={today} late={isLate(top)} /></span>
            </div>
            <h2 id="focus-heading">{top.title}</h2>
            <p className="box-focus-meta">
              {top.ref && <span className="ref">{top.ref}</span>}
              {dept(top.department_id)}
              <span>{isLate(top) ? `Due ${fmt(top.due_date!, { weekday: 'short', day: 'numeric', month: 'short' })}` : whenText(today, top.due_date)}</span>
              {top.priority === 'high' && <span className="box-flag">High priority</span>}
            </p>
            {top.status === 'changes_requested' && latestSub(top.assignment_id)?.review_note && (
              <p className="box-note"><b>Reviewer:</b> “{latestSub(top.assignment_id)!.review_note}”</p>
            )}
            <div className="box-focus-act">
              <Link className="btn btn-primary" to={`/work?task=${encodeURIComponent(top.assignment_id)}`} aria-label={`${VERB[top.status]}: ${top.title}`}
                onClick={ios ? undefined : openFrom(top.assignment_id, 'focus')}>{VERB[top.status]}</Link>
              {canWait && <button type="button" className="td-later" onClick={() => later.add(top.assignment_id)}>Do this later</button>}
            </div>
          </section>
        ) : leadAlert ? (
          <section className="lid lid--gold daylit box-focus" aria-labelledby="focus-heading">
            <div className="box-focus-top"><span className="box-knob" aria-hidden="true">{ICON.work}</span></div>
            <h2 id="focus-heading">{leadAlert.title}</h2>
            {leadAlert.note && <p className="box-focus-meta"><span>{leadAlert.note}</span></p>}
            <div className="box-focus-act"><Link className="btn btn-primary" to={leadAlert.to}>Open</Link></div>
          </section>
        ) : (
          <section className="lid lid--gold daylit box-focus is-clear" aria-labelledby="focus-heading">
            <span className="box-knob" aria-hidden="true">{ICON.check}</span>
            <h2 id="focus-heading">{ready ? (who.kind === 'own' ? 'Nothing in your box.' : 'You’re all clear.') : 'Opening your box…'}</h2>
            {ready && <>
              <p>{who.kind !== 'own' ? 'No task of yours is open, and nobody is waiting on you.' : seesWork ? 'When someone gives you work, it lands on this lid first.' : 'Your role has no assigned work.'}</p>
              <div className="box-focus-act"><Link className="btn btn-primary" to={fallback.to}>{fallback.action}</Link></div>
            </>}
          </section>
        );
  // Two columns that end together: with many blocks, the last one and the coins move beside.
  const hasTray = who.kind === 'own' || a.length > 0;
  const beside = main.length > 2 || (main.length > 1 && !side.length && !hasTray) ? [...main.slice(-1), ...side] : side;
  const trayBeside = main.length > 1 && side.length < 2;
  const trayLid = hasTray && (
        <section className="lid lid--navy nightlit box-tray" aria-labelledby="tray-heading">
          <div className="box-lid-head">
            <h2 id="tray-heading">Handed in</h2>
            <span>{ready && `${coins.length} done`}{coins.length > SOCKETS ? ` · ${coins.length - SOCKETS} more` : ''}</span>
          </div>
          <ol className="sockets" aria-label={`${plural(coins.length, 'thing', 'things')} finished in the last seven days`}>
            {Array.from({ length: SOCKETS }, (_, i) => {
              const coin = coins.slice(0, SOCKETS).reverse()[i];
              return <li key={i} className="socket" data-slot={coin?.key}>{coin && <><span className="disc">{ICON.check}</span><span className="disc-ring" /></>}</li>;
            })}
          </ol>
          {coins.length ? (
            <ol className="box-done">
              {coins.slice(0, 3).map((k) => <li key={k.key}><b>{k.title}</b><span>{coinDay(today, k.at)} · {k.detail}</span></li>)}
            </ol>
          ) : ready ? <p className="box-empty">What you hand in lands here as a coin.</p> : <SkeletonList count={2} label="Loading what you handed in" />}
          <Link className="box-more" to="/volunteering?view=record">Your full record</Link>
        </section>
  );
  const daysLid = (
        <section className="lid lid--teal daylit box-days" aria-labelledby="days-heading">
          <div className="box-lid-head">
            <h2 id="days-heading">This week</h2>
            <Link className="on-all" to="/schedule">Calendar</Link>
          </div>
          <ol>
            {week.map((iso, i) => {
              const n = countOn(iso);
              const wd = i === 0 ? 'Today' : fmt(iso, { weekday: 'short' });
              return <DayCell key={iso} label={wd} num={String(+iso.slice(8, 10))} n={n} today={i === 0}
                name={`${i === 0 ? 'Today' : fmt(iso, { weekday: 'long' })} ${+iso.slice(8, 10)}: ${n ? `${plural(n, 'thing', 'things')}` : 'nothing'}`}
                pressed={pick === iso} onPick={() => setPick(pick === iso ? null : iso)} />;
            })}
          </ol>
          {whatsOn.length > 0 ? (
            <ul className="week-on" aria-label={pick ? `On ${pickLabel}` : 'Coming up'}>
              {whatsOn.map((x) => {
                const to = calLink(x);
                const day = x.day < today ? today : x.day;
                const soonNow = !!x.url && !!x.startsAt && Date.parse(x.startsAt) - Date.now() < 15 * 60e3;
                return (
                  <li key={x.id}>
                    <b>{pick ? (x.startsAt ? indiaClock(x.startsAt) : 'All day') : day === today ? 'Today' : fmt(day, { weekday: 'short', day: 'numeric' })}</b>
                    <span>{to ? <Link to={to}>{x.title}</Link> : x.title}<small>{!pick && x.startsAt ? `${indiaClock(x.startsAt)} · ` : ''}{calSub(x)}</small></span>
                    {soonNow && <a className="on-join" href={x.url!} target="_blank" rel="noopener noreferrer">Join<span className="visually-hidden"> {x.title}</span></a>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="week-none">{!cal ? ' ' : pick ? 'No meetings or drives that day.' : 'No meetings, drives or dates in the next two weeks.'}</p>}
        </section>
  );

  const line = (l: Line) => <li key={l.key} data-flip={l.key}><Row l={l} today={today} onOpen={openFrom(l.key, 'tile')} /></li>;

  if (ios) {
    const taskRow = (x: Assignment): IosRow => ({
      key: x.assignment_id, title: x.title, date: x.due_date, late: isLate(x), dot: departmentColour(byId, x.department_id),
      sub: isLate(x) ? whenText(today, x.due_date) : STATE[x.status].text, to: `/work?task=${encodeURIComponent(x.assignment_id)}`
    });
    const row = (l: Line): IosRow => l.kind === 'task' ? taskRow(l.x) : {
      key: l.key, title: l.d.title, date: l.date, sub: `${indiaClock(l.d.starts_at)} · ${l.confirmed ? 'Going, confirmed' : 'Going'}`, to: '/drives'
    };
    const needRows: IosRow[] = [
      ...others.map((x): IosRow => ({ key: x.key, title: x.label, sub: x.reason, count: x.count > 99 ? '99+' : x.count, to: x.to })),
      ...alerts.map((x): IosRow => ({ key: x.key, title: x.title, sub: x.note ?? '', to: x.to, late: x.late })),
      ...(onb ? [{ key: 'onboarding', title: 'Onboarding', sub: onb.next ? `Next: ${onb.next}` : 'Waiting for HR to sign it off.', count: `${onb.done}/${onb.total}`, to: '/onboarding' }] : [])
    ];
    return (
      <div className="page page-wide home">
        <header className="ios-title">
          <p className="ios-hi">{longToday(today).replace(/ \d{4}$/, '')}</p>
          <h1 id="welcome-heading" data-bar="Today">{hello}, {firstName(profile.member.displayName)}.</h1>
          <p className="td-who"><i aria-hidden="true" style={{ background: who.dept ? departmentColour(byId, who.dept) : 'var(--teal)' }} />{who.title}</p>
        </header>
        <div className="ios-lids">{goldLid}{seesWork && daysLid}</div>
        {ready && <>
          {rest.length > 0 && <section aria-label={picked ? pickLabel : 'Then'}><h2 className="ios-head">{picked ? pickLabel : 'Then'}</h2><IosList rows={rest.map(row)} /></section>}
          {picked && !rest.length && <p className="ios-empty">Nothing else is due that day.</p>}
          {!picked && waiting.length > 0 && <section aria-label="With your reviewer"><h2 className="ios-head">With your reviewer</h2><IosList rows={waiting.map(taskRow)} /></section>}
          {!picked && needRows.length > 0 && <section aria-label="Needs you"><h2 className="ios-head">Needs you</h2><IosList rows={needRows} /></section>}
        </>}
        <div className="today">{big.map(show)}<Numbers list={numbers} />{main.map(show)}{side.map(show)}<Guard><Folders w={who} /></Guard></div>
      </div>
    );
  }

  return (
    <div className="page page-wide home">
      <header className="page-header home-head">
        <h1 id="welcome-heading">{hello}, {firstName(profile.member.displayName)}.</h1>
        <p className="home-summary"><span className="td-who"><i aria-hidden="true" style={{ background: who.dept ? departmentColour(byId, who.dept) : 'var(--teal)' }} />{who.title}</span> <span>{lead}</span></p>
        <nav className="home-quick" aria-label="Shortcuts">
          {shortcuts.map((s) => <Link key={s.label} className="btn btn-secondary" to={s.to}>{s.label}</Link>)}
          <Link className="btn btn-secondary" to="/volunteering?new=1">Log hours</Link>
          <Link className="btn btn-secondary" to="/leaves?new=1">Ask for leave</Link>
        </nav>
        <p className="visually-hidden">Today is {longToday(today)}.</p>
      </header>

      <div className={`today is-${who.level}`}>
        <div className="td-top">
        {/* The gold lid: the one thing to do now. */}
        {goldLid}
        {/* The well: everything else, as tiles. */}
        <section ref={wellRef} className="well box-rest" aria-labelledby="rest-heading">
          <div className="box-rest-head">
            <h2 id="rest-heading">{picked ? pickLabel : 'After that'}</h2>
            {picked ? <button type="button" className="btn btn-text btn-sm" onClick={() => setPick(null)}>Show everything</button>
              : seesWork && (
                <span className="td-all">
                  {/* Where a coin lands when the tray is further down the page. */}
                  {(open.length > 0 || coins.length > 0) && <span className="socket td-dish" aria-hidden="true">{coins.length > 0 && <span className="disc">{ICON.check}</span>}</span>}
                  <Link to="/work">All my work ({open.length})</Link>
                </span>
              )}
          </div>
          {showMoment && !picked && (
            <div className="box-moment">
              <span className="box-seal" aria-hidden="true">{ICON.star}</span>
              <span className="box-t"><b>Milestone {showMoment.level}: {showMoment.title}</b>
                <span className="box-sub">{hoursText(showMoment.hours)} of approved volunteering. Thank you. <Link to="/volunteering?view=record">See your record</Link></span></span>
              <button type="button" className="btn btn-text btn-sm" onClick={() => { markMilestoneSeen(me, showMoment.level); setClosedLevel(showMoment.level); }}>Close</button>
            </div>
          )}
          {!ready ? <SkeletonList count={4} label="Loading your work" /> : <>
            <ul className="after-list">
              {soon.filter((l) => l.late).map(line)}
              {!picked && others.map((x) => <li key={x.key}><NeedRow x={x} /></li>)}
              {!picked && alerts.map((x) => <li key={x.key}><Link className="tile after-row" to={x.to}><b>{x.title}</b>{x.note && <span className={`after-when${x.late ? ' is-late' : ''}`}>{x.note}</span>}</Link></li>)}
              {onb && !picked && (
                <li><Link className="tile after-row" to="/onboarding"><b>{onb.next ? `Onboarding: ${onb.next}` : 'Onboarding'}</b><span className="after-when">{onb.next ? `${onb.done} of ${onb.total} done` : 'With HR'}</span></Link></li>
              )}
              {soon.filter((l) => !l.late).map(line)}
            </ul>
            {soon.length === 0 && !(!picked && (others.length > 0 || alerts.length > 0 || onb)) && (
              <p className="box-empty">{picked ? 'Nothing else is due that day.' : top || leadNeed || leadAlert ? 'Nothing else this week.' : 'Nothing is waiting.'}</p>
            )}
            {further.length > 0 && (
              <details className="box-fold">
                <summary>Later ({further.length})</summary>
                <ul className="after-list">{further.map(line)}</ul>
              </details>
            )}
            {waiting.length > 0 && !picked && (
              <details className="box-fold">
                <summary>With your reviewer ({waiting.length})</summary>
                <ul className="after-list">{waiting.map((x) => line({ kind: 'task', key: x.assignment_id, date: x.due_date, late: false, x }))}</ul>
              </details>
            )}
          </>}
        </section>
        </div>

        {/* The department's own day (a drive today) comes before the numbers. */}
        {big.map(show)}
        <Numbers list={numbers} />

        <div className="td-cols">
          <div>
            {!loaded && tools.length > 0 && <section className="td-card"><SkeletonList count={4} label="Loading your department" /></section>}
            {(beside === side ? main : main.slice(0, -1)).map(show)}
        {/* The navy tray: what was handed in this week, as coins in sockets. */}
            {!trayBeside && trayLid}
          </div>
          <div>
            {daysLid}
            {beside.map(show)}
            {trayBeside && trayLid}
          </div>
        </div>
        <Guard><Folders w={who} /></Guard>
      </div>
      <Notice notice={said} celebratesItself={said?.coin !== false} />
      {opened && <OneTaskDrawer id={opened.id} me={me} onClose={() => setOpened(null)} onSubmitted={(x) => void handIn(x)} />}
    </div>
  );
}

/** Whole days the oldest one has waited. */
const waited = (x: Need) => (x.oldestAt ? Math.max(0, Math.floor((Date.now() - Date.parse(x.oldestAt)) / 864e5)) : 0);

/** One kind of thing waiting on you: what to do, and how long the oldest has waited. */
function NeedRow({ x }: { x: Need }) {
  const days = waited(x);
  return (
    <Link className="tile after-row" to={x.to}>
      <b>{x.reason.replace(/^./, (c) => c.toUpperCase())}</b>
      {days >= 2 && <span className="after-when">Waiting {days} days</span>}
    </Link>
  );
}

const svg = (d: ReactNode, w = 2.4) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ICON = {
  check: svg(<path d="M5 12.5l4.2 4.2L19 7" />, 2.6),
  work: svg(<><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M8 12h8M8 16h5" /></>, 2),
  star: svg(<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />, 2),
  chev: <svg className="box-go" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
};

/** The due date as a small slip: the day number over the month, coral-edged when late. */
function DueSlip({ date, today, late }: { date: string | null; today: string; late: boolean }) {
  const days = date ? daysFrom(today, date) : null;
  return (
    <span className={`due${late ? ' is-late' : days !== null && days <= 7 ? ' is-soon' : ''}`}>
      {date ? <><b>{+date.slice(8, 10)}</b><span>{fmt(date, { month: 'short' })}</span></> : <><b>–</b><span>No date</span></>}
    </span>
  );
}

function TaskState({ x, today, late }: { x: Assignment; today: string; late: boolean }) {
  if (late) return <span className="status-pill st-late">{plural(-daysFrom(today, x.due_date!), 'day', 'days')} late</span>;
  const st = STATE[x.status];
  return <span className={`status-pill st-${st.key}`}>{st.text}</span>;
}

/** One day on the teal lid. A day with something due is a button that shows only that day in the well. */
function DayCell({ label, num, n, name, today, pressed, onPick }: {
  label: string; num: string; n: number; name: string; today?: boolean; pressed: boolean; onPick: () => void;
}) {
  const cls = `dimple${n ? ' dimple--has' : ''}${today ? ' dimple--today' : ''}${pressed ? ' is-picked' : ''}`;
  return (
    <li>
      <span className="dimple-day" aria-hidden="true">{label}</span>
      {n ? <button type="button" className={cls} aria-pressed={pressed} aria-label={name} onClick={onPick}>{num}</button>
        : <span className={cls} role="img" aria-label={name}>{num}</span>}
      <span className="pips" aria-hidden="true">{Array.from({ length: Math.min(n, 3) }, (_, i) => <i key={i} />)}</span>
    </li>
  );
}

/** One line of the list: the task (in the drawer) or the drive, and the one fact that decides when to do it. */
function Row({ l, today, onOpen }: { l: Line; today: string; onOpen: (e: MouseEvent) => void }) {
  if (l.kind === 'drive') {
    const confirmNow = !l.confirmed && Date.parse(l.d.starts_at) - Date.now() <= 48 * 3600e3;
    return (
      <Link className="tile after-row" to="/drives">
        <b>{l.d.title}</b><span className={`after-when${confirmNow ? ' is-flag' : ''}`}>{confirmNow ? 'Confirm you’re coming' : `${whenText(today, l.date)}, ${indiaClock(l.d.starts_at)}`}</span>
      </Link>
    );
  }
  const x = l.x;
  const back = x.status === 'changes_requested';
  return (
    <Link className="tile after-row" to={`/work?task=${encodeURIComponent(x.assignment_id)}`} onClick={onOpen}>
      <b>{x.title}</b><span className={`after-when${l.late ? ' is-late' : back ? ' is-flag' : ''}`}>{l.late ? whenText(today, x.due_date) : back ? 'Changes requested' : x.due_date ? `Due ${whenText(today, x.due_date).replace(/^To/, 'to')}` : 'No date'}</span>
    </Link>
  );
}
