import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { seenText } from '../lib/presence';
import { useMemberPhotos } from '../lib/memberPhotos';
import { Drawer } from './Drawer';
import { NavIcon } from './NavIcon';
import { ChatCard, type CardFaceData } from './MemberCard';
import { departmentColour } from '../lib/departmentColours';
import { useDepartments } from '../lib/useDepartments';
import { loadTitles, titlesOf } from '../lib/titles';
import { useProfile } from '../lib/session';
import type { CardStyle } from '../lib/card';
import { Notice } from './Ui';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';

export type Here = { memberId: string; name: string; online: boolean; lastSeen: string | null; status: string | null; typing: boolean };
type Card = {
  memberId: string; name: string; mine: boolean; badge: string; departments: { id: string; name: string; role: string | null }[];
  cardStyle: CardStyle; memberSince: string | null;
  status: string | null; online: boolean; lastSeen: string | null;
};

const Ctx = createContext<{ here: Map<string, Here>; readTo: string | null; openCard: (memberId: string) => void }>(
  { here: new Map(), readTo: null, openCard: () => undefined });
export const usePresence = () => useContext(Ctx);

/** Who is here in one conversation, read every 5 seconds while the page is on screen, plus the profile card. */
export function Presence({ channelId, children }: { channelId: string; children: ReactNode }) {
  const [state, setState] = useState<{ here: Map<string, Here>; readTo: string | null }>({ here: new Map(), readTo: null });
  const [card, setCard] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!channelId || document.visibilityState !== 'visible') return;
    try {
      const data = await rpc<{ people?: Here[]; readTo: string | null }>('channel_presence', { p_channel: channelId });
      if (Array.isArray(data?.people)) setState({ here: new Map(data.people.map((p) => [p.memberId, p])), readTo: data.readTo });
    } catch { /* presence is a nicety: the conversation works without it */ }
  }, [channelId]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);
  return (
    <Ctx.Provider value={{ ...state, openCard: setCard }}>
      {children}
      {card && <ProfileCard memberId={card} onClose={() => setCard(null)} onChanged={() => void load()} />}
    </Ctx.Provider>
  );
}

/** The keyboard way to a member's card, in the message menu. */
export function CardItem({ memberId, onPick }: { memberId: string; onPick: () => void }) {
  const { openCard } = usePresence();
  return <li><button type="button" onClick={() => { onPick(); openCard(memberId); }}><NavIcon name="profile" />Profile card</button></li>;
}

export function OnlineCount() {
  const { here } = usePresence();
  const n = [...here.values()].filter((p) => p.online).length;
  return n ? <> · {n} online</> : null;
}

export function TypingLine() {
  const names = [...usePresence().here.values()].filter((p) => p.typing).map((p) => p.name);
  const text = names.length === 0 ? '' : names.length === 1 ? `${names[0]} is typing…`
    : names.length === 2 ? `${names[0]} and ${names[1]} are typing…` : 'Several people are typing…';
  return <p className="msg-typing" role="status">{text}</p>;
}

/** One tick: sent. Two ticks: everyone here has read it. */
export function Ticks({ at }: { at: string }) {
  const { readTo } = usePresence();
  const read = !!readTo && new Date(readTo) >= new Date(at);
  return <span className={`msg-ticks${read ? ' is-read' : ''}`} title={read ? 'Read by everyone' : 'Sent'}>
    <span aria-hidden="true">{read ? '✓✓' : '✓'}</span><span className="visually-hidden">{read ? 'Read by everyone' : 'Sent'}</span>
  </span>;
}

export function OnlineDot({ memberId }: { memberId: string }) {
  const p = usePresence().here.get(memberId);
  return p?.online ? <span className="msg-dot" title="Online"><span className="visually-hidden">Online</span></span> : null;
}

const STATUS_FOR: [string, number | null][] = [['Until I change it', null], ['For 1 hour', 60], ['For 4 hours', 240], ['For a day', 1440], ['For a week', 10080]];
const ROLE_WORD: Record<string, string> = { lead: 'Lead', co_lead: 'Co-lead', volunteer: 'Volunteer', intern: 'Intern' };

