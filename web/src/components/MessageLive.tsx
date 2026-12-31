import { useState, type FormEvent } from 'react';
import { rpc, useLoad } from '../lib/data';
import { messageFor } from '../lib/errors';
import { formatDateTime } from '../lib/labels';
import { supabase } from '../lib/supabase';
import { Drawer } from './Drawer';
import { NavIcon } from './NavIcon';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';

/** Polls, events, Meet links, scheduled send and conversation rules (migration 20261217000400). */

export type Poll = { multiple: boolean; closesAt: string | null; closed: boolean; options: { choice: number; label: string; mine: boolean; voters: string[] }[] };
export type ChatEvent = { title: string; startsAt: string; endsAt: string; place: string; mine: 'going' | 'maybe' | 'cant' | null; going: string[]; maybe: number; cant: number };
export type Rules = { post: string; pin: string; share: string; slow: number };

type Act = (fn: string, args: Record<string, unknown>) => void;

export function PollCard({ messageId, poll, open, onAct }: { messageId: string; poll: Poll; open: boolean; onAct: Act }) {
  const total = poll.options.reduce((n, o) => n + o.voters.length, 0);
  const canVote = open && !poll.closed;
  const vote = (choice: number, mine: boolean) => {
    const chosen = poll.options.filter((o) => o.mine).map((o) => o.choice);
    const next = mine ? chosen.filter((c) => c !== choice) : poll.multiple ? [...chosen, choice] : [choice];
    onAct('vote_poll', { p_message: messageId, p_choices: next });
  };
  return (
    <div className="msg-poll">
      <ul aria-label="Poll choices">
        {poll.options.map((o) => (
          <li key={o.choice}>
            <button type="button" aria-pressed={o.mine} disabled={!canVote} onClick={() => vote(o.choice, o.mine)}>
              <span className="msg-poll-bar" style={{ width: total ? `${(o.voters.length / total) * 100}%` : 0 }} aria-hidden="true" />
              <span>{o.label}</span><b>{o.voters.length}</b>
            </button>
            {o.voters.length > 0 && <small>{o.voters.join(', ')}</small>}
          </li>
        ))}
      </ul>
      <small>{poll.closed ? 'Poll closed.' : poll.multiple ? 'Pick any number.' : 'Pick one.'}{poll.closesAt && !poll.closed && ` Closes ${formatDateTime(poll.closesAt)}.`}</small>
    </div>
  );
}

const ANSWERS = [['going', 'Going'], ['maybe', 'Maybe'], ['cant', 'Can’t']] as const;

export function EventCard({ messageId, event, open, onAct }: { messageId: string; event: ChatEvent; open: boolean; onAct: Act }) {
  return (
    <div className="msg-event">
      <p><NavIcon name="drives" /><span><b>{formatDateTime(event.startsAt)}</b>{event.place && <span>{event.place}</span>}</span></p>
      <div role="group" aria-label={`Your answer for ${event.title}`}>
        {ANSWERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={event.mine === id} disabled={!open} onClick={() => onAct('rsvp_chat_event', { p_message: messageId, p_status: id })}>{label}</button>
        ))}
      </div>
      <small>{event.going.length} going{event.going.length > 0 && `: ${event.going.join(', ')}`}. {event.maybe} maybe, {event.cant} can’t.</small>
    </div>
  );
}

const MEET = /https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/;

export function MeetJoin({ text }: { text: string }) {
  const url = MEET.exec(text)?.[0];
  return url ? <a className="btn btn-primary msg-meet" href={url} target="_blank" rel="noreferrer noopener">Join the Meet call</a> : null;
}

/** A datetime-local value in this device's time, rounded to the minute. */
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
const iso = (value: string) => (value ? new Date(value).toISOString() : null);
const inHours = (h: number) => local(new Date(Date.now() + h * 3600e3));

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Drawer label={title} onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>{title}</h2><button type="button" className="btn btn-text" onClick={onClose}>Cancel</button></div>
        {children}
      </div>
    </Drawer>
  );
}

function useSubmit(done: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (e: FormEvent, fn: () => Promise<unknown>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); done(); } catch (err) { setError(messageFor(err)); setBusy(false); }
  };
  return { busy, run, error: error && <p className="msg-error" role="alert">{error}</p> };
}

export function PollForm({ channelId, onClose, onSent }: { channelId: string; onClose: () => void; onSent: () => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const [closes, setCloses] = useState('');
  const form = useSubmit(() => { onSent(); onClose(); });
  return (
    <Sheet title="New poll" onClose={onClose}>
      <form className="msg-form" onSubmit={(e) => void form.run(e, () => rpc('create_poll', {
        p_channel: channelId, p_question: question, p_options: options.filter((o) => o.trim()), p_multiple: multiple, p_closes_at: iso(closes)
      }))}>
        {form.error}
        <label className="field"><span className="field-label">Question</span><input required maxLength={300} value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
        {options.map((o, i) => (
          <label className="field" key={i}><span className="field-label">Choice {i + 1}</span>
            <input required={i < 2} maxLength={100} value={o} onChange={(e) => setOptions(options.map((x, n) => (n === i ? e.target.value : x)))} /></label>
        ))}
        {options.length < 10 && <button type="button" className="btn btn-text" onClick={() => setOptions([...options, ''])}>Add a choice</button>}
        <label className="msg-check"><input type="checkbox" checked={multiple} onChange={(e) => setMultiple(e.target.checked)} />People can pick more than one</label>
        <label className="field"><span className="field-label">Closes (optional)</span><input type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} /></label>
        <button type="submit" className="btn btn-primary" disabled={form.busy}>Post the poll</button>
      </form>
    </Sheet>
  );
}

