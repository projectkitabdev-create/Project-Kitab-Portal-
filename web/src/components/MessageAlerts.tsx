import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { rpc } from '../lib/data';
import { useSession } from '../lib/session';
import { messageFeedback } from '../lib/feedback';
import { dockedChat, openChat } from '../lib/chatDock';
import { NavIcon } from './NavIcon';

/** What api.message_alert (migration 6800) says about one new message, or null: no pop-up. */
type Alert = {
  messageId: string; channelId: string; threadId: string | null;
  kind: 'announcement' | 'message' | 'mention' | 'reply';
  title: string; sender: string | null; firstLine: string;
};
type Shown = Alert & { key: number };

const MAX = 3;          // at most three pop-ups on screen
const SHOW_MS = 7000;   // each hides itself after this long, unless pointed at or focused
const CHIME_GAP = 2500; // a burst chimes once

/**
 * New-message pop-ups, bottom right on a laptop, above the tab bar on a phone. Spec: docs/MESSAGING.md,
 * "Message alerts".
 *
 * A message arrives over Realtime (public.messages, under RLS, so only channels the member is in).
 * The server decides whether it should pop up for this member, with the same rules as the push
 * notifications. A pop-up is skipped while the member is looking at that conversation, and while
 * the page is hidden (the push banner covers that; the service worker skips the banner while the
 * page is visible, so the member never gets both).
 */
export function MessageAlerts() {
  const { state } = useSession();
  const memberId = state.status === 'ready' ? state.profile.member.memberId : null;
  const location = useLocation();
  const navigate = useNavigate();
  const [shown, setShown] = useState<Shown[]>([]);
  const where = useRef(location);
  where.current = location;
  const nextKey = useRef(1);
  const lastChime = useRef(0);

  const lookingAt = useCallback((a: Alert) => {
    if (!a.threadId && dockedChat() === a.channelId) return true;
    const { pathname, search } = where.current;
    if (pathname !== '/messages') return false;
    const q = new URLSearchParams(search);
    if (q.get('c') !== a.channelId) return false;
    // A thread reply counts as seen only when that thread is open.
    return a.threadId ? q.get('t') === a.threadId : true;
  }, []);

  useEffect(() => {
    if (!memberId) return;
    let alive = true;
    const onInsert = async (row: { message_id?: string; author_member_id?: string }) => {
      if (!row.message_id || row.author_member_id === memberId || document.visibilityState !== 'visible') return;
      let alert: Alert | null = null;
      try { alert = await rpc<Alert | null>('message_alert', { p_message: row.message_id }); } catch { return; }
      if (!alive || !alert || lookingAt(alert) || document.visibilityState !== 'visible') return;
      const a = alert;
      // One pop-up per conversation: a newer message replaces the older one in place.
      setShown((list) => [...list.filter((s) => s.channelId !== a.channelId), { ...a, key: nextKey.current++ }].slice(-MAX));
      const now = Date.now();
      if (now - lastChime.current > CHIME_GAP) { lastChime.current = now; messageFeedback(); }
    };
    const channel = supabase.channel(`message-alerts:${memberId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => { void onInsert(p.new as { message_id?: string }); })
      .subscribe();
    return () => { alive = false; void supabase.removeChannel(channel); };
  }, [memberId, lookingAt]);

  // Opening the conversation clears its pop-up.
  useEffect(() => {
    setShown((list) => (list.some((s) => lookingAt(s)) ? list.filter((s) => !lookingAt(s)) : list));
  }, [location, lookingAt]);

  const close = useCallback((key: number) => setShown((list) => list.filter((s) => s.key !== key)), []);
  const open = useCallback((a: Shown) => {
    close(a.key);
    // A thread needs the Messages page; anything else opens without leaving this one.
    if (a.threadId) navigate(`/messages?${new URLSearchParams({ c: a.channelId, t: a.threadId }).toString()}`);
    else openChat({ channelId: a.channelId });
  }, [close, navigate]);

  return (
    <div className="msg-alerts" aria-live="polite" aria-relevant="additions">
      {shown.map((a) => <AlertCard key={a.key} alert={a} onOpen={open} onClose={close} />)}
    </div>
  );
}

function AlertCard({ alert, onOpen, onClose }: { alert: Shown; onOpen: (a: Shown) => void; onClose: (key: number) => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const t = setTimeout(() => onClose(alert.key), SHOW_MS);
    return () => clearTimeout(t);
  }, [held, onClose, alert.key]);
  const who = alert.sender ?? 'Someone';
  return (
    <section className={`msg-alert is-${alert.kind}`} aria-label={alert.title}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false); }}>
      <span className="msg-alert-av" aria-hidden="true">{who.trim().charAt(0).toUpperCase() || '?'}</span>
      <div className="msg-alert-text">
        <p className="msg-alert-title">{alert.title}</p>
        <p className="msg-alert-line"><b>{who}:</b> {alert.firstLine}</p>
      </div>
      <div className="msg-alert-actions">
        <button type="button" className="btn btn-secondary msg-alert-open" onClick={() => onOpen(alert)}>
          Open<span className="visually-hidden">: {alert.title}</span>
        </button>
        <button type="button" className="msg-alert-close" onClick={() => onClose(alert.key)} aria-label={`Dismiss: ${alert.title}`}><NavIcon name="close" /></button>
      </div>
    </section>
  );
}