function ProfileCard({ memberId, onClose, onChanged }: { memberId: string; onClose: () => void; onChanged: () => void }) {
  const card = useLoad(() => rpc<Card>('member_profile_card', { p_member: memberId }), [memberId], { cacheKey: false });
  const photos = useMemberPhotos([memberId]);
  const titles = useLoad(loadTitles, []);
  const { byId } = useDepartments();
  const c = card.data;
  const faces: CardFaceData | null = c ? {
    style: c.cardStyle, name: c.name, memberId: c.memberId, roleLine: titlesOf(c.memberId, titles.data)[0] ?? c.badge, membershipLine: '',
    departments: c.departments.map((d) => ({ id: d.id, colour: departmentColour(byId, d.id), name: d.role && ROLE_WORD[d.role] && d.role !== 'volunteer' ? `${d.name} · ${ROLE_WORD[d.role]}` : d.name })),
    memberSince: c.memberSince, photoUrl: photos[c.memberId] ?? null, credit: null, verifyUrl: ''
  } : null;
  return (
    <Drawer beside label="Profile card" onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>{c?.name ?? 'Profile'}</h2><button type="button" className="btn btn-text" onClick={onClose}>Done</button></div>
        {card.error && !c ? <ErrorState message={card.error} onRetry={() => void card.reload()} />
          : !c || !faces ? <SkeletonList label="Loading the card" />
          : (
            <>
              <div className="msg-card">
                <ChatCard data={faces} />
                {c.status && <p className="msg-card-status">“{c.status}”</p>}
                <p className="msg-hint">{seenText(c.online, c.lastSeen)}</p>
              </div>
              {c.mine && <StatusForm current={c.status} onSaved={() => { void card.reload(); onChanged(); }} />}
            </>
          )}
      </div>
    </Drawer>
  );
}

/** Your status, from the account menu or the Profile page. */
export function StatusSetting({ onSaved }: { onSaved?: () => void }) {
  const me = useProfile().member.memberId;
  const card = useLoad(() => rpc<Card>('member_profile_card', { p_member: me }), [me], { cacheKey: false });
  if (card.error && !card.data) return <ErrorState message={card.error} onRetry={() => void card.reload()} />;
  if (!card.data) return <SkeletonList label="Loading your status" />;
  return <StatusForm current={card.data.status} onSaved={() => { void card.reload(); onSaved?.(); }} />;
}

export function StatusDrawer({ onClose }: { onClose: () => void }) {
  return (
    <Drawer label="Your status" onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>Your status</h2><button type="button" className="btn btn-text" onClick={onClose}>Done</button></div>
        <StatusSetting />
      </div>
    </Drawer>
  );
}

function StatusForm({ current, onSaved }: { current: string | null; onSaved: () => void }) {
  const action = useAction(onSaved);
  const [text, setText] = useState(current ?? '');
  const [minutes, setMinutes] = useState<number | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    void action.run(() => rpc('set_status', { p_text: text, p_minutes: minutes }), text.trim() ? 'Status set.' : 'Status cleared.');
  };
  return (
    <form className="msg-status-form" onSubmit={save}>
      <Notice notice={action.notice} />
      <label className="field"><span className="field-label">Your status</span>
        <input type="text" value={text} maxLength={60} placeholder="At the library till 5" onChange={(e) => setText(e.target.value)} /></label>
      <label className="field"><span className="field-label">Keep it</span>
        <select value={minutes ?? ''} onChange={(e) => setMinutes(e.target.value ? Number(e.target.value) : null)}>
          {STATUS_FOR.map(([label, v]) => <option key={label} value={v ?? ''}>{label}</option>)}
        </select></label>
      <button type="submit" className="btn btn-primary" disabled={action.busy}>Save status</button>
    </form>
  );
}

/** Who has read one of your own messages. */
export function MessageInfo({ messageId, onClose }: { messageId: string; onClose: () => void }) {
  const info = useLoad(() => rpc<{ read: string[]; notYet: string[] }>('message_reads', { p_message: messageId }), [messageId], { cacheKey: false });
  const d = info.data;
  return (
    <Drawer beside label="Message info" onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>Message info</h2><button type="button" className="btn btn-text" onClick={onClose}>Done</button></div>
        {info.error && !d ? <ErrorState message={info.error} onRetry={() => void info.reload()} />
          : !d ? <SkeletonList label="Loading" />
          : (
            <>
              <h3>Read by <span>{d.read.length}</span></h3>
              <ul className="msg-info-list">{d.read.map((n, i) => <li key={i}>{n}</li>)}</ul>
              <h3>Not yet <span>{d.notYet.length}</span></h3>
              <ul className="msg-info-list">{d.notYet.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </>
          )}
      </div>
    </Drawer>
  );
}
