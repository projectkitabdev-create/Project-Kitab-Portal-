import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { messageFor } from '../lib/errors';
import { formatDateTime } from '../lib/labels';
import { EmptyState, ErrorState } from '../components/States';
import { PageBones } from '../components/Skeleton';
import { NOTIFICATIONS_CHANGED } from '../lib/liveNotifications';
import { isNetworkFailure, markStale, readSaved, saveRead, useOnRetry } from '../lib/offline';

type Notification = {
  notification_id: string;
  module: string;
  title: string;
  body: string;
  action_view: string | null;
  related_record_id?: string | null;
  priority: 'low' | 'normal' | 'high';
  is_read: boolean;
  created_at: string;
};

const PAGE_SIZE = 20;
/** Only link to screens that exist in this build. */
const VIEW_ROUTES: Record<string, string> = {
  home: '/', profile: '/profile', work: '/work', onboarding: '/onboarding', volunteering: '/volunteering',
  management: '/workspace?view=review', hr: '/members', administration: '/administration', executive: '/council', operations: '/dashboard?view=operations', campaigns: '/campaigns', drives: '/drives', issues: '/issues', requests: '/requests', workflows: '/workflows', leaves: '/leaves', complaints: '/complaints',
  reports: '/reports', partners: '/partners', fundraising: '/fundraising', press: '/press', blog: '/blog', pulse: '/pulse', recruitment: '/applicants', kpis: '/kpis', places: '/places', calendar: '/calendar', meetings: '/meetings', welcome: '/drives?view=pipeline', internships: '/internships', conduct: '/conduct',
  messages: '/messages', volunteers: '/volunteers?view=waiting', handbook: '/handbook'
};

