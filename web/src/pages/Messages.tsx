import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { rpc, useAction, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { announceMessagesRead } from '../lib/messagesUnread';
import { Notice } from '../components/Ui';
import { Drawer } from '../components/Drawer';
import { NavIcon } from '../components/NavIcon';
import { EmptyState, ErrorState, SkeletonList } from '../components/States';
import '../styles/messages.css';
import '../styles/chats.css';
import { haptic } from '../lib/feedback';
import { useVisibleViewport } from '../lib/viewport';
import { MemberAvatar } from '../components/MemberAvatar';
import { useMemberPhotos } from '../lib/memberPhotos';
import { useDepartmentHues } from '../lib/colours';
import { departmentName, useDepartments } from '../lib/useDepartments';
import { useProfile } from '../lib/session';
import { removeImages, shrinkImage, uploadImage, type Prepared } from '../lib/messageFiles';
import { AnnounceForm, DrivePreviews, FlagForm, HideForm, ReadList, type MessagePicture } from '../components/MessageExtras';
import { ChannelInfoForm, EmojiPicker, ForwardForm } from '../components/MessageCompose';
import { FindDrawer, Gallery, type Hit } from '../components/MessageFind';
import { askForPreview, LinkPreview, Pictures, Sticker, StickerPicker, type Preview } from '../components/MessageRich';
import { EventCard, EventForm, MeetJoin, PollCard, PollForm, RulesForm, ScheduleSheet, type ChatEvent, type Poll, type Rules } from '../components/MessageLive';
import { formatMessage } from '../lib/messageFormat';
import { CardItem, MessageInfo, OnlineCount, OnlineDot, Presence, Ticks, TypingLine, usePresence } from '../components/MessagePresence';
import { seenText } from '../lib/presence';
import { draftKey as draftKeyFor } from '../lib/chatDock';
import { SectionTabs } from '../lib/sections';
import { useWide } from '../lib/useWide';
import { ChatSettings, Decisions, EmptyChats, MessageTask, NewChat, NotifyPrompt, useAssignableDepartments } from '../components/Chats';
import { AuditView, FlagsView, ReportsView, type FlagQueue } from './MessageOversight';

/** Shared profile photos for everyone in view (migration 7400), by member ID. */
const Photos = createContext<Record<string, string>>({});

export type ChannelMeta = { departmentId: string | null; description: string; icon: string; pinned: boolean; rules: Rules };

/** Department (for the colour), description, icon and the member's own pin, per conversation (RLS applies). */
export function useChannelMeta(version: number): Record<string, ChannelMeta> {
  const [map, setMap] = useState<Record<string, ChannelMeta>>({});
  useEffect(() => {
    let live = true;
    void Promise.all([
      supabase.from('channels').select('channel_id, department_id, description, icon, post_rule, pin_rule, share_rule, slow_seconds'),
      supabase.from('channel_settings').select('channel_id, pinned_at')
    ]).then(([channels, settings]) => {
      if (!live || !Array.isArray(channels.data)) return;
      const rows = (Array.isArray(settings.data) ? settings.data : []) as { channel_id: string; pinned_at: string | null }[];
      const pinned = new Set(rows.filter((s) => s.pinned_at).map((s) => s.channel_id));
      setMap(Object.fromEntries((channels.data as { channel_id: string; department_id: string | null; description: string | null; icon: string | null; post_rule?: string; pin_rule?: string; share_rule?: string; slow_seconds?: number }[])
        .map((c) => [c.channel_id, { departmentId: c.department_id, description: c.description ?? '', icon: c.icon ?? '', pinned: pinned.has(c.channel_id),
          rules: { post: c.post_rule ?? 'default', pin: c.pin_rule ?? 'default', share: c.share_rule ?? 'default', slow: c.slow_seconds ?? 0 } }])));
    });
    return () => { live = false; };
  }, [version]);
  return map;
}

/** Messaging (migrations 6000, 6100 and 8600 to 8640; spec docs/MESSAGING.md). */
type Kind = 'announce' | 'department' | 'division' | 'campaign' | 'drive' | 'group' | 'direct' | 'custom';
const isPrivate = (kind?: Kind) => kind === 'direct' || kind === 'custom';
type Notify = 'all' | 'mentions' | 'none';
export type Channel = {
  channelId: string; kind: Kind; label: string; state: 'open' | 'read_only'; reason: string; canPost: boolean; notify: Notify;
  withId?: string | null; unread: number; mentions: number; last: { author: string; mine: boolean; text: string | null; at: string } | null;
};
type Reaction = { emoji: string; count: number; mine: boolean };
export type Message = {
  messageId: string; authorId: string; author: string; badge: string; mine: boolean; text: string | null; hidden: boolean;
  mentionsMe: boolean; mentions: string[]; edited: boolean; at: string;
  canEdit: boolean; pinned: boolean; replies: number; lastReplyAt: string | null; reactions: Reaction[];
  title?: string | null; gotIt?: boolean | null; receipts?: { total: number; read: number } | null;
  image?: MessagePicture | null; hiddenReason?: string | null; removed?: boolean;
  images?: MessagePicture[]; sticker?: string | null; preview?: Preview | null;
  poll?: Poll | null; event?: ChatEvent | null;
  /** Who kept this message as a decision. */
  decision?: string | null;
  deleted?: boolean; canDelete?: boolean; forwarded?: boolean; quote?: { messageId: string; author: string; text: string | null } | null;
};
type Pin = { messageId: string; author: string; at: string; text: string | null; pinnedBy: string; pinnedAt: string };
export type Conversation = {
  channelId: string; label: string; state: 'open' | 'read_only'; canPost: boolean; canPin: boolean; reason: string; notify: Notify;
  lastReadAt: string | null; pins: Pin[]; messages: Message[];
  canAnnounce?: boolean; canModerate?: boolean; canShareImages?: boolean;
  kind?: Kind; withId?: string | null; iBlocked?: boolean;
};
type Pending = { messageId: string; channelId: string; channel: string; title: string; text: string; author: string; at: string };
type Thread = { channelId: string; label: string; canPost: boolean; canModerate?: boolean; canShareImages?: boolean; parent: Message; replies: Message[] };
type Person = { memberId: string; name: string; badge: string };
// @all mentions everyone in the conversation; the server expands it (migration 7000) and limits it
// to six an hour per member.
const EVERYONE: Person = { memberId: 'all', name: 'all', badge: 'Everyone in this conversation' };
const saysAll = (body: string) => /(?:^|\s)@all\b/i.test(body);
const HERE: Person = { memberId: 'here', name: 'here', badge: 'Online now (Tier 2 and up)' };
const saysHere = (body: string) => /(?:^|\s)@here\b/i.test(body);
// A role or a department can be mentioned too; the server expands it to the people in this conversation.
const ROLES: Person[] = [['lead', 'Lead'], ['co_lead', 'Co-lead'], ['volunteer', 'Volunteer'], ['intern', 'Intern']]
  .map(([id, name]) => ({ memberId: `role:${id}`, name, badge: 'Everyone with this role here' }));
function useGroups(): Person[] {
  const { byId } = useDepartments();
  return useMemo(() => [...ROLES, ...Object.values(byId).map((d) => ({ memberId: `dept:${d.department_id}`, name: d.name, badge: 'Everyone in this department here' }))], [byId]);
}

type Show = 'all' | 'people' | 'groups';
const SHOWS: [Show, string][] = [['all', 'All'], ['people', 'People'], ['groups', 'Groups']];
const ICON: Record<Kind, string> = { announce: 'megaphone', department: 'members', group: 'members', division: 'management', campaign: 'campaigns', drive: 'drives', direct: 'members', custom: 'members' };
const NOTIFY: [Notify, string][] = [['all', 'Every message'], ['mentions', 'Mentions only'], ['none', 'Nothing']];
/** The six quick reactions; the database accepts only these. */
const EMOJI: [string, string][] = [['👍', 'Thumbs up'], ['❤️', 'Heart'], ['😂', 'Laughing'], ['🎉', 'Party'], ['🙏', 'Thank you'], ['👀', 'Looking']];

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

export function MessagesPage() {
  const [params, setParams] = useSearchParams();
  const roles = useProfile().roles.map((r) => r.roleCode);
  const isHr = roles.includes('hr_admin');
  const isBoard = roles.includes('executive_council') || roles.includes('managing_trustee');
  const flags = useLoad(() => rpc<FlagQueue>('message_flag_queue'), [], { cacheKey: false });
  const canFlags = flags.data?.canReview ?? false;
  const flagCount = flags.data?.messages?.length ?? 0;
  const view = params.get('view') === 'audit' && isHr ? 'audit' : params.get('view') === 'reports' && isBoard ? 'reports'
    : (params.get('view') === 'flags' || params.get('c') === 'flags') && canFlags ? 'flags' : null;
  const open = view ? null : params.get('c');
  const thread = open ? params.get('t') : null;
  const list = useLoad(() => rpc<Channel[]>('my_channels'), [], { cacheKey: 'messages:list' });
  const pending = useLoad(() => rpc<Pending[]>('pending_announcements'), [], { cacheKey: false });
  const reloadChannels = list.reload, reloadPending = pending.reload;
  const reloadList = useCallback(async () => { await Promise.all([reloadChannels(), reloadPending()]); }, [reloadChannels, reloadPending]);
  const [problem, setProblem] = useState<string | null>(null);
  const [metaVersion, setMetaVersion] = useState(0);
  const meta = useChannelMeta(metaVersion);
  const [finding, setFinding] = useState(false);
  const [starting, setStarting] = useState(false);
  const sectionTabs = useContext(SectionTabs);
  const openHit = (h: Hit) => {
    setFinding(false);
    setParams({ c: h.channelId, ...(h.parentId ? { t: h.parentId } : {}), m: h.messageId });
  };
  const jumped = useCallback(() => setParams((p) => { p.delete('m'); return p; }, { replace: true }), [setParams]);

  // One Realtime subscription for the page. RLS decides which changes reach this member. New
  // messages arrive as inserts; replies, reactions, pins and edits touch the message (an update).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase.channel('messages:page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => { setTick((t) => t + 1); void reloadList(); }, 250);
      })
      .subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [reloadList]);

  const choose = (id: string | null) => setParams(id ? { c: id } : {}, { replace: false });
  const gotIt = (id: string) => {
    setProblem(null);
    void rpc('got_it', { p_message: id }).then(() => { void reloadList(); setTick((t) => t + 1); }, (err) => setProblem(messageFor(err)));
  };
  const openThread = (id: string | null) => {
    if (!open) return;
    setParams(id ? { c: open, t: id } : { c: open }, { replace: false });
  };
  const onRead = useCallback(() => { void reloadList(); announceMessagesRead(); }, [reloadList]);
  const channels = list.data ?? [];
  useVisibleViewport(Boolean(open || view));

  return (
    <div className={`page msg-page${open || view ? ' has-open' : ''}${thread ? ' has-thread' : ''}`}>
      <h1 className="visually-hidden">Messages</h1>
      <aside className="msg-list" aria-label="Conversations">
        {sectionTabs}
        <div className="msg-list-head">
          <h2>Messages</h2>
          <button type="button" className="btn btn-primary msg-new" aria-label="New chat" onClick={() => setStarting(true)}><NavIcon name="plus" />New</button>
          <button type="button" className="msg-find-btn" aria-label="Find messages" title="Search, mentions and saved" onClick={() => setFinding(true)}><NavIcon name="search" /></button>
          {isHr && <button type="button" className="btn btn-text" onClick={() => setParams({ view: 'audit' })}>Audit</button>}
          {isBoard && <button type="button" className="btn btn-text" onClick={() => setParams({ view: 'reports' })}>Audit reports</button>}
          {canFlags && <button type="button" className="btn btn-text" onClick={() => setParams({ view: 'flags' })}>
            Flags{flagCount > 0 && <span className="msg-count">{flagCount}<span className="visually-hidden"> waiting</span></span>}</button>}
        </div>
        {problem && <p className="msg-error" role="alert">{problem}</p>}
        <NotifyPrompt />
        {Array.isArray(pending.data) && pending.data.length > 0 && (
          <ul className="msg-pending" aria-label="Announcements waiting for you">
            {pending.data.map((a) => (
              <li key={a.messageId}>
                <p className="msg-pending-meta">{a.channel} · {a.author} · {when(a.at)}</p>
                <button type="button" className="msg-pending-title" onClick={() => choose(a.channelId)}>{a.title}</button>
                <p className="msg-pending-text">{a.text}</p>
                <button type="button" className="btn btn-primary" onClick={() => gotIt(a.messageId)}>Got it</button>
              </li>
            ))}
          </ul>
        )}
        {list.error && !list.data ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
          : list.loading && !list.data ? <SkeletonList label="Loading conversations" />
          : <ChannelList channels={channels} open={open} onOpen={choose} meta={meta} />}
      </aside>
      <section className="msg-main" aria-label="Conversation">
        {view === 'audit' ? <AuditView onBack={() => choose(null)} />
          : view === 'reports' ? <ReportsView onBack={() => choose(null)} />
          : view === 'flags' ? <FlagsView queue={flags.data} onChanged={() => void flags.reload()} onOpen={(id) => choose(id)} onBack={() => choose(null)} />
          : open ? <ConversationView key={open} channelId={open} tick={tick} threadId={thread} onBack={() => choose(null)} onRead={onRead} onThread={openThread}
              meta={meta[open]} onMeta={() => setMetaVersion((v) => v + 1)} jumpTo={params.get('m')} onJumped={jumped} onOpenHit={openHit} />
          : <div className="msg-pick"><EmptyState title="Choose a chat">Or press New chat to write to someone.</EmptyState></div>}
      </section>
      {starting && <NewChat onClose={() => setStarting(false)} onOpen={(id) => { setStarting(false); void reloadList(); choose(id); }} />}
      {finding && <FindDrawer onOpen={openHit} onClose={() => setFinding(false)} />}
      {open && thread && <ThreadPanel key={thread} messageId={thread} tick={tick} onClose={() => openThread(null)} />}
    </div>
  );
}

