import { useState } from 'react';
import { rpc, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { openChat } from '../lib/chatDock';
import { NavIcon } from './NavIcon';

/** "Ask Priya": opens a private chat with the other person on a task, with the task already named in it. */
export function AskAbout({ assignmentId, title }: { assignmentId: string; title: string }) {
  const who = useLoad(() => rpc<{ memberId: string; name: string } | null>('task_contact', { p_assignment_id: assignmentId }), [assignmentId], { cacheKey: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!who.data?.memberId) return null;
  const { memberId, name } = who.data;
  const ask = async () => {
    setBusy(true); setError(null);
    try {
      const { channelId } = await rpc<{ channelId: string }>('start_direct_chat', { p_member: memberId });
      openChat({ channelId, draft: `About “${title}”: ` });
    } catch (err) { setError(messageFor(err)); }
    setBusy(false);
  };
  return (
    <>
      <button type="button" className="btn btn-secondary focus-link" disabled={busy} onClick={() => void ask()}><NavIcon name="messages" />Ask {name.split(' ')[0]}</button>
      {error && <p className="msg-error" role="alert">{error}</p>}
    </>
  );
}