export function EventForm({ channelId, onClose, onSent }: { channelId: string; onClose: () => void; onSent: () => void }) {
  const [title, setTitle] = useState('');
  const [starts, setStarts] = useState(() => inHours(24));
  const [ends, setEnds] = useState('');
  const [place, setPlace] = useState('');
  const form = useSubmit(() => { onSent(); onClose(); });
  return (
    <Sheet title="New event" onClose={onClose}>
      <form className="msg-form" onSubmit={(e) => void form.run(e, () => rpc('create_chat_event', {
        p_channel: channelId, p_title: title, p_starts_at: iso(starts), p_ends_at: iso(ends), p_place: place
      }))}>
        {form.error}
        <label className="field"><span className="field-label">Title</span><input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field"><span className="field-label">Starts</span><input type="datetime-local" required value={starts} onChange={(e) => setStarts(e.target.value)} /></label>
        <label className="field"><span className="field-label">Ends (optional)</span><input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} /></label>
        <label className="field"><span className="field-label">Place (optional)</span><input maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} /></label>
        <button type="submit" className="btn btn-primary" disabled={form.busy}>Post the event</button>
      </form>
    </Sheet>
  );
}

type Scheduled = { scheduled_id: string; body: string; send_at: string; failed_reason: string | null };

/** Schedules the typed text, and lists what is waiting in this conversation (my own rows, by RLS). */
export function ScheduleSheet({ channelId, text, mentions, onClose, onScheduled }: {
  channelId: string; text: string; mentions: string[]; onClose: () => void; onScheduled: () => void;
}) {
  const [at, setAt] = useState(() => inHours(1));
  const [body, setBody] = useState(text);
  const [editing, setEditing] = useState<string | null>(null);
  const list = useLoad(async () => {
    const { data, error } = await supabase.from('scheduled_messages').select('scheduled_id, body, send_at, failed_reason').eq('channel_id', channelId).order('send_at');
    if (error) throw error;
    return (data ?? []) as Scheduled[];
  }, [channelId], { cacheKey: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, after: () => void) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); after(); void list.reload(); } catch (err) { setError(messageFor(err)); }
    finally { setBusy(false); }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(() => rpc('schedule_message', { p_channel: channelId, p_body: body, p_at: iso(at), p_mentions: mentions, p_scheduled: editing }),
      () => { if (!editing) onScheduled(); setEditing(null); setBody(''); });
  };
  return (
    <Sheet title="Send later" onClose={onClose}>
      {error && <p className="msg-error" role="alert">{error}</p>}
      <form className="msg-form" onSubmit={save}>
        <label className="field"><span className="field-label">Message</span><textarea required rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <label className="field"><span className="field-label">Send at</span><input type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} /></label>
        <button type="submit" className="btn btn-primary" disabled={busy}>{editing ? 'Save changes' : 'Schedule'}</button>
      </form>
      <h3>Waiting</h3>
      {list.error && !list.data ? <ErrorState message={list.error} onRetry={() => void list.reload()} />
        : !list.data ? <SkeletonList label="Loading scheduled messages" />
        : list.data.length === 0 ? <p className="msg-why">Nothing scheduled here.</p>
        : (
          <ul className="msg-scheduled">
            {list.data.map((s) => (
              <li key={s.scheduled_id}>
                <small>{s.failed_reason ? `Not sent: ${messageFor({ message: s.failed_reason })}` : formatDateTime(s.send_at)}</small>
                <span>{s.body}</span>
                <span>
                  <button type="button" className="btn btn-text" onClick={() => { setEditing(s.scheduled_id); setBody(s.body); setAt(local(new Date(s.send_at))); }}>Edit</button>
                  <button type="button" className="btn btn-text" disabled={busy} onClick={() => void run(() => rpc('cancel_scheduled', { p_scheduled: s.scheduled_id }), () => undefined)}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        )}
    </Sheet>
  );
}

const SLOW: [number, string][] = [[0, 'Off'], [10, '10 seconds'], [30, '30 seconds'], [60, '1 minute'], [300, '5 minutes'], [600, '10 minutes']];

/** Moderators: who may post, pin and share, and slow mode. */
export function RulesForm({ channelId, rules, onSaved }: { channelId: string; rules: Rules; onSaved: () => void }) {
  const [r, setR] = useState(rules);
  const form = useSubmit(onSaved);
  const pick = (label: string, key: 'post' | 'pin' | 'share', choices: [string, string][]) => (
    <label className="field"><span className="field-label">{label}</span>
      <select value={r[key]} onChange={(e) => setR({ ...r, [key]: e.target.value })}>
        {choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select></label>
  );
  return (
    <form className="msg-form" onSubmit={(e) => void form.run(e, () => rpc('set_channel_rules', { p_channel: channelId, p_post: r.post, p_pin: r.pin, p_share: r.share, p_slow: r.slow }))}>
      <h3>Who can do what</h3>
      {form.error}
      {channelId !== 'announce' && pick('Post', 'post', [['default', 'Everyone here'], ['tier_2', 'Tier 2 and up'], ['moderators', 'Only moderators']])}
      {pick('Pin', 'pin', [['default', 'Tier 3 and appointed (usual)'], ['tier_2', 'Tier 2 and up'], ['moderators', 'Only moderators']])}
      {pick('Share pictures', 'share', [['default', 'Tier 2 and up (usual)'], ['moderators', 'Only moderators']])}
      <label className="field"><span className="field-label">Slow mode: one message each per</span>
        <select value={r.slow} onChange={(e) => setR({ ...r, slow: Number(e.target.value) })}>
          {SLOW.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      <button type="submit" className="btn btn-primary" disabled={form.busy}>Save the rules</button>
    </form>
  );
}