/** Every chat in one list: pinned first, then newest. Chats nobody has written in fold away. */
export function ChannelList({ channels, open, onOpen, meta }: {
  channels: Channel[]; open: string | null; onOpen: (id: string) => void; meta: Record<string, ChannelMeta>;
}) {
  const hues = useDepartmentHues();
  const { byId } = useDepartments();
  const [show, setShow] = useState<Show>('all');
  const [quiet, setQuiet] = useState(false);
  const photos = useMemberPhotos(channels.flatMap((c) => (c.withId ? [c.withId] : [])));
  if (channels.length === 0) return <EmptyChats />;
  const isPinned = (c: Channel) => !!meta[c.channelId]?.pinned;
  const kept = channels.filter((c) => show === 'all' || (c.kind === 'direct') === (show === 'people'));
  const ordered = [...kept.filter(isPinned), ...kept.filter((c) => !isPinned(c))];
  const live = ordered.filter((c) => c.last || isPinned(c) || c.channelId === open || isPrivate(c.kind));
  const folded = live.length === 0 ? [] : ordered.filter((c) => !live.includes(c));
  const row = (c: Channel) => {
    const said = c.last ? (c.last.text ?? 'Message removed') : c.state === 'read_only' ? 'Closed' : 'No messages yet';
    const who = !c.last ? '' : c.last.mine ? 'You: ' : c.kind === 'direct' ? '' : `${c.last.author.split(' ')[0]}: `;
    // Gold only when a person is waiting on this member: a private message, or their name.
    const waiting = c.kind === 'direct' || c.mentions > 0;
    return (
      <li key={c.channelId}>
        <button type="button" className={`msg-row${c.channelId === open ? ' is-on' : ''}${c.unread ? ' is-unread' : ''}`}
          aria-current={c.channelId === open ? 'true' : undefined} onClick={() => onOpen(c.channelId)}>
          {c.kind === 'direct' && c.withId
            ? <span className="msg-who"><MemberAvatar memberId={c.withId} name={c.label} photo={photos[c.withId]} /></span>
            : <ChannelTile kind={c.kind} icon={meta[c.channelId]?.icon}
                hue={meta[c.channelId]?.departmentId ? hues[meta[c.channelId].departmentId!] : undefined}
                title={meta[c.channelId]?.departmentId ? departmentName(byId, meta[c.channelId].departmentId!) : undefined} />}
          <span className="msg-row-main">
            <span className="msg-row-top"><b>{c.label}</b>{isPinned(c) && <span className="msg-row-pin"><NavIcon name="pin" /><span className="visually-hidden">Pinned</span></span>}{c.last && <time>{when(c.last.at)}</time>}</span>
            <span className="msg-row-sub">
              <span>{who}{said}</span>
              {c.unread > 0 && <span className={`msg-count${waiting ? ' is-you' : ''}`}>{c.mentions && c.kind !== 'direct' ? '@' : c.unread}<span className="visually-hidden"> unread</span></span>}
            </span>
          </span>
        </button>
      </li>
    );
  };
  return (
    <nav className="msg-groups" aria-label="Chats">
      <div className="msg-seg" role="group" aria-label="Show">
        {SHOWS.map(([v, l]) => <button key={v} type="button" aria-pressed={show === v} className={show === v ? 'is-on' : ''} onClick={() => setShow(v)}>{l}</button>)}
      </div>
      {ordered.length === 0 ? <p className="msg-empty">{show === 'people' ? 'No private chats yet. Press New chat to start one.' : 'No groups yet.'}</p> : (
        <ul>{(live.length ? live : ordered).map(row)}{quiet && folded.map(row)}</ul>
      )}
      {folded.length > 0 && <button type="button" className="btn btn-text msg-quiet" aria-expanded={quiet} onClick={() => setQuiet((q) => !q)}>
        {quiet ? 'Hide chats with no messages' : `${folded.length} ${folded.length === 1 ? 'chat' : 'chats'} with no messages`}</button>}
    </nav>
  );
}

