import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { useDepartments, departmentName } from '../lib/useDepartments';
import { useMemberPhotos } from '../lib/memberPhotos';
import { currentSubscription, pushSupport, turnOnPush } from '../lib/push';
import { useSession } from '../lib/session';
import { useWorkflows } from '../lib/workflows';
import { Drawer } from './Drawer';
import { MemberAvatar } from './MemberAvatar';
import { NavIcon } from './NavIcon';
import { EmptyState, ErrorState } from './States';
import { SkeletonList } from './Skeleton';
import { AssignTaskForm, type RosterRow } from './TaskForm';
import { Notice } from './Ui';

/** Private chats, groups members start, and groups across departments (migration 20270128000100; docs/MESSAGING-3.md). */
type DirectoryPerson = { memberId: string; name: string; badge: string; departments: string[]; blocked: boolean };
type Directory = { people: DirectoryPerson[]; departments: { departmentId: string; name: string; mine: boolean }[]; anyDepartment: boolean };
type Scope = 'everyone' | 'heads';
type GroupDetails = {
  kind: 'direct' | 'custom'; title: string | null; scope: Scope; closed: boolean; admin: boolean; canLeave: boolean;
  departments: { departmentId: string; name: string }[]; people: { memberId: string; name: string; admin: boolean; mine: boolean }[];
};

function Head({ title, onClose, back }: { title: string; onClose: () => void; back?: () => void }) {
  return (
    <div className="msg-details-head">
      <h2>{title}</h2>
      <button type="button" className="btn btn-text" onClick={back ?? onClose}>{back ? 'Back' : 'Cancel'}</button>
    </div>
  );
}

