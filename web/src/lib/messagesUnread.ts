import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { rpc } from './data';
import { useSession } from './session';

/** Fired on window when the member has read a conversation, so the Messages count refreshes. */
const MESSAGES_READ = 'pk-messages-read';
export function announceMessagesRead(): void {
  window.dispatchEvent(new Event(MESSAGES_READ));
}

export type MessagesUnread = { unread: number; mentions: number };

/**
 * The unread count on the Messages links (migration 6100, api.messages_unread). It refreshes when
 * a message arrives or changes (Realtime on public.messages, under RLS) and when the member reads
 * a conversation. Channels set to Nothing count only mentions.
 */
export function useMessagesUnread(): MessagesUnread {
  const { state } = useSession();
  const memberId = state.status === 'ready' ? state.profile.member.memberId : null;
  const [counts, setCounts] = useState<MessagesUnread>({ unread: 0, mentions: 0 });
  useEffect(() => {
    if (!memberId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const refresh = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        rpc<MessagesUnread>('messages_unread').then((c) => { if (alive && c) setCounts(c); }, () => undefined);
      }, delay);
    };
    refresh(0);
    const onRead = () => refresh(200);
    window.addEventListener(MESSAGES_READ, onRead);
    const channel = supabase.channel(`messages:unread:${memberId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => refresh(1000))
      .subscribe();
    return () => { alive = false; clearTimeout(timer); window.removeEventListener(MESSAGES_READ, onRead); void supabase.removeChannel(channel); };
  }, [memberId]);
  return counts;
}