function ChannelTile({ kind, icon, hue, title }: { kind: Kind; icon?: string; hue?: number; title?: string }) {
  const coloured = kind === 'department' && hue !== undefined;
  return (
    <span className={`msg-tile k-${kind}${coloured ? ' hue is-dept' : ''}`} style={coloured ? { '--h': hue } as CSSProperties : undefined}
      aria-hidden="true" title={coloured ? title : undefined}>
      {icon ? <span className="msg-tile-emoji">{icon}</span> : <NavIcon name={ICON[kind]} />}
    </span>
  );
}

type Ctx = { channelId: string; canPost: boolean; canPin: boolean; canModerate: boolean; open: boolean; inThread: boolean; kind?: Kind };

/** Message actions shared by the conversation and the thread panel. */
function useMessageActions(reload: () => void, onThread?: (id: string) => void) {
  const [flash, setFlash] = useState<string | null>(null);
  const [menu, setMenu] = useState<Message | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [hiding, setHiding] = useState<Message | null>(null);
  const [flagging, setFlagging] = useState<Message | null>(null);
  const [readers, setReaders] = useState<Message | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [picking, setPicking] = useState<Message | null>(null);
  const [deleting, setDeleting] = useState<Message | null>(null);
  const [quoting, setQuoting] = useState<Message | null>(null);
  const [info, setInfo] = useState<Message | null>(null);
  const [tasking, setTasking] = useState<Message | null>(null);
  const [timing, setTiming] = useState<string | null>(null);
  const [reportPrivate, setReportPrivate] = useState(false);
  const canAssign = useAssignableDepartments().length > 0;
  // Which messages I have saved (my own rows only, by RLS); read when the sheet opens.
  const [saved, setSaved] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!menu) return;
    void supabase.from('message_saved').select('message_id').eq('message_id', menu.messageId).then(({ data }) => {
      setSaved(new Set(Array.isArray(data) ? data.map((r) => r.message_id as string) : []));
    });
  }, [menu]);
  const call = useCallback(async (fn: string, args: Record<string, unknown>, done?: string) => {
    setFlash(null);
    try { await rpc(fn, args); if (done) setFlash(done); reload(); return true; }
    catch (err) { setFlash(messageFor(err)); return false; }
  }, [reload]);
  const react = (m: Message, emoji: string) => void call('toggle_reaction', { p_message: m.messageId, p_emoji: emoji });
  return {
    flash, setFlash, menu, setMenu, editing, setEditing, call, react, setReaders, quoting, setQuoting,
    gotIt: (m: Message) => void call('got_it', { p_message: m.messageId }),
    drawers: () => (
      <>
        {tasking && <MessageTask text={tasking.text ?? ''} author={tasking.author} onClose={() => setTasking(null)} onDone={() => { setTasking(null); setFlash('Task assigned. It is in their My work.'); }} />}
        {timing && <EventForm channelId={timing} onClose={() => setTiming(null)} onSent={reload} />}
        {flagging && <FlagForm isPrivate={reportPrivate} messageId={flagging.messageId} author={flagging.author} onClose={() => setFlagging(null)}
          onFlagged={() => setFlash(reportPrivate ? 'Sent to HR.' : 'Sent to the managers of this conversation and HR.')} />}
        {hiding && <HideForm messageId={hiding.messageId} author={hiding.author} onClose={() => setHiding(null)} onHidden={reload} />}
        {info && <MessageInfo messageId={info.messageId} onClose={() => setInfo(null)} />}
        {readers && <ReadList messageId={readers.messageId} title={readers.title ?? ''} onClose={() => setReaders(null)} />}
        {forwarding && <ForwardForm message={forwarding} onClose={() => setForwarding(null)} onSent={(label) => { setFlash(`Forwarded to ${label}.`); reload(); }} />}
        {picking && <EmojiPicker label="React" onPick={(e) => react(picking, e)} onClose={() => setPicking(null)} />}
        {deleting && (
          <Drawer label="Delete message" onClose={() => setDeleting(null)}>
            <div className="msg-details">
              <div className="msg-details-head"><h2>Delete for everyone?</h2><button type="button" className="btn btn-text" onClick={() => setDeleting(null)}>Cancel</button></div>
              <p className="msg-why">Members will see “Message deleted”. Moderators and HR can still read the text. This cannot be undone.</p>
              <button type="button" className="btn btn-primary" onClick={() => { const m = deleting; setDeleting(null); void call('delete_message', { p_message: m.messageId }, 'Deleted.'); }}>Delete for everyone</button>
            </div>
          </Drawer>
        )}
      </>
    ),
    sheet: (m: Message, ctx: Ctx) => (
      <ActionSheet m={m} onClose={() => setMenu(null)}>
        {ctx.open && !m.hidden && (
          <div className="msg-sheet-react" role="group" aria-label="React">
            {EMOJI.map(([e, label]) => (
              <button key={e} type="button" aria-label={label} aria-pressed={m.reactions.some((r) => r.emoji === e && r.mine)}
                onClick={() => { setMenu(null); react(m, e); }}>{e}</button>
            ))}
            <button type="button" aria-label="More emoji" onClick={() => { setMenu(null); setPicking(m); }}><NavIcon name="plus" /></button>
          </div>
        )}
        <ul className="msg-sheet-list">
          <CardItem memberId={m.authorId} onPick={() => setMenu(null)} />
          {m.mine && !m.hidden && !m.removed && (
            <li><button type="button" onClick={() => { setMenu(null); setInfo(m); }}><NavIcon name="records" />Message info</button></li>
          )}
          {ctx.canPost && !m.hidden && !m.removed && (
            <li><button type="button" onClick={() => { setMenu(null); setQuoting(m); }}><NavIcon name="reply" />Reply</button></li>
          )}
          {canAssign && m.text && !m.hidden && !m.removed && (
            <li><button type="button" onClick={() => { setMenu(null); setTasking(m); }}><NavIcon name="work" />Make it a task</button></li>
          )}
          {!ctx.inThread && ctx.canPost && !m.hidden && !m.removed && (<>
            <li><button type="button" onClick={() => { setMenu(null); setTiming(ctx.channelId); }}><NavIcon name="calendar" />Set a time</button></li>
            <li><button type="button" onClick={() => { setMenu(null); void call('toggle_decision', { p_message: m.messageId }, m.decision ? 'No longer kept as a decision.' : 'Kept as a decision. Find it in this chat’s details.'); }}>
              <NavIcon name="check" />{m.decision ? 'Not a decision' : 'Keep as a decision'}</button></li>
          </>)}
          {!m.hidden && !m.removed && (
            <li><button type="button" onClick={() => { setMenu(null); setForwarding(m); }}><NavIcon name="next" />Forward</button></li>
          )}
          {!m.hidden && !m.removed && (
            <li><button type="button" onClick={() => { setMenu(null); void call('toggle_saved', { p_message: m.messageId }, saved.has(m.messageId) ? 'Removed from saved.' : 'Saved.'); }}>
              <NavIcon name="flag" />{saved.has(m.messageId) ? 'Remove from saved' : 'Save'}</button></li>
          )}
          <li><button type="button" onClick={() => {
            setMenu(null);
            const url = new URL(window.location.href);
            const parent = url.searchParams.get('t');
            url.search = new URLSearchParams({ c: ctx.channelId, ...(ctx.inThread && parent ? { t: parent } : {}), m: m.messageId }).toString();
            void navigator.clipboard?.writeText(url.toString()).then(() => setFlash('Link copied.'), () => setFlash('Copying is blocked in this browser.'));
          }}><NavIcon name="records" />Copy link</button></li>
          {!ctx.inThread && onThread && ctx.canPost && !m.hidden && (
            <li><button type="button" onClick={() => { setMenu(null); onThread(m.messageId); }}><NavIcon name="messages" />Reply in thread</button></li>
          )}
          {!m.hidden && m.text && (
            <li><button type="button" onClick={() => {
              setMenu(null);
              void navigator.clipboard?.writeText(m.text ?? '').then(() => setFlash('Copied.'), () => setFlash('Copying is blocked in this browser.'));
            }}><NavIcon name="records" />Copy text</button></li>
          )}
          {!ctx.inThread && !m.mine && (
            <li><button type="button" onClick={() => { setMenu(null); void call('mark_channel_unread', { p_message: m.messageId }, 'Marked unread from here.'); }}><NavIcon name="inbox" />Mark unread</button></li>
          )}
          {!ctx.inThread && ctx.canPin && !m.hidden && (
            <li><button type="button" onClick={() => { setMenu(null); void call(m.pinned ? 'unpin_message' : 'pin_message', { p_message: m.messageId }, m.pinned ? 'Unpinned.' : 'Pinned.'); }}>
              <NavIcon name="pin" />{m.pinned ? 'Unpin' : 'Pin to the conversation'}</button></li>
          )}
          {m.canEdit && (
            <li><button type="button" onClick={() => { setMenu(null); setEditing(m.messageId); }}><NavIcon name="edit" />Edit</button></li>
          )}
          {m.canDelete && (
            <li><button type="button" onClick={() => { setMenu(null); setDeleting(m); }}><NavIcon name="close" />Delete for everyone</button></li>
          )}
          {ctx.canModerate && !m.hidden && !m.removed && (
            <li><button type="button" onClick={() => { setMenu(null); setHiding(m); }}><NavIcon name="close" />Hide message</button></li>
          )}
          {(isPrivate(ctx.kind) || !ctx.canModerate) && !m.mine && !m.hidden && !m.removed && (
            <li><button type="button" onClick={() => { setMenu(null); setReportPrivate(isPrivate(ctx.kind)); setFlagging(m); }}><NavIcon name="flag" />{isPrivate(ctx.kind) ? 'Report to HR' : 'Flag to a manager'}</button></li>
          )}
        </ul>
      </ActionSheet>
    )
  };
}

