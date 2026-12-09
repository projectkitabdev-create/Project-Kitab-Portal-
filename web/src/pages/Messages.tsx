import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { rpc, useAction, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { Notice } from '../components/Ui';
import { Drawer } from '../components/Drawer';
import { NavIcon } from '../components/NavIcon';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import '../styles/messages.css';

/** Messaging, phase 1 (migration 6000; spec docs/MESSAGING.md, signed off 9 Dec 2026). */
type Kind = 'announce' | 'department' | 'division' | 'campaign' | 'drive' | 'group';
type Notify = 'all' | 'mentions' | 'none';
export type Channel = {
  channelId: string; kind: Kind; label: string; state: 'open' | 'read_only'; reason: string; canPost: boolean; notify: Notify;
  unread: number; mentions: number; last: { author: string; mine: boolean; text: string | null; at: string } | null;
};
export type Message = {
  messageId: string; authorId: string; author: string; badge: string; mine: boolean; text: string | null; hidden: boolean;
  mentionsMe: boolean; mentions: string[]; edited: boolean; at: string;
};
export type Conversation = {
  channelId: string; label: string; state: 'open' | 'read_only'; canPost: boolean; reason: string; notify: Notify; lastReadAt: string | null;
  messages: Message[];
};
type Person = { memberId: string; name: string; badge: string };

const GROUPS: [string, Kind[]][] = [
  ['Announcements', ['announce']], ['Teams', ['department', 'group']], ['Divisions', ['division']],
  ['Campaigns', ['campaign']], ['Drive days', ['drive']]
];
const ICON: Record<Kind, string> = { announce: 'megaphone', department: 'members', group: 'members', division: 'management', campaign: 'campaigns', drive: 'drives' };
const NOTIFY: [Notify, string][] = [['all', 'Every message'], ['mentions', 'Mentions only'], ['none', 'Nothing']];

const dayKey = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string) {
  const d = new Date(iso), today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}
const time = (iso: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
function when(iso: string) {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return time(iso);
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(d);
}
const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?';

export function MessagesPage() {
  const [params, setParams] = useSearchParams();
  const open = params.get('c');
  const list = useLoad(() => rpc<Channel[]>('my_channels'), [], { cacheKey: 'messages:list' });
  const reloadList = list.reload;

  // One Realtime subscription for the page. RLS decides which inserts reach this member.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase.channel('messages:page')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => { setTick((t) => t + 1); void reloadList(); }, 250);
      })
      .subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [reloadList]);

  const choose = (id: string | null) => setParams(id ? { c: id } : {}, { replace: false });
  const channels = list.data ?? [];

  return (
    <div className={`page msg-page${open ? ' has-open' : ''}`}>
      <h1 className="visually-hidden">Messages</h1>
      <aside className="msg-list" aria-label="Conversations">
        <div className="msg-list-head"><h2>Messages</h2></div>
        {list.error && !list.data ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
          : list.loading && !list.data ? <SkeletonList label="Loading conversations" />
          : <ChannelList channels={channels} open={open} onOpen={choose} />}
      </aside>
      <section className="msg-main" aria-label="Conversation">
        {open ? <ConversationView key={open} channelId={open} tick={tick} onBack={() => choose(null)} onRead={() => void reloadList()} />
          : <div className="msg-pick"><EmptyState title="Choose a conversation">Your teams, campaigns and drive days are on the left. People join and leave them with their roles.</EmptyState></div>}
      </section>
    </div>
  );
}