/** A searchable list of members. `picked` turns the rows into checkboxes. */
function PeoplePicker({ people, picked, onPick, label }: {
  people: DirectoryPerson[]; picked?: Set<string>; onPick: (p: DirectoryPerson) => void; label: string;
}) {
  const [query, setQuery] = useState('');
  const { byId } = useDepartments();
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = people.filter((p) => {
    const text = `${p.name} ${p.badge} ${p.departments.map((d) => departmentName(byId, d)).join(' ')}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const shown = found.slice(0, 40);
  const photos = useMemberPhotos(shown.map((p) => p.memberId));
  return (
    <>
      <label className="field"><span className="field-label">{label}</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or department" autoComplete="off" /></label>
      {shown.length === 0 ? <p className="msg-why">Nobody matches that.</p> : (
        <ul className="chat-pick">
          {shown.map((p) => {
            const on = picked?.has(p.memberId) ?? false;
            const row = (
              <>
                <span className="msg-who"><MemberAvatar memberId={p.memberId} name={p.name} photo={photos[p.memberId]} /></span>
                <span className="chat-pick-text"><b>{p.name}</b><span>{p.departments.map((d) => departmentName(byId, d)).join(', ') || p.badge}</span></span>
              </>
            );
            return (
              <li key={p.memberId}>
                {picked
                  ? <label className={on ? 'is-on' : ''}>{row}<input type="checkbox" checked={on} onChange={() => onPick(p)} /></label>
                  : <button type="button" onClick={() => onPick(p)}>{row}</button>}
              </li>
            );
          })}
        </ul>
      )}
      {found.length > shown.length && <p className="msg-why">{found.length - shown.length} more. Type a name to narrow the list.</p>}
    </>
  );
}

function DepartmentPicker({ directory, picked, onChange, scope, onScope }: {
  directory: Directory; picked: string[]; onChange: (ids: string[]) => void; scope: Scope; onScope: (s: Scope) => void;
}) {
  if (directory.departments.length === 0) return null;
  return (
    <>
      <fieldset className="checkbox-group chat-departments">
        <legend className="field-label">Whole departments</legend>
        {directory.departments.map((d) => (
          <label key={d.departmentId} className="check-row">
            <input type="checkbox" checked={picked.includes(d.departmentId)}
              onChange={(e) => onChange(e.target.checked ? [...picked, d.departmentId] : picked.filter((x) => x !== d.departmentId))} />
            <span>{d.name}</span>
          </label>
        ))}
      </fieldset>
      {picked.length > 0 && (
        <>
          <fieldset className="msg-notify">
            <legend>Who from these departments</legend>
            <div className="msg-seg is-two" role="radiogroup">
              {([['everyone', 'Everyone'], ['heads', 'Directors and managers']] as [Scope, string][]).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={scope === v} className={scope === v ? 'is-on' : ''} onClick={() => onScope(v)}>{l}</button>
              ))}
            </div>
          </fieldset>
          <p className="msg-why">People join and leave the group as they join and leave the department.</p>
        </>
      )}
    </>
  );
}

const linkProblem = (d: Directory, picked: string[]) =>
  picked.length > 0 && !d.anyDepartment && !d.departments.some((x) => x.mine && picked.includes(x.departmentId))
    ? 'Include a department you lead.' : null;

/** Start a private chat (pick one person), or a group. */
export function NewChat({ onClose, onOpen }: { onClose: () => void; onOpen: (channelId: string) => void }) {
  const directory = useLoad(() => rpc<Directory>('chat_directory'), [], { cacheKey: false });
  const [group, setGroup] = useState(false);
  const [title, setTitle] = useState('');
  const [people, setPeople] = useState<Set<string>>(new Set());
  const [departments, setDepartments] = useState<string[]>([]);
  const [scope, setScope] = useState<Scope>('everyone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = directory.data;
  const start = async (fn: string, args: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { onOpen((await rpc<{ channelId: string }>(fn, args)).channelId); }
    catch (err) { setError(messageFor(err)); setBusy(false); }
  };
  const problem = d && linkProblem(d, departments);
  const create = (e: FormEvent) => {
    e.preventDefault();
    void start('create_group', { p_title: title.trim(), p_members: [...people], p_departments: departments, p_scope: scope });
  };
  return (
    <Drawer label={group ? 'New group' : 'New chat'} onClose={onClose}>
      <div className="msg-details msg-form chat-new">
        <Head title={group ? 'New group' : 'New chat'} onClose={onClose} back={group ? () => { setGroup(false); setError(null); } : undefined} />
        {error && <p className="msg-error" role="alert">{error}</p>}
        {directory.error && !d ? <ErrorState message={directory.error} onRetry={() => void directory.reload()} />
          : !d ? <SkeletonList label="Loading people" />
          : !group ? (
            <>
              <button type="button" className="btn btn-secondary chat-group-btn" onClick={() => setGroup(true)}><NavIcon name="members" />Make a group</button>
              <PeoplePicker label="Who do you want to message?" people={d.people} onPick={(p) => void start('start_direct_chat', { p_member: p.memberId })} />
              <p className="msg-why">Private chats are between the two of you. HR can open one only with a written reason, which is recorded.</p>
            </>
          ) : (
            <form className="msg-form" onSubmit={create}>
              <label className="field"><span className="field-label">Group name</span>
                <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} minLength={2} maxLength={60} required /></label>
              <DepartmentPicker directory={d} picked={departments} onChange={setDepartments} scope={scope} onScope={setScope} />
              <PeoplePicker label="People, from any department" people={d.people} picked={people}
                onPick={(p) => setPeople((s) => { const n = new Set(s); if (!n.delete(p.memberId)) n.add(p.memberId); return n; })} />
              {problem && <p className="msg-error">{problem}</p>}
              <div className="chat-new-foot">
                <button type="submit" className="btn btn-primary" disabled={busy || title.trim().length < 2 || people.size + departments.length === 0 || !!problem}>
                  Start the group</button>
              </div>
            </form>
          )}
      </div>
    </Drawer>
  );
}

/** Inside a chat's details: the group's people and departments, or the block switch of a private chat. */
export function ChatSettings({ channelId, withId, label, iBlocked, onChanged, onLeft }: {
  channelId: string; withId?: string | null; label: string; iBlocked: boolean; onChanged: () => void; onLeft: () => void;
}) {
  const details = useLoad(() => rpc<GroupDetails>('chat_details', { p_channel: channelId }), [channelId], { cacheKey: false });
  const action = useAction(async () => { await details.reload(); onChanged(); });
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<'leave' | 'close' | 'block' | null>(null);
  const g = details.data;
  if (details.error && !g) return <ErrorState message={details.error} onRetry={() => void details.reload()} />;
  if (!g) return <SkeletonList label="Loading the chat's settings" />;

  const confirm = (kind: 'leave' | 'close' | 'block', text: string, yes: string, run: () => void) => asking === kind && (
    <div className="chat-confirm" role="group" aria-label={yes}>
      <p>{text}</p>
      <button type="button" className="btn btn-primary" disabled={action.busy} onClick={() => { setAsking(null); run(); }}>{yes}</button>
      <button type="button" className="btn btn-text" onClick={() => setAsking(null)}>Cancel</button>
    </div>
  );

  if (g.kind === 'direct') {
    return (
      <section className="chat-settings">
        <Notice notice={action.notice} />
        {iBlocked
          ? <button type="button" className="btn btn-secondary" disabled={action.busy} onClick={() => void action.run(() => rpc('set_member_block', { p_member: withId, p_blocked: false }), 'Unblocked.')}>Unblock {label}</button>
          : asking !== 'block' && <button type="button" className="btn btn-secondary" onClick={() => setAsking('block')}>Block {label}</button>}
        {confirm('block', `Neither of you can send private messages, or add the other to a group. ${label} is not told. You still see each other in team chats.`, 'Block',
          () => void action.run(() => rpc('set_member_block', { p_member: withId, p_blocked: true }), 'Blocked.'))}
      </section>
    );
  }
  return (
    <section className="chat-settings">
      <Notice notice={action.notice} />
      {g.admin && !g.closed && <RenameGroup key={g.title} channelId={channelId} title={g.title ?? ''} action={action} />}
      {g.departments.length > 0 && (
        <p className="msg-why">{g.scope === 'heads' ? 'Directors and managers of ' : 'Everyone in '}{g.departments.map((d) => d.name).join(', ')}.</p>
      )}
      {g.admin && !g.closed && <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}><NavIcon name="plus" />Add people or departments</button>}
      {g.people.length > 0 && (
        <ul className="chat-people" aria-label={g.departments.length ? 'People added by name' : 'People in the group'}>
          {g.people.map((p) => (
            <li key={p.memberId}>
              <span><b>{p.mine ? 'You' : p.name}</b>{p.admin && <small>Runs the group</small>}</span>
              {g.admin && !g.closed && !p.mine && (
                <span className="chat-people-acts">
                  <button type="button" className="btn btn-text" disabled={action.busy} aria-label={p.admin ? `${p.name} no longer runs the group` : `Let ${p.name} run the group`}
                    onClick={() => void action.run(() => rpc('set_group_admin', { p_channel: channelId, p_member: p.memberId, p_admin: !p.admin }), 'Saved.')}>{p.admin ? 'Stop running it' : 'Let them run it'}</button>
                  <button type="button" className="btn btn-text" disabled={action.busy} aria-label={`Remove ${p.name}`}
                    onClick={() => void action.run(() => rpc('remove_group_person', { p_channel: channelId, p_member: p.memberId }), `${p.name} removed.`)}>Remove</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {asking === null && (
        <div className="chat-leave">
          {g.canLeave && <button type="button" className="btn btn-text" onClick={() => setAsking('leave')}>Leave the group</button>}
          {g.admin && !g.closed && <button type="button" className="btn btn-text" onClick={() => setAsking('close')}>Close the group</button>}
        </div>
      )}
      {confirm('leave', 'You stop seeing this group. Someone in it can add you again.', 'Leave',
        () => void action.run(() => rpc('leave_group', { p_channel: channelId }), 'You left the group.').then((ok) => { if (ok) onLeft(); }))}
      {confirm('close', 'Everyone can still read it, but nobody can write in it again.', 'Close it',
        () => void action.run(() => rpc('close_group', { p_channel: channelId }), 'Closed.'))}
      {adding && <AddToGroup channelId={channelId} group={g} onClose={() => setAdding(false)} onDone={() => { setAdding(false); void details.reload(); onChanged(); }} />}
    </section>
  );
}

function RenameGroup({ channelId, title, action }: { channelId: string; title: string; action: ReturnType<typeof useAction> }) {
  const [name, setName] = useState(title);
  return (
    <form className="chat-rename" onSubmit={(e) => { e.preventDefault(); void action.run(() => rpc('rename_group', { p_channel: channelId, p_title: name.trim() }), 'Renamed.'); }}>
      <label className="field"><span className="field-label">Group name</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={60} required /></label>
      {name.trim() !== title && <button type="submit" className="btn btn-secondary" disabled={action.busy || name.trim().length < 2}>Save</button>}
    </form>
  );
}

function AddToGroup({ channelId, group, onClose, onDone }: { channelId: string; group: GroupDetails; onClose: () => void; onDone: () => void }) {
  const directory = useLoad(() => rpc<Directory>('chat_directory'), [], { cacheKey: false });
  const [people, setPeople] = useState<Set<string>>(new Set());
  const [departments, setDepartments] = useState<string[]>(group.departments.map((d) => d.departmentId));
  const [scope, setScope] = useState<Scope>(group.scope);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const before = group.departments.map((d) => d.departmentId);
  const moved = departments.length !== before.length || departments.some((x) => !before.includes(x)) || (departments.length > 0 && scope !== group.scope);
  const d = directory.data;
  const here = useMemo(() => new Set(group.people.map((p) => p.memberId)), [group.people]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      if (moved) await rpc('set_group_departments', { p_channel: channelId, p_departments: departments, p_scope: scope });
      if (people.size) await rpc('add_group_people', { p_channel: channelId, p_members: [...people] });
      onDone();
    } catch (err) { setError(messageFor(err)); setBusy(false); }
  };
  return (
    <Drawer label="Add to the group" onClose={onClose}>
      <form className="msg-details msg-form chat-new" onSubmit={save}>
        <Head title="Add to the group" onClose={onClose} />
        {error && <p className="msg-error" role="alert">{error}</p>}
        <p className="msg-why">People you add can read earlier messages.</p>
        {directory.error && !d ? <ErrorState message={directory.error} onRetry={() => void directory.reload()} />
          : !d ? <SkeletonList label="Loading people" /> : (
            <>
              <DepartmentPicker directory={d} picked={departments} onChange={setDepartments} scope={scope} onScope={setScope} />
              <PeoplePicker label="People, from any department" people={d.people.filter((p) => !here.has(p.memberId))} picked={people}
                onPick={(p) => setPeople((s) => { const n = new Set(s); if (!n.delete(p.memberId)) n.add(p.memberId); return n; })} />
              <div className="chat-new-foot"><button type="submit" className="btn btn-primary" disabled={busy || (!moved && people.size === 0)}>Save</button></div>
            </>
          )}
      </form>
    </Drawer>
  );
}

/** Sits above the chats until this device has notifications on. Hidden where the browser cannot do it. */
export function NotifyPrompt() {
  const [state, setState] = useState<'checking' | 'off' | 'on'>('checking');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    if (pushSupport() !== 'ready') return;
    currentSubscription().then((sub) => { if (live) setState(sub && Notification.permission === 'granted' ? 'on' : 'off'); }, () => undefined);
    return () => { live = false; };
  }, []);
  if (state !== 'off') return null;
  const denied = Notification.permission === 'denied';
  return (
    <div className="chat-notify">
      <p>{error ?? (denied ? 'Notifications are blocked for this site in your browser’s settings.' : 'Get told when someone writes to you.')}</p>
      {!denied && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => {
        setBusy(true); setError(null);
        turnOnPush().then(() => setState('on'), (err) => setError(messageFor(err))).finally(() => setBusy(false));
      }}>Turn on</button>}
    </div>
  );
}

/** A message becomes a task: the usual form, with the message as its description. */
export function MessageTask({ text, author, onClose, onDone }: { text: string; author: string; onClose: () => void; onDone: () => void }) {
  const leads = useAssignableDepartments();
  const { byId } = useDepartments();
  const [dept, setDept] = useState(leads[0] ?? '');
  const workflows = useWorkflows();
  const roster = useLoad(() => rpc<RosterRow[]>('department_roster', { p_department_id: dept }), [dept], { cacheKey: false });
  const action = useAction(() => undefined);
  const { state } = useSession();
  const me = state.status === 'ready' ? state.profile.member.memberId : '';
  return (
    <Drawer label="Make it a task" onClose={onClose}>
      <div className="msg-details msg-form chat-task">
        <Head title="Make it a task" onClose={onClose} />
        <Notice notice={action.notice} />
        {leads.length > 1 && (
          <label className="field"><span className="field-label">Department</span>
            <select value={dept} onChange={(e) => setDept(e.target.value)}>{leads.map((d) => <option key={d} value={d}>{departmentName(byId, d)}</option>)}</select></label>
        )}
        {roster.error && !roster.data ? <ErrorState message={roster.error} onRetry={() => void roster.reload()} />
          : !roster.data || workflows.loading ? <SkeletonList label="Loading people" />
          : <AssignTaskForm key={dept} dept={dept} roster={roster.data.filter((r) => r.can_receive_work && r.member_id !== me)}
              template={workflows.templateOf(workflows.departmentTemplate(dept))} action={action} onDone={onDone}
              start={{ title: text.split('\n')[0].slice(0, 80), description: `${author} wrote: ${text}`.slice(0, 1200) }} />}
      </div>
    </Drawer>
  );
}

/** Departments where the signed-in member may assign work. */
export function useAssignableDepartments(): string[] {
  const { byId } = useDepartments();
  const { can, canInDepartment } = useSession();
  return Object.values(byId).filter((d) => canInDepartment('work.assign.department', d.department_id) || can('work.assign.all')).map((d) => d.department_id);
}

type Decision = { messageId: string; text: string; author: string; at: string; by: string };
export function Decisions({ channelId, version, onJump }: { channelId: string; version: unknown; onJump: (id: string) => void }) {
  const list = useLoad(() => rpc<Decision[]>('channel_decisions', { p_channel: channelId }), [channelId, version], { cacheKey: false });
  if (!Array.isArray(list.data) || list.data.length === 0) return null;
  return (
    <>
      <h3>Decisions</h3>
      <ul className="msg-aside-pins">{list.data.map((d) => (
        <li key={d.messageId}><button type="button" onClick={() => onJump(d.messageId)}><b>{d.author}</b><span>{d.text}</span></button></li>
      ))}</ul>
    </>
  );
}

export function EmptyChats({ children }: { children?: ReactNode }) {
  return <EmptyState title="No chats yet">Press New chat to write to someone.{children}</EmptyState>;
}
