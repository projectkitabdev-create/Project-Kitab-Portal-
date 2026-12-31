import { useState, type FormEvent } from 'react';
import { useDraft } from '../lib/draft';
import { useSearchParams } from 'react-router-dom';
import { rpc, useAction, useLoad } from '../lib/data';
import { useProfile } from '../lib/session';
import { Field, Notice, PageHeader, Status } from '../components/Ui';
import { Drawer } from '../components/Drawer';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones, SkeletonList } from '../components/Skeleton';
import '../styles/meetings.css';

type Row = { meetingId: string; title: string; status: string; startsAt: string; endsAt: string; department: string | null };
type List = { orgWide: boolean; departments: { id: string; name: string }[]; meetings: Row[] };
type Person = { memberId: string; name: string; departments: string[] };
type Meeting = {
  meetingId: string; title: string; agenda: string; status: string; startsAt: string; endsAt: string; place: string; meetUrl: string | null;
  departmentId: string | null; department: string | null; minutes: string; decisions: string[]; canRun: boolean; minutesBy: string | null;
  invitees: { memberId: string; name: string; attended: boolean | null }[];
  actions: { actionId: string; title: string; owner: string; due: string | null; taskStatus: string | null }[];
};

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Meetings you are invited to or run: agenda, minutes, decisions and action items. */
export function MeetingsPage() {
  const [params, setParams] = useSearchParams();
  const open = params.get('m');
  const list = useLoad(() => rpc<List>('my_meetings'), [], { cacheKey: false });
  const [adding, setAdding] = useState(false);
  const choose = (id: string | null) => setParams(id ? { m: id } : {});
  const d = list.data;
  const canSchedule = !!d && (d.orgWide || d.departments.length > 0);
  const now = Date.now();
  const coming = (d?.meetings ?? []).filter((m) => m.status === 'scheduled' && new Date(m.endsAt).getTime() >= now).reverse();
  const past = (d?.meetings ?? []).filter((m) => !coming.includes(m));
  const group = (label: string, rows: Row[]) => rows.length > 0 && (
    <section aria-label={label}>
      <h2>{label}</h2>
      <ul className="mtg-list">
        {rows.map((m) => (
          <li key={m.meetingId}>
            <button type="button" className="card mtg-row press" onClick={() => choose(m.meetingId)}>
              <b>{m.title}</b>
              <span>{when(m.startsAt)} · {m.department ?? 'Organisation'}</span>
              <Status value={m.status} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="page box two-up">
      <PageHeader title="Meetings" lead="Agendas, minutes and who does what next."
        action={canSchedule ? <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Schedule a meeting</button> : undefined} />
      {list.error && !d ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
        : !d ? <PageBones label="Loading meetings" />
        : d.meetings.length === 0 ? <EmptyState title="No meetings yet">Meetings you are invited to appear here.</EmptyState>
        : <>{group('Coming up', coming)}{group('Earlier', past)}</>}
      {adding && d && <ScheduleForm scopes={d} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); void list.reload(); choose(id); }} />}
      {open && <MeetingSheet key={open} id={open} departments={d?.departments ?? []} onClose={() => choose(null)} onChanged={() => void list.reload()} />}
    </div>
  );
}

