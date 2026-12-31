import { useState, type FormEvent } from 'react';
import { rpc, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { formatDateTime } from '../lib/labels';
import { NavIcon } from '../components/NavIcon';
import { EmptyState, ErrorState } from '../components/States';
import { SkeletonList } from '../components/Skeleton';
import { HideForm, Picture, type MessagePicture } from '../components/MessageExtras';

/**
 * HR's audit of a conversation and the board's audit reports (migration 8620). HR reads an
 * audited conversation only here, never in its own list, and only after giving a reason.
 */
type AuditChannel = { channelId: string; label: string; messages: number; lastAt: string };
type Audit = { auditId: string; label: string; reason: string; openedAt: string; open: boolean; reported: boolean };
type AuditMessage = {
  messageId: string; parentId: string | null; author: string; at: string; title: string | null; text: string; hidden: boolean;
  hiddenReason: string | null; image: MessagePicture | null; images?: MessagePicture[]; edits: { text: string; replacedAt: string }[];
};
type Report = { reportId: string; summary: string; filedAt: string; channel: string; reason: string; openedAt: string; closedAt: string | null; hr: string };

function Head({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="msg-head">
      <button type="button" className="msg-back" onClick={onBack} aria-label="Back"><NavIcon name="back" /></button>
      <div className="msg-title is-static"><b>{title}</b></div>
    </header>
  );
}

export function AuditView({ onBack }: { onBack: () => void }) {
  const data = useLoad(() => rpc<{ channels: AuditChannel[]; mine: Audit[] }>('audit_channels'), [], { cacheKey: false });
  const [audit, setAudit] = useState<string | null>(null);
  const [channel, setChannel] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (audit) return <Transcript auditId={audit} onBack={() => { setAudit(null); void data.reload(); }} />;

  const open = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const r = await rpc<{ auditId: string }>('open_audit', { p_channel: channel, p_reason: reason.trim() });
      setReason(''); setAudit(r.auditId);
    } catch (err) { setError(messageFor(err)); }
    setBusy(false);
  };

  return (
    <div className="msg-convo msg-oversight">
      <Head title="Audit a conversation" onBack={onBack} />
      <div className="msg-scroll">
        {data.error && !data.data ? <ErrorState message={data.error} onRetry={() => void data.reload()} />
          : !data.data ? <SkeletonList label="Loading conversations" />
          : (
            <>
              <p className="msg-why">Open a conversation only for a real concern. Your reason is recorded, and the Executive Council reads your report.</p>
              <form className="msg-form" onSubmit={open}>
                {error && <p className="msg-error" role="alert">{error}</p>}
                <label className="field"><span className="field-label">Conversation</span>
                  <select value={channel} onChange={(e) => setChannel(e.target.value)} required>
                    <option value="">Choose one</option>
                    {data.data.channels.map((c) => <option key={c.channelId} value={c.channelId}>{c.label} ({c.messages})</option>)}
                  </select></label>
                <label className="field"><span className="field-label">Why you are opening it</span>
                  <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required /></label>
                <button type="submit" className="btn btn-primary" disabled={busy || !channel || reason.trim().length < 10}>Open and record</button>
              </form>
              <PrivateLookup onOpened={(id) => setAudit(id)} />
              <h3>Your audits</h3>
              {data.data.mine.length === 0 ? <p className="msg-hint">None yet.</p> : (
                <ul className="msg-records">
                  {data.data.mine.map((a) => (
                    <li key={a.auditId}>
                      <b>{a.label}</b><span>{formatDateTime(a.openedAt)} · {a.reported ? 'Report filed' : a.open ? 'Open' : 'Closed, no report'}</span>
                      <p>{a.reason}</p>
                      {a.open && <button type="button" className="btn btn-secondary" onClick={() => setAudit(a.auditId)}>Continue</button>}
                      {!a.open && !a.reported && <ReportForm auditId={a.auditId} onFiled={() => void data.reload()} />}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
      </div>
    </div>
  );
}

/** Private chats are not in the list above: HR names a member and gives the reason first (migration 20270128000100). */
function PrivateLookup({ onOpened }: { onOpened: (auditId: string) => void }) {
  const people = useLoad(() => rpc<{ people: { memberId: string; name: string }[] }>('chat_directory'), [], { cacheKey: false });
  const [member, setMember] = useState('');
  const [reason, setReason] = useState('');
  const [found, setFound] = useState<AuditChannel[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await work(); } catch (err) { setError(messageFor(err)); }
    setBusy(false);
  };
  return (
    <details className="chat-lookup">
      <summary>A member’s private chats</summary>
      <form className="msg-form" onSubmit={(e) => {
        e.preventDefault();
        void run(async () => setFound(await rpc<AuditChannel[]>('audit_private_chats', { p_member: member, p_reason: reason.trim() })));
      }}>
        <p className="msg-why">Looking a member up is recorded with your reason. Opening a chat is recorded again.</p>
        {error && <p className="msg-error" role="alert">{error}</p>}
        <label className="field"><span className="field-label">Member</span>
          <select value={member} onChange={(e) => { setMember(e.target.value); setFound(null); }} required>
            <option value="">Choose one</option>
            {(people.data?.people ?? []).map((p) => <option key={p.memberId} value={p.memberId}>{p.name}</option>)}
          </select></label>
        <label className="field"><span className="field-label">Why you are looking</span>
          <textarea rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setFound(null); }} maxLength={500} required /></label>
        {!found && <button type="submit" className="btn btn-secondary" disabled={busy || !member || reason.trim().length < 10}>Look up and record</button>}
      </form>
      {found && (found.length === 0 ? <p className="msg-hint">No private chats with messages in them.</p> : (
        <ul className="msg-records">
          {found.map((c) => (
            <li key={c.channelId}><b>{c.label}</b><span>{c.messages} {c.messages === 1 ? 'message' : 'messages'} · last {formatDateTime(c.lastAt)}</span>
              <button type="button" className="btn btn-secondary" disabled={busy}
                onClick={() => void run(async () => onOpened((await rpc<{ auditId: string }>('open_audit', { p_channel: c.channelId, p_reason: reason.trim() })).auditId))}>Open and record</button></li>
          ))}
        </ul>
      ))}
    </details>
  );
}

function Transcript({ auditId, onBack }: { auditId: string; onBack: () => void }) {
  const [before, setBefore] = useState<string | null>(null);
  const data = useLoad(() => rpc<{ label: string; reason: string; messages: AuditMessage[] }>('audit_messages', { p_audit: auditId, p_before: before }),
    [auditId, before], { cacheKey: false });
  const [error, setError] = useState<string | null>(null);
  const [hiding, setHiding] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const run = async (fn: string, args: Record<string, unknown>) => {
    setError(null);
    try { await rpc(fn, args); return true; } catch (err) { setError(messageFor(err)); return false; }
  };
  const d = data.data;
  return (
    <div className="msg-convo msg-oversight">
      <Head title={d ? `Audit: ${d.label}` : 'Audit'} onBack={onBack} />
      <div className="msg-scroll">
        {data.error && !d ? <ErrorState message={data.error} onRetry={() => void data.reload()} />
          : !d ? <SkeletonList label="Loading the conversation" />
          : (
            <>
              <p className="msg-why">Reason on record: {d.reason}</p>
              {error && <p className="msg-error" role="alert">{error}</p>}
              <div className="msg-oversight-pager">
                {d.messages.length === 100 && <button type="button" className="btn btn-text" onClick={() => setBefore(d.messages[0].at)}>Older messages</button>}
                {before && <button type="button" className="btn btn-text" onClick={() => setBefore(null)}>Newest messages</button>}
              </div>
              <ul className="msg-records">
                {d.messages.map((m) => (
                  <li key={m.messageId}>
                    <b>{m.author}</b><span>{formatDateTime(m.at)}{m.parentId ? ' · reply' : ''}</span>
                    {m.title && <p><strong>Announcement: {m.title}</strong></p>}
                    <p className="msg-text">{m.text}</p>
                    {(m.images ?? (m.image ? [m.image] : [])).map((image) => <Picture key={image.path} image={image} label={`Picture from ${m.author}`} />)}
                    {m.edits.map((e) => <p key={e.replacedAt} className="msg-hint">Before the edit of {formatDateTime(e.replacedAt)}: {e.text}</p>)}
                    {m.hidden ? <p className="msg-hidden-why">Hidden: {m.hiddenReason}</p>
                      : hiding === m.messageId ? (
                        <form className="msg-form" onSubmit={(e) => {
                          e.preventDefault();
                          void run('hide_message', { p_message: m.messageId, p_reason: why.trim() })
                            .then((ok) => { if (ok) { setHiding(null); setWhy(''); void data.reload(); } });
                        }}>
                          <label className="field"><span className="field-label">Reason for hiding</span>
                            <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} required /></label>
                          <button type="submit" className="btn btn-primary" disabled={why.trim().length < 5}>Hide message</button>
                        </form>
                      ) : <button type="button" className="btn btn-text" onClick={() => { setHiding(m.messageId); setWhy(''); }}>Hide</button>}
                  </li>
                ))}
              </ul>
              <h3>Finish</h3>
              <ReportForm auditId={auditId} onFiled={onBack} />
              <button type="button" className="btn btn-text" onClick={() => void run('close_audit', { p_audit: auditId }).then((ok) => { if (ok) onBack(); })}>
                Close without a report yet
              </button>
            </>
          )}
      </div>
    </div>
  );
}

function ReportForm({ auditId, onFiled }: { auditId: string; onFiled: () => void }) {
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try { await rpc('file_audit_report', { p_audit: auditId, p_summary: summary.trim() }); onFiled(); }
    catch (err) { setError(messageFor(err)); setBusy(false); }
  };
  return (
    <form className="msg-form" onSubmit={file}>
      {error && <p className="msg-error" role="alert">{error}</p>}
      <label className="field"><span className="field-label">Report for the Executive Council</span>
        <textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={4000} required /></label>
      <button type="submit" className="btn btn-primary" disabled={busy || summary.trim().length < 20}>File report and close</button>
    </form>
  );
}

export function ReportsView({ onBack }: { onBack: () => void }) {
  const data = useLoad(() => rpc<Report[]>('audit_reports'), [], { cacheKey: false });
  return (
    <div className="msg-convo msg-oversight">
      <Head title="Audit reports" onBack={onBack} />
      <div className="msg-scroll">
        {data.error && !data.data ? <ErrorState message={data.error} onRetry={() => void data.reload()} />
          : !data.data ? <SkeletonList label="Loading reports" />
          : data.data.length === 0 ? <EmptyState title="No reports">HR files one after auditing a conversation.</EmptyState>
          : (
            <ul className="msg-records">
              {data.data.map((r) => (
                <li key={r.reportId}>
                  <b>{r.channel}</b><span>Filed by {r.hr} · {formatDateTime(r.filedAt)}</span>
                  <p><strong>Why it was opened:</strong> {r.reason}</p>
                  <p className="msg-text">{r.summary}</p>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
}

/** Flags sent to a conversation's managers and HR (migration 9400), one entry per message. */
export type FlagQueue = {
  canReview: boolean;
  messages: { messageId: string; channelId: string; private?: boolean; channel: string; author: string; sentAt: string; title: string | null; text: string; hidden: boolean;
              flags: { flagId: string; by: string; reason: string; at: string }[] }[];
};

export function FlagsView({ queue, onChanged, onOpen, onBack }: {
  queue: FlagQueue | null; onChanged: () => void; onOpen: (channelId: string) => void; onBack: () => void;
}) {
  const [hiding, setHiding] = useState<{ messageId: string; author: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const close = async (messageId: string, outcome: 'kept' | 'hidden') => {
    setBusy(true); setNote(null);
    try {
      await rpc('resolve_message_flags', { p_message: messageId, p_outcome: outcome });
      setNote(outcome === 'kept' ? 'Kept. The flag is closed.' : 'Hidden. The flag is closed.');
      onChanged();
    } catch (err) { setNote(messageFor(err)); }
    setBusy(false);
  };
  const items = queue?.messages ?? [];
  return (
    <div className="msg-convo msg-oversight">
      <Head title="Flagged messages" onBack={onBack} />
      <div className="msg-scroll">
        <p className="msg-why">Members sent these to you. Hide a message if it breaks the rules, or keep it. Either way the people who flagged it are not told the outcome.</p>
        {note && <p className="msg-why" role="status">{note}</p>}
        {!queue ? <SkeletonList label="Loading flags" /> : items.length === 0 ? (
          <EmptyState title="Nothing flagged">When a member flags a message in a conversation you look after, it appears here and in your Inbox.</EmptyState>
        ) : (
          <ul className="msg-flags" aria-label="Flagged messages">
            {items.map((m) => (
              <li key={m.messageId} className="msg-flag">
                <p className="msg-pending-meta">{m.channel} · {m.author} · {formatDateTime(m.sentAt)}</p>
                <blockquote className="msg-flag-text">{m.title && <b>{m.title}</b>}{m.hidden ? 'Message hidden' : m.text}</blockquote>
                <ul className="msg-flag-reasons" aria-label="Why it was flagged">
                  {m.flags.map((f) => <li key={f.flagId}><b>{f.by}</b>: {f.reason} <span className="subtle">{formatDateTime(f.at)}</span></li>)}
                </ul>
                <div className="msg-flag-actions">
                  {!m.private && <button type="button" className="btn btn-text" onClick={() => onOpen(m.channelId)}>Open the conversation</button>}
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void close(m.messageId, 'kept')}>Keep it</button>
                  {m.hidden
                    ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void close(m.messageId, 'hidden')}>Close flag</button>
                    : <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setHiding({ messageId: m.messageId, author: m.author })}>Hide message</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {hiding && <HideForm messageId={hiding.messageId} author={hiding.author} onClose={() => setHiding(null)}
        onHidden={() => void close(hiding.messageId, 'hidden')} />}
    </div>
  );
}
