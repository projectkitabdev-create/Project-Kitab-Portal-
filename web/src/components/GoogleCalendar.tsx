import { useState } from 'react';
import { rpc, useAction, useLoad } from '../lib/data';
import { calendarFeedUrl, googleCalendarUrl, googleSubscribeUrl, isMeetUrl, type CalendarItem } from '../lib/google';
import { Notice } from './Ui';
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

type Feed = { on: boolean; token?: string; createdAt?: string; lastUsedAt?: string | null };

/**
 * Profile → Calendar: the member's own calendar link (migration 8100). Google Calendar (or Apple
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