function ScheduleForm({ scopes, onClose, onDone }: { scopes: List; onClose: () => void; onDone: (id: string) => void }) {
  const me = useProfile().member.memberId;
  const people = useLoad(() => rpc<Person[]>('meeting_people'), [], { cacheKey: false });
  const action = useAction();
  const [dept, setDept] = useState(scopes.departments[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [agenda, setAgenda] = useState('');
  const [start, setStart] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [place, setPlace] = useState('');
  const [meet, setMeet] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const others = (people.data ?? []).filter((p) => p.memberId !== me);
  const inDept = others.filter((p) => dept && p.departments.includes(dept));
  const shown = others.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const toggle = (id: string) => setPicked((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const save = (e: FormEvent) => {
    e.preventDefault();
    let id = '';
    void action.run(async () => {
      const r = await rpc<{ meetingId: string }>('schedule_meeting', {
        p_department: dept || null, p_title: title, p_agenda: agenda, p_starts_at: new Date(start).toISOString(),
        p_minutes: minutes, p_place: place, p_meet_url: meet.trim() || null, p_invitees: [...picked]
      });
      id = r.meetingId;
    }, 'Scheduled.').then((ok) => { if (ok) onDone(id); });
  };
  return (
    <Drawer label="Schedule a meeting" onClose={onClose}>
      <form className="mtg-form" onSubmit={save}>
        <div className="mtg-head"><h2>Schedule a meeting</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        <Notice notice={action.notice} />
        <Field label="For">
          <select value={dept} onChange={(e) => setDept(e.target.value)}>
            {scopes.orgWide && <option value="">The whole organisation</option>}
            {scopes.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="Title"><input type="text" required minLength={3} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Starts"><input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Length">
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[15, 30, 45, 60, 90, 120, 180].map((n) => <option key={n} value={n}>{n} minutes</option>)}
          </select>
        </Field>
        <Field label="Place (optional)"><input type="text" maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} /></Field>
        <Field label="Google Meet link (optional)"><input type="url" placeholder="https://meet.google.com/…" value={meet} onChange={(e) => setMeet(e.target.value)} /></Field>
        <Field label="Agenda"><textarea rows={4} maxLength={4000} value={agenda} onChange={(e) => setAgenda(e.target.value)} /></Field>
        <fieldset className="mtg-people">
          <legend>Invite ({picked.size} picked)</legend>
          {inDept.length > 0 && <button type="button" className="btn btn-secondary" onClick={() => setPicked(new Set([...picked, ...inDept.map((p) => p.memberId)]))}>Add the whole department</button>}
          <input type="search" aria-label="Find a person" placeholder="Find a person" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <ul>
            {shown.map((p) => (
              <li key={p.memberId}><label><input type="checkbox" checked={picked.has(p.memberId)} onChange={() => toggle(p.memberId)} />{p.name}</label></li>
            ))}
          </ul>
        </fieldset>
        <button type="submit" className="btn btn-primary" disabled={action.busy || picked.size === 0}>Schedule</button>
      </form>
    </Drawer>
  );
}

function MeetingSheet({ id, departments, onClose, onChanged }: { id: string; departments: { id: string; name: string }[]; onClose: () => void; onChanged: () => void }) {
  const load = useLoad(() => rpc<Meeting>('meeting', { p_meeting: id }), [id], { cacheKey: false });
  const action = useAction(() => { void load.reload(); onChanged(); });
  const [writing, setWriting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const m = load.data;
  return (
    <Drawer beside label="Meeting" onClose={onClose}>
      <div className="mtg-form">
        <div className="mtg-head"><h2>{m?.title ?? 'Meeting'}</h2><button type="button" className="btn btn-text" onClick={onClose}>Done</button></div>
        {load.error && !m ? <ErrorState message={load.error} onRetry={() => void load.reload()} />
          : !m ? <SkeletonList label="Loading the meeting" />
          : (
            <>
              <Notice notice={action.notice} />
              <p>{when(m.startsAt)} · {m.department ?? 'Organisation'}{m.place && ` · ${m.place}`} <Status value={m.status} /></p>
              {m.meetUrl && m.status === 'scheduled' && <a className="btn btn-primary" href={m.meetUrl} target="_blank" rel="noopener noreferrer">Join the Meet call</a>}
              {m.agenda && <><h3>Agenda</h3><p className="mtg-text">{m.agenda}</p></>}
              <h3>Invited</h3>
              <ul className="mtg-chips">{m.invitees.map((p) => <li key={p.memberId} className={p.attended === false ? 'is-away' : ''}>{p.name}{p.attended === false ? ' (absent)' : ''}</li>)}</ul>
              {m.status === 'minuted' && !writing && (
                <>
                  <h3>Minutes</h3><p className="mtg-text">{m.minutes}</p>
                  {m.minutesBy && <p className="muted">Written by {m.minutesBy}</p>}
                  {m.decisions.length > 0 && <><h3>Decisions</h3><ul>{m.decisions.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
                </>
              )}
              {m.canRun && m.status !== 'cancelled' && (writing
                ? <MinutesForm meeting={m} busy={action.busy} onCancel={() => setWriting(false)}
                    onSave={(args) => void action.run(() => rpc('save_minutes', args), 'Minutes saved.').then((ok) => ok && setWriting(false))} />
                : <button type="button" className="btn btn-secondary" onClick={() => setWriting(true)}>{m.status === 'minuted' ? 'Edit the minutes' : 'Write the minutes'}</button>)}
              {(m.actions.length > 0 || (m.canRun && m.status !== 'cancelled')) && <h3>Action items</h3>}
              <ul className="mtg-actions">
                {m.actions.map((a) => (
                  <li key={a.actionId} className="card"><b>{a.title}</b>
                    <span>{a.owner}{a.due && ` · due ${new Date(a.due).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}
                      {a.taskStatus ? ` · task ${a.taskStatus.replace(/_/g, ' ')}` : ' · note only'}</span></li>
                ))}
              </ul>
              {m.canRun && m.status !== 'cancelled' && <ActionForm meeting={m} departments={departments} busy={action.busy}
                onAdd={(args) => action.run(() => rpc('add_meeting_action', args), 'Action added.')} />}
              {m.canRun && m.status === 'scheduled' && (
                <button type="button" className="btn btn-text" disabled={action.busy}
                  onClick={() => (confirmCancel ? void action.run(() => rpc('cancel_meeting', { p_meeting: id }), 'Cancelled.') : setConfirmCancel(true))}>
                  {confirmCancel ? 'Press again to cancel the meeting' : 'Cancel the meeting'}
                </button>
              )}
            </>
          )}
      </div>
    </Drawer>
  );
}

function MinutesForm({ meeting, busy, onSave, onCancel }: { meeting: Meeting; busy: boolean; onSave: (args: Record<string, unknown>) => void; onCancel: () => void }) {
  const me = useProfile().member.memberId;
  const draft = `${me}.minutes.${meeting.meetingId}`;
  const [text, setText] = useDraft(`${draft}.text`, meeting.minutes);
  const [decisions, setDecisions] = useDraft(`${draft}.decisions`, meeting.decisions.join('\n'));
  const [present, setPresent] = useState(() => new Set(meeting.invitees.filter((p) => p.attended !== false).map((p) => p.memberId)));
  return (
    <form className="mtg-form" onSubmit={(e) => { e.preventDefault(); onSave({ p_meeting: meeting.meetingId, p_text: text, p_decisions: decisions.split('\n'), p_attended: [...present] }); }}>
      <Field label="Minutes"><textarea rows={8} required maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Field label="Decisions (one per line)"><textarea rows={3} value={decisions} onChange={(e) => setDecisions(e.target.value)} /></Field>
      <fieldset className="mtg-people">
        <legend>Who attended</legend>
        <ul>
          {meeting.invitees.map((p) => (
            <li key={p.memberId}><label><input type="checkbox" checked={present.has(p.memberId)}
              onChange={() => setPresent((old) => { const next = new Set(old); if (!next.delete(p.memberId)) next.add(p.memberId); return next; })} />{p.name}</label></li>
          ))}
        </ul>
      </fieldset>
      <button type="submit" className="btn btn-primary" disabled={busy}>Save the minutes</button>
      <button type="button" className="btn btn-text" onClick={onCancel}>Discard changes</button>
    </form>
  );
}

function ActionForm({ meeting, departments, busy, onAdd }: {
  meeting: Meeting; departments: { id: string; name: string }[]; busy: boolean; onAdd: (args: Record<string, unknown>) => Promise<boolean>;
}) {
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const [dept, setDept] = useState(meeting.departmentId && departments.some((x) => x.id === meeting.departmentId) ? meeting.departmentId : '');
  const save = (e: FormEvent) => {
    e.preventDefault();
    void onAdd({ p_meeting: meeting.meetingId, p_title: title, p_owner: owner, p_due: due || null, p_task_department: dept || null })
      .then((ok) => { if (ok) { setTitle(''); setOwner(''); setDue(''); } });
  };
  return (
    <form className="mtg-form" onSubmit={save} aria-label="Add an action item">
      <Field label="Action"><input type="text" required minLength={5} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Who"><select required value={owner} onChange={(e) => setOwner(e.target.value)}>
        <option value="">Pick a person</option>
        {meeting.invitees.map((p) => <option key={p.memberId} value={p.memberId}>{p.name}</option>)}
      </select></Field>
      <Field label="Due (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <Field label="Make it a task in" hint="The task follows the usual assignment rules.">
        <select value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">No task, just note it</option>
          {departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Field>
      <button type="submit" className="btn btn-secondary" disabled={busy}>Add the action</button>
    </form>
  );
}