export function ConversationView({ channelId, tick, threadId, onBack, onRead, onThread, meta, onMeta, jumpTo, onJumped, onOpenHit, docked = false }: {
  /** Beside another page: no second column, and Back is always there. */
  docked?: boolean;
  channelId: string; tick: number; threadId: string | null; onBack: () => void; onRead: () => void; onThread: (id: string | null) => void;
  meta?: ChannelMeta; onMeta: () => void; jumpTo: string | null; onJumped: () => void; onOpenHit: (h: Hit) => void;
}) {
  const groupNames = useGroups().map((g) => g.name);
  // Null shows the latest messages; a time shows the page that ends there.
  const [before, setBefore] = useState<string | null>(null);
  const convo = useLoad(() => rpc<Conversation>('channel_messages', { p_channel: channelId, ...(before ? { p_before: before } : {}) }), [channelId, tick, before], { cacheKey: false });
  const [gallery, setGallery] = useState(false);
  const pending = useRef<string | null>(null);
  const people = useLoad(() => rpc<Person[]>('channel_people', { p_channel: channelId }), [channelId], { cacheKey: false });
  const [details, setDetails] = useState(false);
  const wide = useWide();
  const [pinsOpen, setPinsOpen] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [readMark, setReadMark] = useState<string | null | undefined>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const data = convo.data;
  const photos = useMemberPhotos([...(people.data ?? []).map((p) => p.memberId), ...(data?.messages ?? []).map((m) => m.authorId)]);
  const reloadConvo = convo.reload;
  // Actions here can change the conversation list too (mark unread, a reply), so refresh both.
  const reload = useCallback(() => { void reloadConvo(); onRead(); }, [reloadConvo, onRead]);
  const sent = useCallback(() => { if (before) setBefore(null); else reload(); }, [before, reload]);
  const acts = useMessageActions(reload, (id) => onThread(id));

  // Remember where "New" starts before marking the channel read.
  useEffect(() => {
    if (!data || readMark !== undefined) return;
    setReadMark(data.lastReadAt);
    void rpc('mark_channel_read', { p_channel: channelId }).then(onRead, () => undefined);
  }, [data, readMark, channelId, onRead]);
  useEffect(() => {
    const mark = () => { if (document.visibilityState === 'visible') void rpc('mark_channel_read', { p_channel: channelId }).then(onRead, () => undefined); };
    if (tick > 0 && data) mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [data?.messages.length]);

  const show = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash');
    return true;
  };
  // Goes to a message or a date, loading the older page that holds it when it is not on screen.
  const goTo = async (to: { messageId?: string; date?: string }) => {
    setPinsOpen(false); setDetails(false);
    if (to.messageId && show(to.messageId)) return;
    try {
      const a = await rpc<{ messageId: string; before: string | null }>('message_anchor', { p_channel: channelId, p_message: to.messageId ?? null, p_date: to.date ?? null });
      if (a.before === before && show(a.messageId)) return;
      pending.current = a.messageId;
      setBefore(a.before);
    } catch (err) { acts.setFlash(messageFor(err)); }
  };
  const jump = (id: string) => void goTo({ messageId: id });
  useEffect(() => {
    if (pending.current && data && show(pending.current)) pending.current = null;
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  // A copied link or a search result opens at its message once the conversation has loaded.
  useEffect(() => {
    if (!data || !jumpTo) return;
    onJumped();
    requestAnimationFrame(() => jump(jumpTo));
  }, [data, jumpTo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (convo.error && !data) return <div className="msg-convo"><ErrorState message={convo.error} onRetry={() => void convo.reload()} /></div>;
  if (!data) return <div className="msg-convo"><SkeletonList label="Loading messages" /></div>;
  const names = ['all', 'here', ...(people.data ?? []).map((p) => p.name), ...groupNames];
  const firstNew = data.messages.find((m) => !m.mine && readMark !== undefined && (readMark === null || m.at > readMark))?.messageId;
  const ctx = { channelId, canPost: data.canPost, canPin: data.canPin, canModerate: !!data.canModerate, open: data.state === 'open', inThread: false, kind: data.kind };

  return (
    <Presence channelId={channelId}>
    <Photos.Provider value={photos}>
    <div className="msg-convo">
      <header className="msg-head">
        <button type="button" className={`msg-back${docked ? '' : ' compact-only'}`} onClick={onBack} aria-label="Back to chats"><NavIcon name="back" /></button>
        <button type="button" className="msg-title" onClick={() => setDetails(true)}>
          <b>{data.label}</b>
          <span>{data.kind === 'direct' ? <SeenLine memberId={data.withId} /> : <>{people.data ? `${people.data.length} ${people.data.length === 1 ? 'person' : 'people'}` : 'People'}<OnlineCount /></>}</span>
        </button>
        {data.canAnnounce && (
          <button type="button" className="btn btn-secondary msg-announce-btn" onClick={() => setAnnouncing(true)}><NavIcon name="megaphone" />Announce</button>
        )}
      </header>
      {data.pins.length > 0 && (
        <button type="button" className="msg-pins" onClick={() => setPinsOpen(true)}>
          <NavIcon name="pin" />
          <span><b>{data.pins.length === 1 ? 'Pinned' : `${data.pins.length} pinned`}</b> {data.pins[0].text ?? 'Message hidden'}</span>
        </button>
      )}
      {acts.flash && <p className="msg-flash" role="status">{acts.flash}<button type="button" aria-label="Dismiss" onClick={() => acts.setFlash(null)}><NavIcon name="close" /></button></p>}
      <div className="msg-scroll" ref={scroller}>
        {data.messages.length === 0 && <p className="msg-empty">{data.kind === 'direct' ? `Only you and ${data.label} see this chat. HR can open it only with a written reason, which is recorded.` : 'No messages yet. Say hello.'}</p>}
        {data.messages.map((m, i) => {
          const prev = data.messages[i - 1];
          const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
          return (
            <div key={m.messageId}>
              {m.messageId === firstNew ? <p className="msg-day is-new"><span>New</span></p>
                : newDay ? <p className="msg-day"><span>{dayLabel(m.at)}</span></p> : null}
              <MessageItem m={m} names={names} people={people.data ?? []} open={ctx.open} pair={data.kind === 'direct'}
                follows={!newDay && m.messageId !== firstNew && prev.authorId === m.authorId && !prev.title && !m.title && Date.parse(m.at) - Date.parse(prev.at) < 5 * 60e3} active={m.messageId === threadId}
                editing={acts.editing === m.messageId} onStopEdit={() => acts.setEditing(null)} onSaved={reload} onError={acts.setFlash}
                onMenu={() => acts.setMenu(m)} onReact={(e) => acts.react(m, e)}
                onThread={ctx.canPost || m.replies > 0 ? () => onThread(m.messageId) : undefined}
                onGotIt={() => acts.gotIt(m)} onReaders={() => acts.setReaders(m)}
                onReply={ctx.canPost ? () => acts.setQuoting(m) : undefined} onJump={jump} onAct={(fn, args) => void acts.call(fn, args)} />
            </div>
          );
        })}
      </div>
      {before && <button type="button" className="btn btn-secondary msg-latest" onClick={() => setBefore(null)}>Back to the latest messages</button>}
      <TypingLine />
      {data.canPost ? <Composer channelId={channelId} label={data.label} people={people.data ?? []} canShare={!!data.canShareImages} onSent={sent}
          quote={acts.quoting} onClearQuote={() => acts.setQuoting(null)} />
        
        : <p className="msg-readonly">{data.state === 'read_only' ? 'Nobody can write here any more.' : data.iBlocked ? `You blocked ${data.label}. Unblock them in this chat’s details.` : data.kind === 'direct' ? 'You can’t send messages in this chat.' : channelId === 'announce' ? 'Only leadership posts here.' : 'Only some people can post here.'}</p>}
      {acts.menu && acts.sheet(acts.menu, ctx)}
      {acts.drawers()}
      {announcing && <AnnounceForm channelId={channelId} label={data.label} onClose={() => setAnnouncing(false)} onPosted={reload} />}
      {pinsOpen && (
        <Drawer beside label="Pinned messages" onClose={() => setPinsOpen(false)}>
          <div className="msg-details">
            <div className="msg-details-head"><h2>Pinned</h2><button type="button" className="btn btn-text" onClick={() => setPinsOpen(false)}>Done</button></div>
            <ul className="msg-pin-list">
              {data.pins.map((p) => (
                <li key={p.messageId}>
                  <button type="button" onClick={() => jump(p.messageId)}>
                    <span className="msg-pin-meta"><b>{p.author}</b> · {when(p.at)}</span>
                    <span className="msg-pin-text">{p.text ?? 'Message hidden by a manager.'}</span>
                    <span className="msg-pin-by">Pinned by {p.pinnedBy}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Drawer>
      )}
      {gallery && <Gallery channelId={channelId} onClose={() => setGallery(false)} onOpen={(h) => { setGallery(false); onOpenHit(h); }} />}
      {details && (
        <Drawer beside label={`${data.label} details`} onClose={() => setDetails(false)}>
          <Details convo={data} onLeft={() => { setDetails(false); onBack(); onRead(); }} people={people.data ?? []} meta={meta} onClose={() => setDetails(false)} onChanged={() => { reload(); onMeta(); }}
            onDate={(date) => void goTo({ date })} onGallery={() => { setDetails(false); setGallery(true); }} />
        </Drawer>
      )}
    </div>
    {wide && !docked && data.kind !== 'direct' && !threadId && !details && !pinsOpen && !gallery && <InThisChat channelId={channelId} version={convo.data} people={people.data ?? []} pins={data.pins} onJump={jump} onDetails={() => setDetails(true)} />}
    </Photos.Provider>
    </Presence>
  );
}

/** Laptops: who is in the conversation and what is pinned, beside it. */
function InThisChat({ channelId, version, people, pins, onJump, onDetails }: { channelId: string; version: unknown; people: Person[]; pins: Pin[]; onJump: (id: string) => void; onDetails: () => void }) {
  return (
    <aside className="msg-aside" aria-label="In this chat">
      <h3>In this chat <span>{people.length || ''}</span></h3>
      <PeopleList people={people} />
      {pins.length > 0 && <>
        <h3>Pinned</h3>
        <ul className="msg-aside-pins">{pins.map((p) => <li key={p.messageId}><button type="button" onClick={() => onJump(p.messageId)}><b>{p.author}</b><span>{p.text ?? 'Message hidden by a manager.'}</span></button></li>)}</ul>
      </>}
      <Decisions channelId={channelId} version={version} onJump={onJump} />
      <button type="button" className="btn btn-secondary" onClick={onDetails}>Settings and details</button>
    </aside>
  );
}

/** In a private chat the header says when the other person was last here. */
function SeenLine({ memberId }: { memberId?: string | null }) {
  const { here } = usePresence();
  const h = memberId ? here.get(memberId) : undefined;
  return <>{(h && [h.status, seenText(h.online, h.lastSeen)].filter(Boolean).join(' · ')) || 'Private chat'}</>;
}

function PeopleList({ people }: { people: Person[] }) {
  const photos = useContext(Photos);
  const { here, openCard } = usePresence();
  return (
    <ul className="msg-people">
      {people.map((p) => {
        const h = here.get(p.memberId);
        const line = [p.badge, h?.status, h && seenText(h.online, h.lastSeen)].filter(Boolean).join(' · ');
        return (
          <li key={p.memberId}>
            <button type="button" className="msg-person" onClick={() => openCard(p.memberId)}>
              <span className="msg-who"><MemberAvatar memberId={p.memberId} name={p.name} photo={photos[p.memberId]} /><OnlineDot memberId={p.memberId} /></span>
              <b>{p.name}</b><span>{line}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ThreadPanel({ messageId, tick, onClose }: { messageId: string; tick: number; onClose: () => void }) {
  const groupNames = useGroups().map((g) => g.name);
  const thread = useLoad(() => rpc<Thread>('thread_messages', { p_message: messageId }), [messageId, tick], { cacheKey: false });
  const data = thread.data;
  const people = useLoad(() => (data ? rpc<Person[]>('channel_people', { p_channel: data.channelId }) : Promise.resolve([] as Person[])),
    [data?.channelId], { cacheKey: false });
  const photos = useMemberPhotos([...(people.data ?? []).map((p) => p.memberId), ...(data ? [data.parent, ...data.replies] : []).map((m) => m.authorId)]);
  const reloadThread = thread.reload;
  const reload = useCallback(() => void reloadThread(), [reloadThread]);
  const acts = useMessageActions(reload);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [data?.replies.length]);
  const names = ['all', ...(people.data ?? []).map((p) => p.name), ...groupNames];
  // Moderators hide replies from the thread too; the server decides who may.
  const ctx = { channelId: data?.channelId ?? '', canPost: data?.canPost ?? false, canPin: false, canModerate: !!data?.canModerate, open: data?.canPost ?? false, inThread: true };
  const item = (m: Message) => (
    <MessageItem key={m.messageId} m={m} names={names} people={people.data ?? []} open={ctx.open}
      editing={acts.editing === m.messageId} onStopEdit={() => acts.setEditing(null)} onSaved={reload} onError={acts.setFlash}
      onMenu={() => acts.setMenu(m)} onReact={(e) => acts.react(m, e)} onGotIt={() => acts.gotIt(m)} onReaders={() => acts.setReaders(m)}
      onReply={ctx.canPost ? () => acts.setQuoting(m) : undefined} onAct={(fn, args) => void acts.call(fn, args)} />
  );

  return (
    <Presence channelId={data?.channelId ?? ''}>
    <Photos.Provider value={photos}>
    <aside className="msg-thread" aria-label="Thread">
      <header className="msg-head">
        <button type="button" className="msg-back" onClick={onClose} aria-label="Close thread"><NavIcon name="back" /></button>
        <div className="msg-title is-static"><b>Thread</b><span>{data?.label ?? ''}</span></div>
      </header>
      {acts.flash && <p className="msg-flash" role="status">{acts.flash}<button type="button" aria-label="Dismiss" onClick={() => acts.setFlash(null)}><NavIcon name="close" /></button></p>}
      {thread.error && !data ? <ErrorState message={thread.error} onRetry={() => void thread.reload()} />
        : !data ? <SkeletonList label="Loading the thread" />
        : (
          <>
            <div className="msg-scroll" ref={scroller}>
              {item(data.parent)}
              <p className="msg-day"><span>{data.replies.length === 0 ? 'No replies yet' : `${data.replies.length} ${data.replies.length === 1 ? 'reply' : 'replies'}`}</span></p>
              {data.replies.map(item)}
            </div>
            {data.canPost && <Composer channelId={data.channelId} parent={messageId} label="the thread" people={people.data ?? []} canShare={!!data.canShareImages} onSent={reload}
              quote={acts.quoting} onClearQuote={() => acts.setQuoting(null)} />}
          </>
        )}
      {acts.menu && acts.sheet(acts.menu, ctx)}
      {acts.drawers()}
    </aside>
    </Photos.Provider>
    </Presence>
  );
}

function MessageItem({ m, names, people, open, follows = false, pair = false, active, editing, onStopEdit, onSaved, onError, onMenu, onReact, onThread, onGotIt, onReaders, onReply, onJump, onAct }: {
  /** follows: same person, minutes later. pair: a private chat, where names add nothing. */
  follows?: boolean; pair?: boolean;
  m: Message; names: string[]; people: Person[]; open: boolean; active?: boolean; editing: boolean;
  onStopEdit: () => void; onSaved: () => void; onError: (text: string) => void;
  onMenu: () => void; onReact: (emoji: string) => void; onThread?: () => void; onGotIt: () => void; onReaders: () => void;
  onReply?: () => void; onJump?: (id: string) => void; onAct: (fn: string, args: Record<string, unknown>) => void;
}) {
  // Press and hold on touch screens; right-click or Enter elsewhere. Moving the finger cancels.
  const hold = useRef<{ x: number; y: number; timer: number } | null>(null);
  const cancelHold = () => { if (hold.current) { clearTimeout(hold.current.timer); hold.current = null; } };
  useEffect(() => cancelHold, []);
  const photos = useContext(Photos);
  const { openCard } = usePresence();
  // Swipe right to reply (touch). The row follows the finger up to 72px, then springs back.
  const swipe = useRef<{ x: number; y: number; on: boolean } | null>(null);
  const row = useRef<HTMLElement>(null);
  const canSwipe = !!onReply && !m.hidden && !m.removed && !editing;
  const slide = (x: number) => { const el = row.current; if (el) { el.style.translate = x ? `${x}px 0` : ''; el.classList.toggle('is-swiping', x > 0); } };
  const endSwipe = (dx: number) => {
    if (swipe.current?.on && dx > 56) { haptic('tick'); onReply?.(); }
    swipe.current = null; slide(0);
  };

  return (
    <article ref={row} id={`msg-${m.messageId}`} className={`msg${m.mine ? ' is-mine' : ''}${m.mentionsMe ? ' is-mention' : ''}${active ? ' is-active' : ''}${follows ? ' is-next' : ''}${pair ? ' is-pair' : ''}`}
      aria-label={`${m.author}, ${time(m.at)}`} tabIndex={0}
      onContextMenu={(e) => { if (editing) return; e.preventDefault(); cancelHold(); onMenu(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget && !editing) { e.preventDefault(); onMenu(); } }}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' || editing) return;
        cancelHold();
        if (canSwipe) swipe.current = { x: e.clientX, y: e.clientY, on: false };
        hold.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { hold.current = null; haptic('tick'); onMenu(); }, 450) };
      }}
      onPointerMove={(e) => {
        if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 10) cancelHold();
        const s = swipe.current;
        if (!s) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (!s.on && Math.abs(dy) > 10) { swipe.current = null; return; }
        if (!s.on && dx > 10) s.on = true;
        if (s.on) slide(Math.max(0, Math.min(72, dx)));
      }}
      onPointerUp={(e) => { cancelHold(); endSwipe(swipe.current ? e.clientX - swipe.current.x : 0); }}
      onPointerCancel={() => { cancelHold(); endSwipe(0); }}>
      {/* A shortcut for pointers; keyboards use “Profile card” in the message menu. */}
      <button type="button" className="msg-who" tabIndex={-1} aria-hidden="true" onClick={() => openCard(m.authorId)}>
        <MemberAvatar memberId={m.authorId} name={m.author} photo={photos[m.authorId]} /><OnlineDot memberId={m.authorId} />
      </button>
      <div className="msg-b">
        <p className="msg-h">
          <b>{m.mine ? 'You' : m.author}</b><time dateTime={m.at}>{time(m.at)}</time>
          {m.edited && <span className="msg-edited">edited</span>}
          {m.mine && !m.hidden && !m.removed && <Ticks at={m.at} />}
          {m.pinned && <span className="msg-edited"><NavIcon name="pin" /><span className="visually-hidden">Pinned</span></span>}
        </p>
        {m.forwarded && !m.hidden && <p className="msg-fwd"><NavIcon name="next" />Forwarded</p>}
        {m.quote && !m.hidden && !m.removed && (
          <button type="button" className="msg-quote" onClick={() => onJump?.(m.quote!.messageId)} disabled={!onJump}>
            <b>{m.quote.author}</b><span>{m.quote.text ?? 'Message removed'}</span>
          </button>
        )}
        {editing ? <EditBox m={m} people={people} onDone={() => { onStopEdit(); onSaved(); }} onCancel={onStopEdit} onError={onError} />
          : m.removed ? <p className="msg-text is-hidden">Removed after one year.</p>
          : m.hidden ? (
            <>
              <p className="msg-text is-hidden">{m.deleted ? 'Message deleted.' : 'Message hidden by a manager.'}</p>
              {m.text && <p className="msg-hidden-why">Only moderators see this: “{m.text}” Reason: {m.hiddenReason}</p>}
            </>
          ) : (
            <>
              {m.title && <p className="msg-ann-title"><span>Announcement</span>{m.title}</p>}
              {m.sticker ? <Sticker id={m.sticker} /> : <div className="msg-text">{formatMessage(m.text ?? '', names)}</div>}
              <DrivePreviews text={m.text ?? ''} />
            </>
          )}
        {m.decision && <p className="msg-decision"><NavIcon name="check" />Decision</p>}
        {!m.removed && (m.images?.length || m.image) ? <Pictures images={m.images?.length ? m.images : [m.image!]} label={m.text && m.text !== 'Photo' ? m.text : `Picture from ${m.author}`} /> : null}
        {m.poll && !m.removed && <PollCard messageId={m.messageId} poll={m.poll} open={open} onAct={onAct} />}
        {m.event && !m.removed && <EventCard messageId={m.messageId} event={m.event} open={open} onAct={onAct} />}
        {!m.removed && !m.hidden && <MeetJoin text={m.text ?? ''} />}
        {!m.removed && !m.hidden && m.preview && <LinkPreview messageId={m.messageId} preview={m.preview} />}
        {m.title && !m.hidden && (
          m.receipts ? <button type="button" className="msg-replies" onClick={onReaders}>{m.receipts.read} of {m.receipts.total} read</button>
            : m.gotIt ? <p className="msg-gotit">You got it.</p>
            : <button type="button" className="btn btn-primary msg-gotit-btn" onClick={onGotIt}>Got it</button>
        )}
        {m.reactions.length > 0 && (
          <div className="msg-reacts">
            {m.reactions.map((r) => (
              <button key={r.emoji} type="button" className={`msg-react${r.mine ? ' is-mine' : ''}`} aria-pressed={r.mine} disabled={!open}
                aria-label={`${EMOJI.find(([e]) => e === r.emoji)?.[1] ?? r.emoji}, ${r.count}${r.mine ? ', including you' : ''}`}
                onClick={() => onReact(r.emoji)}>{r.emoji}<span>{r.count}</span></button>
            ))}
          </div>
        )}
        {onThread && m.replies > 0 && (
          <button type="button" className="msg-replies" onClick={onThread}>
            {m.replies} {m.replies === 1 ? 'reply' : 'replies'}{m.lastReplyAt && <span> · last {when(m.lastReplyAt)}</span>}
          </button>
        )}
      </div>
      {!editing && (
        <div className="msg-tools" role="group" aria-label="Message actions">
          {open && !m.hidden && !m.removed && <button type="button" aria-label="React with thumbs up" title="Thumbs up" onClick={() => onReact('👍')}>👍</button>}
          {onThread && !m.hidden && <button type="button" aria-label="Reply in thread" title="Reply in thread" onClick={onThread}><NavIcon name="reply" /></button>}
          <button type="button" aria-label="More actions" title="More actions" onClick={onMenu}><NavIcon name="dots" /></button>
        </div>
      )}
    </article>
  );
}

function EditBox({ m, people, onDone, onCancel, onError }: { m: Message; people: Person[]; onDone: () => void; onCancel: () => void; onError: (t: string) => void }) {
  const [text, setText] = useState(m.text ?? '');
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const f = field.current; if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }, []);
  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    if (body === m.text) { onCancel(); return; }
    setBusy(true);
    try {
      // Keep the people still named in the text; the picker is for new messages.
      const mentions = people.filter((p) => body.includes(`@${p.name}`)).map((p) => p.memberId);
      if (saysAll(body)) mentions.push('all');
      await rpc('edit_message', { p_message: m.messageId, p_body: body, p_mentions: mentions });
      onDone();
    } catch (err) { onError(messageFor(err)); setBusy(false); }
  };
  return (
    <form className="msg-edit" onSubmit={save}>
      <label className="visually-hidden" htmlFor={`edit-${m.messageId}`}>Edit your message</label>
      <textarea id={`edit-${m.messageId}`} ref={field} rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); }
        }} />
      <div className="msg-edit-actions">
        <button type="button" className="btn btn-text" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={!text.trim() || busy}>Save</button>
      </div>
    </form>
  );
}