/** Where an update came from, in words a member uses. */
const SOURCE: Record<string, string> = {
  hr: 'HR', executive: 'Council', administration: 'Administration', work: 'My work', workspace: 'Department', onboarding: 'Onboarding',
  volunteering: 'Volunteering', volunteers: 'Volunteers', operations: 'Integrated Operations', campaigns: 'Campaigns', drives: 'Drives', issues: 'Issues',
  requests: 'Requests', management: 'Management', workflows: 'Workflows', leaves: 'Leave', complaints: 'Complaints',
  calendar: 'Content calendar', handbook: 'Handbook shelf'
};
const sourceOf = (module: string) => SOURCE[module] ?? module.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Two letters for the source tile on each row (prototype D's avatar slot). */
function initialsOf(source: string) {
  const w = source.split(/[\s&]+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : source.slice(0, 2)).toUpperCase();
}

export function InboxPage() {
  const { setUnread } = useSession();
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);

  const refreshUnread = useCallback(async () => {
    const { count } = await supabase.from('notifications').select('notification_id', { count: 'exact', head: true }).eq('is_read', false);
    if (typeof count === 'number') setUnread(count);
  }, [setUnread]);

  // Newest first, paged: the database returns exactly the latest items (fixes the old "random 60").
  // The first page is kept on the device, so the inbox still opens offline.
  const [staleId] = useState(() => Symbol('inbox'));
  const [stale, setStale] = useState(false);
  const load = useCallback(async (offset: number, quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    const { data, error: err } = await supabase
      .from('notifications')
      .select('notification_id, module, title, body, action_view, related_record_id, priority, is_read, created_at')
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (err) {
      const saved = offset === 0 && isNetworkFailure(err) ? await readSaved<Notification[]>('inbox') : null;
      if (saved) { setItems(saved.data); setHasMore(false); setStale(true); markStale(staleId, saved.savedAt); }
      else if (!quiet) setError(messageFor(err, 'Your inbox could not be loaded.'));
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as Notification[];
    if (offset === 0) { void saveRead('inbox', rows); setStale(false); markStale(staleId, null); }
    setItems((prev) => (offset === 0 ? rows : [...prev, ...rows]));
    setHasMore(rows.length === PAGE_SIZE);
    setLoading(false);
  }, []);

  useEffect(() => { void load(0); void refreshUnread(); }, [load, refreshUnread]);
  useEffect(() => () => markStale(staleId, null), [staleId]);
  const retry = useCallback(() => { void load(0); }, [load]);
  useOnRetry(retry, stale);
  // A new or changed notification (Realtime, lib/liveNotifications.ts): refresh the first
  // page in place, without a loading flash.
  useEffect(() => {
    const onChange = () => { void load(0, true); };
    window.addEventListener(NOTIFICATIONS_CHANGED, onChange);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, onChange);
  }, [load]);

  async function markRead(id: string) {
    setBusy(true);
    const { error: err } = await api().rpc('mark_notification_read', { p_notification_id: id });
    setBusy(false);
    if (err) { setStatus(messageFor(err, 'That notification could not be updated.')); return; }
    setItems((prev) => prev.map((n) => (n.notification_id === id ? { ...n, is_read: true } : n)));
    setStatus('Marked as read.');
    void refreshUnread();
  }

  async function markAll() {
    setBusy(true);
    const { data, error: err } = await api().rpc('mark_all_notifications_read');
    setBusy(false);
    if (err) { setStatus(messageFor(err, 'Your inbox could not be updated.')); return; }
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setStatus(`Marked ${data?.updated ?? 0} as read.`);
    setUnread(0);
  }

  const unreadVisible = items.filter((n) => !n.is_read).length;
  const shown = onlyUnread ? items.filter((n) => !n.is_read) : items;

  return (
    <div className="page box">
      <header className="page-header">
        <h1>Inbox</h1>
        <p className="page-context">Your updates</p>
        <p className="lead">Updates about your work, reviews, volunteering and the Council. Opening one marks it read.</p>
      </header>

      <div className="toolbar">
        {items.length > 0 ? (
          <div className="chips" role="group" aria-label="Show">
            <button type="button" className="chip" aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>All <span className="subtle">{items.length}</span></button>
            <button type="button" className="chip" aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>Unread <span className="subtle">{unreadVisible}</span></button>
          </div>
        ) : <span />}
        {unreadVisible > 0 && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void markAll()}>Mark all as read</button>
        )}
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">{status}</p>

      {error && items.length === 0 ? (
        <ErrorState message={error} onRetry={() => void load(0)} />
      ) : loading && items.length === 0 ? (
        <PageBones label="Loading your inbox" />
      ) : items.length === 0 ? (
        <EmptyState title="You’re all caught up">New updates will appear here when something needs your attention.</EmptyState>
      ) : (
        <>
          <ul className="inbox-list">
            {shown.length === 0 && <li className="inbox-item"><p className="muted">No unread updates. <button type="button" className="btn btn-text" onClick={() => setOnlyUnread(false)}>Show all</button></p></li>}
            {shown.map((n) => {
              // A message notification opens its conversation (related_record_id is the channel).
              const route = n.action_view === 'messages' && n.related_record_id ? `/messages?c=${encodeURIComponent(n.related_record_id)}`
                : n.action_view === 'volunteers' && n.related_record_id === 'learn' ? '/volunteers?view=learn'
                : n.action_view ? VIEW_ROUTES[n.action_view] : undefined;
              return (
                <li key={n.notification_id} className={`inbox-item${n.is_read ? '' : ' is-unread'}`}>
                  <span className="ibox inbox-src" aria-hidden="true">{initialsOf(sourceOf(n.module))}</span>
                  <div className="inbox-body">
                    <h2>{n.title}{n.priority === 'high' && <span className="status-pill st-changes">High priority</span>}</h2>
                    {n.body && <p>{n.body}</p>}
                    <div className="meta">
                      {!n.is_read && <span className="unread-dot">Unread</span>}
                      <span>{sourceOf(n.module)}</span>
                      <time dateTime={n.created_at}>{formatDateTime(n.created_at)}</time>
                    </div>
                  </div>
                  <div className="actions">
                    {route && <Link className="btn btn-secondary" to={route}>Open</Link>}
                    {!n.is_read && (
                      <button type="button" className="btn btn-text" disabled={busy} onClick={() => void markRead(n.notification_id)}>
                        Mark as read<span className="visually-hidden">: {n.title}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          {hasMore && (
            <div className="load-more">
              <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => void load(items.length)}>
                {loading ? 'Loading…' : 'Show older updates'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
