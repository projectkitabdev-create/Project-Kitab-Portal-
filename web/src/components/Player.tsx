// The player on every page (docs/PLAYER.md): a bar in the menu or above the tab bar, a panel to
// choose from, and a small window for videos. It lives in the shell, so it outlasts each page.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Drawer } from './Drawer';
import { ErrorState } from './States';
import { Field, Notice } from './Ui';
import { rpc, useAction, useLoad } from '../lib/data';
import { useProfile } from '../lib/session';
import { clipsFor } from '../lib/clips';
import * as music from '../lib/music';
import { closeVideo, openVideo, pauseMusic, playMusic, setPlayerVolume, stopPlayer, usePlayer, videoFrame, type Video } from '../lib/player';
import '../styles/player.css';

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const PLAY = svg(<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />);
const PAUSE = svg(<path d="M8 5.5v13M16 5.5v13" strokeWidth="4" />);
const FILM = svg(<><rect x="3.5" y="5.5" width="17" height="13" rx="3" /><path d="M10.5 9.5v5l4-2.5z" fill="currentColor" /></>);
const CLOSE = svg(<path d="M6 6l12 12M18 6L6 18" />);
const moodLabel = (id: music.MoodId) => music.MOOD_LIST.find((m) => m.id === id)?.label ?? '';

export function PlayerBar({ place, onOpen }: { place: 'rail' | 'phone'; onOpen: () => void }) {
  const p = usePlayer();
  if (place === 'phone' && !p.shown) return null;
  const title = p.video ? p.video.title : moodLabel(p.mood);
  return (
    <div className={`pl-bar pl-${place}${p.playing ? ' is-playing' : ''}`} role="group" aria-label="Player">
      <button type="button" className="pl-play" disabled={!music.audioSupported()} onClick={() => (p.playing ? pauseMusic() : playMusic())}
        aria-label={p.playing ? 'Pause the music' : `Play music: ${moodLabel(p.mood)}`}>{p.playing ? PAUSE : PLAY}</button>
      <button type="button" className="pl-open" onClick={onOpen} aria-haspopup="dialog" title="Music and videos">
        <strong>{title}</strong><small>{p.video ? 'Video' : p.playing ? 'Playing' : 'Music and videos'}</small>
        <span className="visually-hidden">. Choose music or a video</span>
      </button>
      {place === 'phone' && <button type="button" className="pl-x" aria-label="Close the player" onClick={stopPlayer}>{CLOSE}</button>}
    </div>
  );
}

/** The video window. It stays put while pages change underneath it. */
export function PlayerVideo() {
  const { video } = usePlayer();
  const [atTop, setAtTop] = useState(true);
  // Signing out takes the shell away: nothing may keep playing.
  useEffect(() => stopPlayer, []);
  if (!video) return null;
  return (
    <section className={`pl-video${atTop ? ' is-top' : ''}`} aria-label={`Video: ${video.title}`}>
      <div className="pl-video-head">
        <strong>{video.title}</strong>
        <button type="button" className="pl-x" onClick={() => setAtTop(!atTop)} aria-label={atTop ? 'Move the video to the bottom' : 'Move the video to the top'}>
          {svg(atTop ? <path d="M12 5v14M6 13l6 6 6-6" /> : <path d="M12 19V5M6 11l6-6 6 6" />)}
        </button>
        <button type="button" className="pl-x" onClick={closeVideo} aria-label="Close the video">{CLOSE}</button>
      </div>
      {video.file ? <video key={video.id} src={video.file} poster={video.poster} controls autoPlay playsInline aria-label={video.title} />
        : <iframe key={video.id} src={video.frame} title={video.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />}
    </section>
  );
}

type Shared = { canManage: boolean; videos: { videoId: string; title: string; link: string }[] };

export function PlayerPanel({ onClose }: { onClose: () => void }) {
  const p = usePlayer();
  const profile = useProfile();
  const load = useLoad(() => rpc<Shared>('portal_videos'), []);
  const action = useAction(() => load.reload());
  const [title, setTitle] = useState('');
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const watch = (v: Video) => { openVideo(v); onClose(); };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!videoFrame(link)) { setBad(true); return; }
    setBad(false);
    if (await action.run(() => rpc('portal_video_add', { p_title: title, p_link: link.trim() }), 'Video added.')) { setTitle(''); setLink(''); }
  };
  const row = (v: Video, sub: string, remove?: ReactNode) => (
    <li key={v.id}>
      <button type="button" className="pl-row" aria-current={p.video?.id === v.id || undefined} onClick={() => watch(v)}>{FILM}<span><strong>{v.title}</strong><small>{sub}</small></span></button>
      {remove}
    </li>
  );
  return (
    <Drawer label="Music and videos" onClose={onClose}>
      <div className="pl-panel">
        <div className="pl-head"><h2>Music and videos</h2><button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close</button></div>
        <section aria-labelledby="pl-music">
          <h3 id="pl-music">Music while you work</h3>
          {music.audioSupported() ? (
            <>
              <div className="chips" role="group" aria-label="Music">
                {music.MOOD_LIST.map((m) => (
                  <button key={m.id} type="button" className="chip" aria-pressed={p.playing && p.mood === m.id}
                    onClick={() => (p.playing && p.mood === m.id ? pauseMusic() : playMusic(m.id))}>{m.label}</button>
                ))}
              </div>
              <label className="pl-volume">Volume <input type="range" min="0" max="1" step="0.05" value={p.volume} onChange={(e) => setPlayerVolume(Number(e.target.value))} /></label>
              <p className="field-hint">Press one to play it, again to pause. It keeps going as you move around.</p>
            </>
          ) : <p className="subtle">This browser can’t play the music.</p>}
        </section>
        <section aria-labelledby="pl-videos">
          <h3 id="pl-videos">Project Kitab videos</h3>
          <Notice notice={action.notice} />
          {load.error && !load.data && <ErrorState message={load.error} onRetry={() => void load.reload()} />}
          <ul className="pl-list">
            {load.data?.videos.map((v) => {
              const frame = videoFrame(v.link);
              return frame && row({ id: v.videoId, title: v.title, frame }, frame.includes('youtube') ? 'YouTube' : 'Google Drive', load.data?.canManage && (
                <button type="button" className="btn btn-text" disabled={action.busy} onClick={() => void action.run(() => rpc('portal_video_remove', { p_video_id: v.videoId }), 'Video removed.')}>
                  Remove<span className="visually-hidden">: {v.title}</span></button>
              ));
            })}
            {clipsFor(profile).map((c) => row({ id: `guide-${c.n}`, title: `Portal guide: ${c.title}`, file: `/guides/part-${c.n}.mp4`, poster: `/guides/part-${c.n}.jpg` }, `${c.secs} seconds, with captions`))}
          </ul>
          {load.data?.canManage && (
            <details>
              <summary>Add a video</summary>
              <form className="form" onSubmit={(e) => void add(e)}>
                <Field label="Title"><input type="text" required minLength={3} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <Field label="YouTube or Google Drive link" hint="For a Drive video, share the file so that every member can view it.">
                  <input type="url" required maxLength={500} value={link} onChange={(e) => { setLink(e.target.value); setBad(false); }} />
                </Field>
                {bad && <p role="alert">Use the link of one YouTube video or one Google Drive video.</p>}
                <button type="submit" className="btn btn-primary" disabled={action.busy}>Add the video</button>
              </form>
            </details>
          )}
        </section>
      </div>
    </Drawer>
  );
}
