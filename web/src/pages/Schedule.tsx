import { useMemo, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Drawer } from '../components/Drawer';
import { Field, Notice, PageHeader, ViewSwitch } from '../components/Ui';
import { ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { rpc, useAction, useLoad } from '../lib/data';
import { istToday } from '../lib/kpis';
import { calClock, calLink, calSub, DATE_KINDS, dayText, loadOrgCalendar, onDay, plusDays, TYPE_LABEL, type CalItem, type CalType } from '../lib/orgCalendar';
import '../styles/schedule.css';

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const shiftMonth = (iso: string, n: number) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 10);
const weekday = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;   // Monday 0
const dayCount = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
const SHOWN = 3;

/** The organisation calendar (spec: docs/ORG-CALENDAR.md): a month, and the chosen day beside it. */
export function SchedulePage() {
  const today = istToday();
  const [month, setMonth] = useState(monthStart(today));
  const [day, setDay] = useState(today);
  const [view, setView] = useState<'all' | 'mine'>('all');
  const [hidden, setHidden] = useState<CalType[]>([]);
  const [editing, setEditing] = useState<CalItem | 'new' | null>(null);

  const first = plusDays(month, -weekday(month));
  const weeks = Math.ceil((weekday(month) + +plusDays(shiftMonth(month, 1), -1).slice(8, 10)) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => plusDays(first, i));
  const last = days[days.length - 1];
  const load = useLoad(() => loadOrgCalendar(first, last), [first, last]);
  const action = useAction(() => load.reload());

  const all = load.data?.items ?? [];
  const types = useMemo(() => (Object.keys(TYPE_LABEL) as CalType[]).filter((t) => all.some((x) => x.type === t)), [all]);
  const shown = all.filter((x) => !hidden.includes(x.type) && (view === 'all' || x.mine));
  // What runs over several days comes first, so its bar keeps one height across the week.
  const long = (x: CalItem) => x.until > x.day;
  const at = (iso: string) => shown.filter((x) => onDay(x, iso)).sort((a, b) => Number(long(b)) - Number(long(a)));
  const onIt = at(day);

  function go(iso: string) { setDay(iso); if (iso.slice(0, 7) !== month.slice(0, 7)) setMonth(monthStart(iso)); }
  function turn(n: number) { const m = shiftMonth(month, n); setMonth(m); setDay(m.slice(0, 7) === today.slice(0, 7) ? today : m); }
  function onKey(e: KeyboardEvent<HTMLElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = plusDays(day, step);
    go(next);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus());
  }

  return (
    <div className="page page-wide box sched">
      <PageHeader title="Calendar" lead="Every date that matters to you and to Project Kitab, in one place."
        action={load.data?.canManage ? <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Add a date</button> : undefined} />
      {!editing && <Notice notice={action.notice} />}

      <div className="sched-bar">
        <div className="sched-turn">
          <button type="button" className="btn btn-secondary" onClick={() => turn(-1)} aria-label="Month before">‹</button>
          <h2 aria-live="polite">{dayText(month, { month: 'long', year: 'numeric' })}</h2>
          <button type="button" className="btn btn-secondary" onClick={() => turn(1)} aria-label="Month after">›</button>
          {(month !== monthStart(today) || day !== today) && <button type="button" className="btn btn-text" onClick={() => go(today)}>Today</button>}
        </div>
        <ViewSwitch label="Show" value={view} onChange={setView} options={[{ value: 'all', label: 'Everything' }, { value: 'mine', label: 'Only mine' }]} />
      </div>

      {load.error && !load.data ? <ErrorState message={load.error} onRetry={() => void load.reload()} />
        : !load.data ? <PageBones label="Loading the calendar" /> : (
        <div className="sched-desk">
          <section className="sched-month" aria-label={dayText(month, { month: 'long', year: 'numeric' })}>
            <div className="sched-names" aria-hidden="true">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => <span key={n}>{n}</span>)}</div>
            <div className="sched-grid" onKeyDown={onKey}>
              {days.map((iso) => {
                const here = at(iso);
                const over = here.length > SHOWN ? here.length - SHOWN + 1 : 0;
                return (
                  <button key={iso} type="button" data-day={iso} tabIndex={iso === day ? 0 : -1} aria-pressed={iso === day} aria-current={iso === today ? 'date' : undefined}
                    className={`sched-day${iso.slice(0, 7) !== month.slice(0, 7) ? ' is-out' : ''}`} onClick={() => go(iso)}>
                    <span className="sched-num" aria-hidden="true">{+iso.slice(8, 10)}</span>
                    <span className="visually-hidden">{dayText(iso, { weekday: 'long', day: 'numeric', month: 'long' })}: {here.length ? here.map((x) => x.title).join(', ') : 'nothing'}</span>
                    <span className={`sched-items${here.length === 1 ? ' is-one' : ''}`} aria-hidden="true">
                      {here.slice(0, over ? SHOWN - 1 : SHOWN).map((x) => long(x) ? (
                        <span key={x.id} className={`sched-pill sched-run${x.day === iso ? ' is-start' : ''}${x.until === iso ? ' is-end' : ''}`} data-type={x.type}><i />
                          {(x.day === iso || weekday(iso) === 0) && <span style={{ '--run': Math.min(6 - weekday(iso), dayCount(iso, x.until)) + 1 } as CSSProperties}>{x.title}</span>}</span>
                      ) : (
                        <span key={x.id} className="sched-pill" data-type={x.type}><i />{x.startsAt && x.day === iso && <b>{calClock(x.startsAt).replace(':00', '')}</b>}<span>{x.title}</span></span>
                      ))}
                      {over > 0 && <span className="sched-over">{over} more</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            {types.length > 0 && (
              <div className="sched-key" role="group" aria-label="Kinds of dates">
                {types.map((t) => (
                  <button key={t} type="button" data-type={t} aria-pressed={!hidden.includes(t)} onClick={() => setHidden(hidden.includes(t) ? hidden.filter((h) => h !== t) : [...hidden, t])}>
                    <i aria-hidden="true" />{TYPE_LABEL[t]}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="sched-side" aria-labelledby="sched-day">
            <h2 id="sched-day" aria-live="polite">{day === today ? 'Today' : dayText(day, { weekday: 'long' })}<small>{dayText(day, { day: 'numeric', month: 'long' })}</small></h2>
            {onIt.length === 0 ? <p className="muted">Nothing on this day{view === 'mine' ? ' for you' : ''}.</p> : (
              <ol className="sched-list">
                {onIt.map((x) => {
                  const to = calLink(x);
                  return (
                    <li key={x.id} data-type={x.type}>
                      <span className="sched-when">{x.startsAt && x.day === day ? calClock(x.startsAt) : x.type === 'work' ? 'Due' : 'All day'}</span>
                      <div>
                        {to ? <Link to={to}>{x.title}</Link> : <strong>{x.title}</strong>}
                        <span className="sched-sub"><i aria-hidden="true" />{calSub(x)}{x.until !== x.day ? `, until ${dayText(x.until, { day: 'numeric', month: 'short' })}` : ''}</span>
                        {x.place && <span className="sched-sub">{x.place}</span>}
                        {x.note && <p>{x.note}</p>}
                        {x.url && (!x.endsAt || Date.parse(x.endsAt) > Date.now()) && <a className="btn btn-secondary btn-sm" href={x.url} target="_blank" rel="noopener noreferrer">Join on Google Meet</a>}
                        {x.type === 'date' && load.data?.canManage && <button type="button" className="btn btn-text btn-sm" onClick={() => setEditing(x)}>Change<span className="visually-hidden"> {x.title}</span></button>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      )}

      {editing && (
        <Drawer label={editing === 'new' ? 'Add a date' : 'Change a date'} onClose={() => setEditing(null)}>
          <button type="button" className="btn btn-secondary drawer-close" onClick={() => setEditing(null)}>Close<span className="visually-hidden"> the form</span></button>
          <Notice notice={action.notice} />
          <DateForm x={editing === 'new' ? null : editing} day={day} action={action} onDone={(iso) => { setEditing(null); if (iso) go(iso); }} />
        </Drawer>
      )}
    </div>
  );
}

function DateForm({ x, day, action, onDone }: { x: CalItem | null; day: string; action: ReturnType<typeof useAction>; onDone: (iso?: string) => void }) {
  const [title, setTitle] = useState(x?.title ?? '');
  const [kind, setKind] = useState(x?.kind ?? 'campaign');
  const [from, setFrom] = useState(x?.day ?? day);
  const [to, setTo] = useState(x && x.until !== x.day ? x.until : '');
  const [note, setNote] = useState(x?.note ?? '');
  const [sure, setSure] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (await action.run(() => rpc('save_org_date', { p_date_id: x?.id ?? null, p_title: title, p_kind: kind, p_starts_on: from, p_ends_on: to || null, p_note: note }),
      x ? 'Date changed.' : 'Date added. Every member can see it.')) onDone(from);
  }
  return (
    <form className="form" onSubmit={(e) => void save(e)}>
      <h2>{x ? 'Change this date' : 'Add a date for everyone'}</h2>
      <p className="muted">Every active member sees it on their calendar and on Today.</p>
      <Field label="What is it?"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={80} required /></Field>
      <Field label="Kind"><select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(DATE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <div className="form-row">
        <Field label="Date"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required /></Field>
        <Field label="Last day (optional)"><input type="date" value={to} min={from} max={from ? plusDays(from, 60) : undefined} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <Field label="Note (optional)"><textarea rows={3} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={action.busy}>{x ? 'Save' : 'Add the date'}</button>
        {x && !sure && <button type="button" className="btn btn-text" onClick={() => setSure(true)}>Remove it</button>}
        {x && sure && <button type="button" className="btn btn-secondary" disabled={action.busy}
          onClick={() => void action.run(() => rpc('remove_org_date', { p_date_id: x.id }), 'Date removed.').then((ok) => { if (ok) onDone(); })}>Yes, remove it for everyone</button>}
      </div>
    </form>
  );
}
