import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rpc, useLoad } from '../lib/data';
import { setDockedChat } from '../lib/chatDock';
import { announceMessagesRead } from '../lib/messagesUnread';
import { supabase } from '../lib/supabase';
import { ChannelList, ConversationView, useChannelMeta, type Channel } from '../pages/Messages';
import { NewChat, NotifyPrompt } from './Chats';
import { Drawer } from './Drawer';
import { NavIcon } from './NavIcon';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';

/** The member's chats beside whatever page they are on (laptops). Loaded only when first opened. */
export default function ChatDock({ start, onClose }: { start: string | null; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(start);
  const [starting, setStarting] = useState(false);
  const [tick, setTick] = useState(0);
  const [version, setVersion] = useState(0);
  const navigate = useNavigate();
  const list = useLoad(() => rpc<Channel[]>('my_channels'), [], { cacheKey: 'messages:list' });
  const meta = useChannelMeta(version);
  const reload = list.reload;
  useEffect(() => { setDockedChat(open); return () => setDockedChat(null); }, [open]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase.channel('messages:dock')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => { setTick((t) => t + 1); void reload(); }, 250);
      })
      .subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [reload]);
  const onRead = useCallback(() => { void reload(); announceMessagesRead(); }, [reload]);
  const goto = (params: Record<string, string>) => { onClose(); navigate(`/messages?${new URLSearchParams(params).toString()}`); };
  return (
    <Drawer beside label="Chat" className="chat-dock" onClose={onClose}>
      <div className="msg-page is-dock">
        <button type="button" className="chat-dock-close" aria-label="Close chat" onClick={onClose}><NavIcon name="close" /></button>
        {open ? (
          <ConversationView key={open} docked channelId={open} tick={tick} threadId={null} onBack={() => setOpen(null)} onRead={onRead}
            onThread={(id) => goto({ c: open, ...(id ? { t: id } : {}) })} meta={meta[open]} onMeta={() => setVersion((v) => v + 1)}
            jumpTo={null} onJumped={() => undefined} onOpenHit={(h) => goto({ c: h.channelId, ...(h.parentId ? { t: h.parentId } : {}), m: h.messageId })} />
        ) : (
          <div className="msg-list">
            <div className="msg-list-head">
              <h2>Messages</h2>
              <button type="button" className="btn btn-secondary msg-new" onClick={() => setStarting(true)}><NavIcon name="plus" />New chat</button>
            </div>
            <NotifyPrompt />
            {list.error && !list.data ? <ErrorState message={list.error} onRetry={() => void reload()} />
              : !list.data ? <SkeletonList label="Loading chats" />
              : <ChannelList channels={list.data} open={null} onOpen={setOpen} meta={meta} />}
          </div>
        )}
      </div>
      {starting && <NewChat onClose={() => setStarting(false)} onOpen={(id) => { setStarting(false); void reload(); setOpen(id); }} />}
    </Drawer>
  );
}