/** A small modal menu: a bottom sheet on phones, a centred card on laptops. */
function ActionSheet({ m, onClose, children }: { m: Message; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} className="msg-sheet" aria-label={`Actions for ${m.author}'s message`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="msg-sheet-body">
        <p className="msg-sheet-quote"><b>{m.author}</b> {m.deleted ? 'Message deleted.' : m.hidden ? 'Message hidden by a manager.' : m.text}</p>
        {children}
        <button type="button" className="msg-sheet-cancel" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

function Composer({ channelId, parent, label, people, canShare, onSent, quote, onClearQuote }: {
  channelId: string; parent?: string; label: string; people: Person[]; canShare: boolean; onSent: () => void;
  quote: Message | null; onClearQuote: () => void;
}) {
  const me = useProfile().member.memberId;
  // Unsent text stays on this device, per member and conversation.
  const draftKey = draftKeyFor(me, parent ?? channelId);
  const [text, setText] = useState(() => { try { return localStorage.getItem(draftKey) ?? ''; } catch { return ''; } });
  useEffect(() => {
    try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch { /* storage is off */ }
  }, [text, draftKey]);
  const [picked, setPicked] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (quote) field.current?.focus(); }, [quote]);
  const [images, setImages] = useState<(Prepared & { preview: string })[]>([]);
  const [stickers, setStickers] = useState(false);
  const [more, setMore] = useState<'menu' | 'poll' | 'event' | 'later' | null>(null);
  const groups = useGroups();
  const drop = (gone?: string) => setImages((old) => old.filter((i) => {
    if (gone && i.preview !== gone) return true;
    URL.revokeObjectURL(i.preview); return false;
  }));
  const attach = async (files: File[]) => {
    if (files.length === 0) return;
    setError(images.length + files.length > 5 ? 'Up to five pictures in one message.' : null);
    try {
      for (const file of files.slice(0, 5 - images.length)) {
        const prepared = await shrinkImage(file);
        setImages((old) => (old.length < 5 ? [...old, { ...prepared, preview: URL.createObjectURL(prepared.blob) }] : old));
      }
    } catch (err) { setError(messageFor(err)); }
  };
  const sendSticker = async (id: string) => {
    setError(null);
    try { await rpc('send_sticker', { p_channel: channelId, p_sticker: id, ...(parent ? { p_parent: parent } : {}) }); onSent(); }
    catch (err) { setError(messageFor(err)); }
  };
  const query = /(?:^|\s)@([^\s@]{0,20})$/.exec(text)?.[1];
  const matches = useMemo(() => (query === undefined ? [] : [EVERYONE, HERE, ...people, ...groups].filter((p) => p.name.toLowerCase().startsWith(query.toLowerCase())).slice(0, 6)), [query, people, groups]);
  const fieldId = `compose-${parent ?? channelId}`;
  // "is typing…" for others: at most one beat every 4 seconds while there is text.
  const pinged = useRef(0);
  const typing = () => {
    if (Date.now() - pinged.current < 4000) return;
    pinged.current = Date.now();
    void rpc('presence_ping', { p_typing: channelId }).catch(() => undefined);
  };

  const pick = (p: Person) => {
    setText((t) => t.replace(/@([^\s@]{0,20})$/, `@${p.name} `));
    setPicked((list) => (list.some((x) => x.memberId === p.memberId) ? list : [...list, p]));
    field.current?.focus();
  };
  const send = useCallback(async (e?: FormEvent) => {
    e?.preventDefault();
    const body = text.trim();
    if ((!body && images.length === 0) || busy) return;
    setBusy(true); setError(null);
    try {
      const mentions = picked.filter((p) => p !== EVERYONE && p !== HERE && body.includes(`@${p.name}`)).map((p) => p.memberId);
      if (saysAll(body)) mentions.push('all');
      if (saysHere(body)) mentions.push('here');
      if (images.length > 0) {
        const paths: string[] = [];
        let sent: unknown;
        try {
          for (const image of images) paths.push(await uploadImage(me, image));
          sent = await rpc('send_images', { p_channel: channelId, p_images: images.map((image, i) => ({ path: paths[i], width: image.width, height: image.height })),
            p_caption: body, p_mentions: mentions, p_parent: parent ?? null, p_quote: quote?.messageId ?? null });
        } catch (err) { await removeImages(paths); throw err; }
        drop(); onClearQuote(); askForPreview(sent, body);
      } else if (quote) {
        const sent = await rpc('send_quote', { p_channel: channelId, p_body: body, p_quote: quote.messageId, p_mentions: mentions, p_parent: parent ?? null });
        onClearQuote(); askForPreview(sent, body);
      } else {
        const sent = await rpc('send_message', parent ? { p_channel: channelId, p_body: body, p_mentions: mentions, p_parent: parent }
          : { p_channel: channelId, p_body: body, p_mentions: mentions });
        askForPreview(sent, body);
      }
      setText(''); setPicked([]); onSent();
    } catch (err) {
      setError(messageFor(err));
    } finally { setBusy(false); }
  }, [text, busy, picked, channelId, parent, onSent, images, me, quote, onClearQuote]);
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (matches.length > 0) pick(matches[0]); else void send();
    }
  };

  return (
    <>
    <form className="msg-compose" onSubmit={send}>
      {error && <p className="msg-error" role="alert">{error}</p>}
      {matches.length > 0 && (
        <ul className="msg-mentions" aria-label="People to mention">
          {matches.map((p) => (
            <li key={p.memberId}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}><b>{p.name}</b><span>{p.badge}</span></button></li>
          ))}
        </ul>
      )}
      {quote && (
        <p className="msg-replying">
          <span><b>Replying to {quote.author}</b> {quote.text}</span>
          <button type="button" className="btn btn-text" onClick={onClearQuote}>Cancel</button>
        </p>
      )}
      {images.map((image, i) => (
        <p className="msg-attached" key={image.preview}>
          <img src={image.preview} alt={`Picture ${i + 1} to send`} />
          <span>{Math.ceil(image.blob.size / 1024)} KB</span>
          <button type="button" className="btn btn-text" onClick={() => drop(image.preview)}>Remove</button>
        </p>
      ))}
      <div className="msg-field">
        {canShare ? (
          <label className="msg-attach" title="Add a picture">
            <NavIcon name="plus" /><span className="visually-hidden">Add a picture</span>
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="visually-hidden"
              onChange={(e) => { void attach([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
        ) : (
          <button type="button" className="msg-attach" disabled aria-label="Add a picture (from Tier 2)" title="Pictures: from Tier 2"><NavIcon name="plus" /></button>
        )}
        <label className="visually-hidden" htmlFor={fieldId}>{parent ? 'Reply in the thread' : `Message ${label}`}</label>
        <textarea id={fieldId} ref={field} rows={1} maxLength={4000} value={text} placeholder={parent ? 'Reply…' : `Message ${label}`}
          enterKeyHint="send" onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) typing(); }} onKeyDown={onKey} />
        <button type="button" className="msg-attach" aria-label="Stickers and more" title="Stickers and more" onClick={() => setMore('menu')}><NavIcon name="more" /></button>
        <button type="submit" className="msg-send" disabled={(!text.trim() && images.length === 0) || busy} aria-label={parent ? 'Send reply' : 'Send'}><NavIcon name="send" /></button>
      </div>
    </form>
      {more === 'menu' && (
        <Drawer label="Add to the conversation" onClose={() => setMore(null)}>
          <div className="msg-details">
            <div className="msg-details-head"><h2>Add</h2><button type="button" className="btn btn-text" onClick={() => setMore(null)}>Cancel</button></div>
            <ul className="msg-sheet-list">
              <li><button type="button" onClick={() => { setMore(null); setText((t) => `${t}${t && !t.endsWith(' ') ? ' ' : ''}@`); field.current?.focus(); }}><span aria-hidden="true">@</span>Mention someone</button></li>
              <li><button type="button" onClick={() => { setMore(null); setStickers(true); }}><span aria-hidden="true">😊</span>Stickers</button></li>
              {!parent && (<>
              <li><button type="button" onClick={() => setMore('poll')}><NavIcon name="grid" />Poll</button></li>
              <li><button type="button" onClick={() => setMore('event')}><NavIcon name="drives" />Event</button></li>
              <li><button type="button" onClick={() => setMore('later')}><NavIcon name="send" />Send later</button></li>
              <li><a href="https://meet.google.com/new" target="_blank" rel="noreferrer noopener" onClick={() => setMore(null)}><NavIcon name="next" />Start a Meet call, then paste its link here</a></li>
              </>)}
            </ul>
          </div>
        </Drawer>
      )}
      {more === 'poll' && <PollForm channelId={channelId} onClose={() => setMore(null)} onSent={onSent} />}
      {more === 'event' && <EventForm channelId={channelId} onClose={() => setMore(null)} onSent={onSent} />}
      {more === 'later' && <ScheduleSheet channelId={channelId} text={text.trim()} onClose={() => setMore(null)} onScheduled={() => { setText(''); setPicked([]); }}
        mentions={[...picked.filter((p) => p !== EVERYONE && p !== HERE && text.includes(`@${p.name}`)).map((p) => p.memberId), ...(saysAll(text) ? ['all'] : []), ...(saysHere(text) ? ['here'] : [])]} />}
      {stickers && <StickerPicker onPick={(id) => void sendSticker(id)} onClose={() => setStickers(false)} />}
    </>
  );
}

