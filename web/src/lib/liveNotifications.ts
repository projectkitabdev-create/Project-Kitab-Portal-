import { useEffect } from 'react';
import { supabase } from './supabase';
import { useSession } from './session';

/** Fired on window when the member's notifications change; the Inbox reloads on it. */
export const NOTIFICATIONS_CHANGED = 'pk-notifications-changed';

/**
 * Keeps the unread badge and the Inbox live through Supabase Realtime on
 * public.notifications (migration 4001 adds it to the publication). Realtime applies the
 * table's RLS, so a member only ever hears about their own inbox.
 */
export function useLiveNotifications(): void {
  const { state, setUnread } = useSession();
  const memberId = state.status === 'ready' ? state.profile.member.memberId : null;
  useEffect(() => {
    if (!memberId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      // Several events in one action (mark all read) become one count query.
      timer = setTimeout(async () => {
        const { count } = await supabase.from('notifications').select('notification_id', { count: 'exact', head: true }).eq('is_read', false);
        if (typeof count === 'number') setUnread(count);
        window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
      }, 300);
    };
    const channel = supabase.channel(`inbox:${memberId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_member_id=eq.${memberId}` }, refresh)
      .subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [memberId, setUnread]);
}

/** Renders nothing; mounts the live subscription inside the signed-in portal. */
export function LiveNotifications(): null {
  useLiveNotifications();
  return null;
}