function ChannelList({ channels, open, onOpen }: { channels: Channel[]; open: string | null; onOpen: (id: string) => void }) {
  if (channels.length === 0) return <EmptyState title="No conversations yet">They appear when you join a department, a campaign or a drive.</EmptyState>;
  return (
    <nav className="msg-groups">
      {GROUPS.map(([title, kinds]) => {
        const items = channels.filter((c) => kinds.includes(c.kind));
        if (items.length === 0) return null;
        return (
          <section key={title} className="msg-group">
            <h3>{title}</h3>
            <ul>
              {items.map((c) => (
                <li key={c.channelId}>
                  <button type="button" className={`msg-row${c.channelId === open ? ' is-on' : ''}${c.unread ? ' is-unread' : ''}`}
                    aria-current={c.channelId === open ? 'true' : undefined} onClick={() => onOpen(c.channelId)}>
                    <span className={`msg-tile k-${c.kind}`} aria-hidden="true"><NavIcon name={ICON[c.kind]} /></span>
                    <span className="msg-row-main">
                      <span className="msg-row-top"><b>{c.label}</b>{c.last && <time>{when(c.last.at)}</time>}</span>
                      <span className="msg-row-sub">
                        <span>{c.last ? `${c.last.mine ? 'You' : c.last.author}: ${c.last.text ?? 'Message hidden'}` : c.state === 'read_only' ? 'Read-only' : 'No messages yet'}</span>
                        {c.unread > 0 && <span className={`msg-count${c.mentions ? ' is-mention' : ''}`}>{c.mentions ? '@' : c.unread}<span className="visually-hidden"> unread</span></span>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}

function ConversationView({ channelId, tick, onBack, onRead }: { channelId: string; tick: number; onBack: () => void; onRead: () => void }) {
  const convo = useLoad(() => rpc<Conversation>('channel_messages', { p_channel: channelId }), [channelId, tick], { cacheKey: false });
  const people = useLoad(() => rpc<Person[]>('channel_people', { p_channel: channelId }), [channelId], { cacheKey: false });
  const [details, setDetails] = useState(false);
  const [readMark, setReadMark] = useState<string | null | undefined>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const data = convo.data;

  // Remember where "New" starts before marking the channel read.
  useEffect(() => {
    if (!data || readMark !== undefined) return;
    setReadMark(data.lastReadAt);
    void rpc('mark_channel_read', { p_channel: channelId }).then(onRead, () => undefined);
  }, [data, readMark, channelId, onRead]);
  useEffect(() => {
    if (tick > 0 && data) void rpc('mark_channel_read', { p_channel: channelId }).then(onRead, () => undefined);
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [data?.messages.length]);

  if (convo.error && !data) return <div className="msg-convo"><ErrorState message={convo.error} onRetry={() => void convo.reload()} /></div>;
  if (!data) return <div className="msg-convo"><SkeletonList label="Loading messages" /></div>;
  const names = (people.data ?? []).map((p) => p.name);
  const firstNew = data.messages.find((m) => !m.mine && readMark !== undefined && (readMark === null || m.at > readMark))?.messageId;

  return (
    <div className="msg-convo">
      <header className="msg-head">
        <button type="button" className="msg-back compact-only" onClick={onBack} aria-label="Back to conversations"><NavIcon name="back" /></button>
        <button type="button" className="msg-title" onClick={() => setDetails(true)}>
          <b>{data.label}</b>
          <span>{people.data ? `${people.data.length} ${people.data.length === 1 ? 'person' : 'people'}` : 'People'} · details</span>
        </button>
      </header>
      <div className="msg-scroll" ref={scroller}>
        {data.messages.length === 0 && <p className="msg-empty">No messages yet. Say hello.</p>}
        {data.messages.map((m, i) => {
          const prev = data.messages[i - 1];
          const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
          return (
            <div key={m.messageId}>
              {m.messageId === firstNew ? <p className="msg-day is-new"><span>New</span></p>
                : newDay ? <p className="msg-day"><span>{dayLabel(m.at)}</span></p> : null}
              <MessageItem m={m} names={names} />
            </div>
          );
        })}
      </div>
      {data.canPost ? <Composer channelId={channelId} label={data.label} people={people.data ?? []} onSent={() => void convo.reload()} />
        : <p className="msg-readonly">{data.state === 'read_only' ? 'This conversation is read-only now.' : 'Only leadership posts here.'}</p>}
      {details && (
        <Drawer label={`${data.label} details`} onClose={() => setDetails(false)}>
          <Details convo={data} people={people.data ?? []} onClose={() => setDetails(false)} onChanged={() => void convo.reload()} />
        </Drawer>
      )}
    </div>
  );
}

function MessageItem({ m, names }: { m: Message; names: string[] }) {
  return (
    <article className={`msg${m.mentionsMe ? ' is-mention' : ''}`} aria-label={`${m.author}, ${time(m.at)}`}>
      <span className="msg-av" aria-hidden="true">{initial(m.author)}</span>
      <div className="msg-b">
        <p className="msg-h"><b>{m.mine ? `${m.author} (you)` : m.author}</b><span className="msg-tag">{m.badge}</span><time dateTime={m.at}>{time(m.at)}</time>{m.edited && <span className="msg-edited">edited</span>}</p>
        {m.hidden ? <p className="msg-text is-hidden">Message hidden by a manager.</p> : <p className="msg-text">{highlight(m.text ?? '', names)}</p>}
      </div>
    </article>
  );
}

function highlight(text: string, names: string[]) {
  if (names.length === 0 || !text.includes('@')) return text;
  const esc = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
  const parts = text.split(new RegExp(`(@(?:${esc.join('|')}))`, 'g'));
  return parts.map((p, i) => (i % 2 === 1 ? <span key={i} className="msg-at">{p}</span> : p));
}

function Composer({ channelId, label, people, onSent }: { channelId: string; label: string; people: Person[]; onSent: () => void }) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const query = /(?:^|\s)@([^\s@]{0,20})$/.exec(text)?.[1];
  const matches = useMemo(() => (query === undefined ? [] : people.filter((p) => p.name.toLowerCase().startsWith(query.toLowerCase())).slice(0, 6)), [query, people]);

  const pick = (p: Person) => {
    setText((t) => t.replace(/@([^\s@]{0,20})$/, `@${p.name} `));
    setPicked((list) => (list.some((x) => x.memberId === p.memberId) ? list : [...list, p]));
    field.current?.focus();
  };
  const send = useCallback(async (e?: FormEvent) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true); setError(null);
    try {
      const mentions = picked.filter((p) => body.includes(`@${p.name}`)).map((p) => p.memberId);
      await rpc('send_message', { p_channel: channelId, p_body: body, p_mentions: mentions });
      setText(''); setPicked([]); onSent();
    } catch (err) {
      setError(messageFor(err));
    } finally { setBusy(false); }
  }, [text, busy, picked, channelId, onSent]);
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (matches.length > 0) pick(matches[0]); else void send();
    }
  };

  return (
    <form className="msg-compose" onSubmit={send}>
      {error && <p className="msg-error" role="alert">{error}</p>}
      {matches.length > 0 && (
        <ul className="msg-mentions" aria-label="People to mention">
          {matches.map((p) => (
            <li key={p.memberId}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}><b>{p.name}</b><span>{p.badge}</span></button></li>
          ))}
        </ul>
      )}
      <div className="msg-field">
        <label className="visually-hidden" htmlFor={`compose-${channelId}`}>Message {label}</label>
        <textarea id={`compose-${channelId}`} ref={field} rows={1} maxLength={4000} value={text} placeholder={`Message ${label}`}
          enterKeyHint="send" onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        <button type="submit" className="msg-send" disabled={!text.trim() || busy} aria-label="Send"><NavIcon name="send" /></button>
      </div>
      <p className="msg-hint">Type @ to mention someone. Enter sends; Shift+Enter adds a line.</p>
    </form>
  );
}

function Details({ convo, people, onClose, onChanged }: { convo: Conversation; people: Person[]; onClose: () => void; onChanged: () => void }) {
  const action = useAction(onChanged);
  const [level, setLevel] = useState<Notify>(convo.notify);
  const choose = async (n: Notify) => {
    const before = level;
    setLevel(n);
    const ok = await action.run(() => rpc('set_channel_notify', { p_channel: convo.channelId, p_level: n }), 'Saved.');
    if (!ok) setLevel(before);
  };
  return (
    <div className="msg-details">
      <div className="msg-details-head">
        <h2>{convo.label}</h2>
        <button type="button" className="btn btn-text" onClick={onClose}>Done</button>
      </div>
      <p className="msg-why">{convo.reason}</p>
      <Notice notice={action.notice} />
      <fieldset className="msg-notify">
        <legend>Notify me about</legend>
        <div className="msg-seg" role="radiogroup">
          {NOTIFY.map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={level === v} className={level === v ? 'is-on' : ''}
              disabled={action.busy} onClick={() => void choose(v)}>{l}</button>
          ))}
        </div>
        <p className="msg-hint">Announcements always reach you. Notifications never show the message itself.</p>
      </fieldset>
      <h3>People <span>{people.length}</span></h3>
      <ul className="msg-people">
        {people.map((p) => <li key={p.memberId}><span className="msg-av" aria-hidden="true">{initial(p.name)}</span><b>{p.name}</b><span>{p.badge}</span></li>)}
      </ul>
    </div>
  );
}