function Details({ convo, people, meta, onClose, onChanged, onDate, onGallery, onLeft }: {
  onLeft: () => void;
  convo: Conversation; people: Person[]; meta?: ChannelMeta; onClose: () => void; onChanged: () => void; onDate: (date: string) => void; onGallery: () => void;
}) {
  const action = useAction(onChanged);
  const { openCard } = usePresence();
  const myId = useProfile().member.memberId;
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
      {meta?.description && <p className="msg-desc">{meta.icon && <span aria-hidden="true">{meta.icon} </span>}{meta.description}</p>}
      <p className="msg-why">{convo.reason}</p>
      <Notice notice={action.notice} />
      {isPrivate(convo.kind) && <ChatSettings channelId={convo.channelId} withId={convo.withId} label={convo.label} iBlocked={!!convo.iBlocked} onChanged={onChanged} onLeft={onLeft} />}
      <button type="button" className="btn btn-secondary msg-pin-top" aria-pressed={!!meta?.pinned} disabled={action.busy}
        onClick={() => void action.run(() => rpc('set_channel_pinned', { p_channel: convo.channelId, p_pinned: !meta?.pinned }), meta?.pinned ? 'Unpinned.' : 'Pinned to the top.')}>
        <NavIcon name="pin" />{meta?.pinned ? 'Unpin from the top' : 'Pin to the top of your list'}
      </button>
      <button type="button" className="btn btn-secondary msg-pin-top" onClick={onGallery}><NavIcon name="records" />Pictures and links</button>
      <label className="field"><span className="field-label">Go to a date</span>
        <input type="date" onChange={(e) => { if (e.target.value) onDate(e.target.value); }} /></label>
      {convo.canModerate && meta && <RulesForm key={Object.values(meta.rules).join('|')} channelId={convo.channelId} rules={meta.rules} onSaved={onChanged} />}
      {convo.canModerate && meta && (
        <ChannelInfoForm key={`${meta.description}|${meta.icon}`} channelId={convo.channelId} description={meta.description} icon={meta.icon} onSaved={onChanged} />
      )}
      <fieldset className="msg-notify">
        <legend>Notify me about</legend>
        <div className="msg-seg" role="radiogroup">
          {NOTIFY.map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={level === v} className={level === v ? 'is-on' : ''}
              disabled={action.busy} onClick={() => void choose(v)}>{l}</button>
          ))}
        </div>
        {!isPrivate(convo.kind) && <p className="msg-hint">Announcements always reach you.</p>}
      </fieldset>
      <button type="button" className="btn btn-secondary msg-pin-top" onClick={() => openCard(myId)}>Set your status</button>
      {convo.kind !== 'direct' && <><h3>People <span>{people.length}</span></h3>
      <PeopleList people={people} /></>}
    </div>
  );
}
