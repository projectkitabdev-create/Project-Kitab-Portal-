import { useState, type FormEvent } from 'react';
import { rpc, useLoad } from '../lib/data';
import { formatDateTime } from '../lib/labels';
import { Drawer } from './Drawer';
import { Picture } from './MessageExtras';
import { ErrorState } from './States';
import { SkeletonList } from './Skeleton';

/** Finding things again: search, saved, mentions and the gallery (migration 20261217000200). */

export type Hit = { messageId: string; parentId: string | null; channelId: string; channel: string; author: string; at: string; text: string };

function Hits({ load, deps, empty, onOpen, showChannel = true }: {
  load: () => Promise<Hit[]>; deps: unknown[]; empty: string; onOpen: (h: Hit) => void; showChannel?: boolean;
}) {
  const list = useLoad(load, deps, { cacheKey: false });
  if (list.error && !list.data) return <ErrorState message={list.error} onRetry={() => void list.reload()} />;
  if (!list.data) return <SkeletonList label="Loading messages" />;
  if (list.data.length === 0) return <p className="msg-why">{empty}.</p>;
  return (
    <ul className="msg-pin-list">
      {list.data.map((h) => (
        <li key={h.messageId}>
          <button type="button" onClick={() => onOpen(h)}>
            <span className="msg-pin-meta"><b>{h.author}</b>{showChannel && ` · ${h.channel}`} · {formatDateTime(h.at)}</span>
            <span className="msg-pin-text">{h.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const TABS = [['search', 'Search'], ['mentions', 'Mentions'], ['saved', 'Saved']] as const;
type Tab = (typeof TABS)[number][0];

export function FindDrawer({ onOpen, onClose }: { onOpen: (h: Hit) => void; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('search');
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (typed.trim().length >= 2) setQuery(typed.trim()); };
  return (
    <Drawer beside label="Find messages" onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>Find</h2><button type="button" className="btn btn-text" onClick={onClose}>Done</button></div>
        <div className="msg-find-tabs" role="tablist" aria-label="What to find">
          {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        {tab === 'search' && (
          <>
            <form className="msg-find-form" onSubmit={submit} role="search">
              <input type="search" aria-label="Search messages" placeholder="Words in a message" minLength={2} maxLength={100} value={typed} onChange={(e) => setTyped(e.target.value)} />
              <button type="submit" className="btn btn-primary">Search</button>
            </form>
            {query && <Hits key={query} load={() => rpc<Hit[]>('search_messages', { p_query: query })} deps={[query]} empty="Nothing found" onOpen={onOpen} />}
          </>
        )}
        {tab === 'mentions' && <Hits key="mentions" load={() => rpc<Hit[]>('my_mentions')} deps={[]} empty="No one has mentioned or replied to you yet" onOpen={onOpen} />}
        {tab === 'saved' && <Hits key="saved" load={() => rpc<Hit[]>('saved_messages')} deps={[]} empty="Nothing saved yet" onOpen={onOpen} />}
      </div>
    </Drawer>
  );
}

type Media = { pictures: (Hit & { path: string; width: number; height: number })[]; links: (Hit & { url: string })[] };

export function Gallery({ channelId, onOpen, onClose }: { channelId: string; onOpen: (h: Hit) => void; onClose: () => void }) {
  const media = useLoad(() => rpc<Media>('channel_media', { p_channel: channelId }), [channelId], { cacheKey: false });
  const d = media.data;
  return (
    <Drawer beside label="Pictures and links" onClose={onClose}>
      <div className="msg-details">
        <div className="msg-details-head"><h2>Pictures and links</h2><button type="button" className="btn btn-text" onClick={onClose}>Done</button></div>
        {media.error && !d ? <ErrorState message={media.error} onRetry={() => void media.reload()} />
          : !d ? <SkeletonList label="Loading what was shared" />
          : (
            <>
              <h3>Pictures <span>{d.pictures.length}</span></h3>
              <ul className="msg-gallery">
                {d.pictures.map((p) => <li key={p.path}><Picture image={p} label={`Picture from ${p.author}`} />
                  <button type="button" className="btn btn-text" onClick={() => onOpen(p)}>{p.author}, {formatDateTime(p.at)}</button></li>)}
              </ul>
              <h3>Links <span>{d.links.length}</span></h3>
              <ul className="msg-pin-list">
                {d.links.map((l) => <li key={l.messageId} className="msg-link-row">
                  <a href={l.url} target="_blank" rel="noreferrer">{l.url}</a>
                  <button type="button" className="btn btn-text" onClick={() => onOpen(l)}>{l.author}, {formatDateTime(l.at)}</button></li>)}
              </ul>
            </>
          )}
      </div>
    </Drawer>
  );
}
