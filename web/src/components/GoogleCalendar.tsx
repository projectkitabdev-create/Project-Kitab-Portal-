import { useState } from 'react';
import { rows, rpc, useAction, useLoad } from '../lib/data';
import { supabase } from '../lib/supabase';
import { useCanSetMeetLink } from '../lib/access';
import { calendarFeedUrl, googleCalendarUrl, googleSubscribeUrl, isMeetUrl, type CalendarItem } from '../lib/google';
import { Field, Notice } from './Ui';
import '../styles/google.css';

/** "Join Google Meet": opens the meeting in a new tab. Nothing shows for a missing or non-Meet link. */
export function MeetJoin({ url, title }: { url: string | null | undefined; title?: string }) {
  if (!isMeetUrl(url)) return null;
  return (
    <a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer">
      Join Google Meet<span className="visually-hidden">{title ? `: ${title}` : ''} (new tab)</span>
    </a>
  );
}

/** "Add to Google Calendar": Google's own event page, filled in; the member presses Save there. */
export function AddToGoogleCalendar({ item }: { item: CalendarItem }) {
  const href = googleCalendarUrl(item);
  if (!href) return null;
  return (
    <a className="btn btn-secondary" href={href} target="_blank" rel="noopener noreferrer">
      Add to Google Calendar<span className="visually-hidden">: {item.title} (new tab)</span>
    </a>
  );
}

type Meeting = { meet_url: string; schedule: string | null };

/**
 * The department board's meeting strip (migration 8700): the Google Meet link of the department's
 * regular meeting and when it is. Everyone in the department gets Join; the Director or Division
 * Director, Integrated Operations, the Council and the Managing Trustee add, change or remove it.
 * Members who can't set it see nothing until a link is added.
 */
export function DepartmentMeeting({ dept }: { dept: string }) {
  const canSet = useCanSetMeetLink(dept);
  const { data, reload } = useLoad(() => rows<Meeting>(supabase.from('department_meetings').select('meet_url, schedule').eq('department_id', dept)),
    [dept], { cacheKey: false });
  const { busy, notice, run } = useAction(reload);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState('');
  const [when, setWhen] = useState('');
  if (!data) return null;
  const m = data[0] ?? null;
  if (!m && !canSet) return null;
  const open = () => { setUrl(m?.meet_url ?? ''); setWhen(m?.schedule ?? ''); setEditing(true); };
  const save = async (link: string) => {
    if (await run(() => rpc('set_department_meet_link', { p_department_id: dept, p_meet_url: link, p_schedule: when }),
      link.trim() ? 'Meeting link saved.' : 'Meeting link removed.')) setEditing(false);
  };

  return (
    <section className="dept-meeting" aria-labelledby={`meeting-${dept}`}>
      <Notice notice={notice} />
      <div className="dept-meeting-row">
        <div>
          <h3 id={`meeting-${dept}`}>Department meeting</h3>
          <p>{m ? (m.schedule ?? 'Join from here when the meeting starts.') : 'No meeting link yet. Add the Google Meet link of your regular meeting so everyone can join from the board.'}</p>
        </div>
        <div className="actions">
          {m && <MeetJoin url={m.meet_url} title="Department meeting" />}
          {canSet && !editing && (
            <button type="button" className="btn btn-secondary" onClick={open}>{m ? 'Change the link' : 'Add the meeting link'}</button>
          )}
        </div>
      </div>
      {editing && (
        <form className="form dept-meeting-form" aria-label="Meeting link" onSubmit={(e) => { e.preventDefault(); void save(url); }}>
          <Field label="Google Meet link" hint="Make one in Google Calendar or Google Meet, then paste the link here.">
            <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://meet.google.com/" maxLength={300} inputMode="url" required />
          </Field>
          <Field label="When it happens (optional)" hint="For example: Mondays, 7 pm.">
            <input type="text" value={when} onChange={(e) => setWhen(e.target.value)} maxLength={80} />
          </Field>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>Save the link</button>
            {m && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void save('')}>Remove it</button>}
            <button type="button" className="btn btn-text" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}

type Feed = { on: boolean; token?: string; createdAt?: string; lastUsedAt?: string | null };

/**
 * Profile → Calendar: the member's own calendar link (migration 8700). Google Calendar (or Apple
 * Calendar, Outlook) subscribes to it and shows their due work, the requests they own, their
 * content posts and the events they are going to. Anyone with the link can read that calendar,
 * so a new link can replace it at any time, and it can be turned off.
 */
export function CalendarFeedSetting() {
  const { data, reload } = useLoad(() => rpc<Feed>('my_calendar_feed'), [], { cacheKey: false });
  const { busy, notice, run } = useAction(reload);
  const [copied, setCopied] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const url = data?.on && data.token ? calendarFeedUrl(data.token) : null;

  const copy = async () => {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 2500); }
    catch { setCopied(false); }
  };

  return (
    <section className="card calendar-feed" aria-labelledby="calendar-feed-heading">
      <h2 id="calendar-feed-heading">Your calendar</h2>
      <p>
        See your work due dates, the requests you own, your content posts and the events you’re going to in Google Calendar,
        on your phone or laptop. It updates by itself every few hours.
      </p>
      {!data ? <p className="muted">Checking…</p> : !url ? (
        <button type="button" className="btn btn-primary" disabled={busy}
          onClick={() => void run(() => rpc('reset_calendar_feed'), 'Your calendar link is ready.')}>Make my calendar link</button>
      ) : (
        <>
          <div className="calendar-feed-link">
            <label className="field">
              <span className="field-label">Your calendar link</span>
              <input type="text" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
              <span className="field-hint">Private to you: anyone with this link can see these items. Don’t share it.</span>
            </label>
            <div className="actions">
              <button type="button" className="btn btn-primary" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy link'}</button>
              <a className="btn btn-secondary" href={googleSubscribeUrl(url)} target="_blank" rel="noopener noreferrer">
                Add to Google Calendar<span className="visually-hidden"> (new tab)</span>
              </a>
            </div>
            <span className="visually-hidden" role="status">{copied ? 'Link copied.' : ''}</span>
          </div>
          <details className="calendar-feed-steps">
            <summary>How to subscribe</summary>
            <p><strong>Google Calendar</strong>, on a laptop (the phone app can’t add one, but shows it once added):</p>
            <ol>
              <li>Press <strong>Copy link</strong> above.</li>
              <li>Open <a href="https://calendar.google.com/calendar/r/settings/addbyurl" target="_blank" rel="noopener noreferrer">Google Calendar → Other calendars → From URL</a>.</li>
              <li>Paste the link and press <strong>Add calendar</strong>. “Project Kitab portal” appears under Other calendars.</li>
            </ol>
            <p>Or press <strong>Add to Google Calendar</strong> and confirm. Google refreshes it every few hours, so a new item can take a while to show.</p>
            <p><strong>iPhone or Mac:</strong> Settings → Calendar → Accounts → Add Account → Other → Add Subscribed Calendar, then paste the link.
              <strong> Outlook:</strong> Add calendar → Subscribe from web.</p>
          </details>
          <p className="muted">
            {data.lastUsedAt ? `A calendar last fetched it on ${new Date(data.lastUsedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.`
              : 'No calendar has fetched it yet.'}
          </p>
          {confirmNew ? (
            <div className="drive-confirm" role="group" aria-label="Make a new link">
              <p>Calendars using the old link stop updating. You’ll need to add the new link again.</p>
              <div className="actions">
                <button type="button" className="btn btn-primary" disabled={busy}
                  onClick={() => { setConfirmNew(false); void run(() => rpc('reset_calendar_feed'), 'New link made. The old one no longer works.'); }}>Make a new link</button>
                <button type="button" className="btn btn-secondary" disabled={busy}
                  onClick={() => { setConfirmNew(false); void run(() => rpc('turn_off_calendar_feed'), 'Your calendar link is off.'); }}>Turn it off</button>
                <button type="button" className="btn btn-text" onClick={() => setConfirmNew(false)}>Keep this link</button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-text" onClick={() => setConfirmNew(true)}>Shared it by mistake? Make a new link</button>
          )}
        </>
      )}
      <Notice notice={notice} />
    </section>
  );
}
