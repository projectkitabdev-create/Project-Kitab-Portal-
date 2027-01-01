import { useSyncExternalStore } from 'react';
import * as music from './music';
import { parseGoogleLink } from './google';

/** The player on every page (docs/PLAYER.md). One thing plays at a time: music, or a video. */
export type Video = { id: string; title: string; file?: string; poster?: string; frame?: string };
type State = { mood: music.MoodId; volume: number; playing: boolean; /** Used since sign-in: phones show the bar only then. */ shown: boolean; video: Video | null };

const KEY = 'pk-player';
function saved(): Pick<State, 'mood' | 'volume'> {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<State>;
    return { mood: music.isMood(p.mood) ? p.mood : 'still', volume: typeof p.volume === 'number' && p.volume >= 0 && p.volume <= 1 ? p.volume : 0.6 };
  } catch { return { mood: 'still', volume: 0.6 }; }
}
let state: State = { ...saved(), playing: false, shown: false, video: null };
const listeners = new Set<() => void>();
function set(next: Partial<State>) {
  state = { ...state, ...next };
  try { localStorage.setItem(KEY, JSON.stringify({ mood: state.mood, volume: state.volume })); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
/** Something is playing: an update waits for it (lib/pwa.ts). */
export const playerBusy = () => state.playing || !!state.video;
export const usePlayer = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

export function playMusic(mood = state.mood) {
  music.setMood(mood);
  music.setVolume(state.volume);
  set({ mood, playing: true, shown: true, video: null });
  music.play().catch(() => set({ playing: false }));
}
export function pauseMusic() { if (state.playing) { music.pause(); set({ playing: false }); } }
export function setPlayerVolume(volume: number) { music.setVolume(volume); set({ volume }); }
export function openVideo(video: Video) {
  if (state.playing) music.pause();
  document.querySelectorAll<HTMLVideoElement>('main video').forEach((v) => v.pause());
  set({ playing: false, shown: true, video });
}
export const closeVideo = () => set({ video: null });
/** Stops everything and puts the phone bar away: the close button, Focus, signing out. */
export function stopPlayer() { if (state.playing) music.pause(); set({ playing: false, shown: false, video: null }); }

/** The address a YouTube or Drive link plays from, or null when it is not one. */
export function videoFrame(link: string): string | null {
  let u: URL;
  try { u = new URL(link.trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const [first, second] = u.pathname.split('/').filter(Boolean);
  const host = u.hostname.replace(/^(www|m)\./, '');
  const id = host === 'youtu.be' ? first : host === 'youtube.com' ? (first === 'watch' ? u.searchParams.get('v') : ['shorts', 'live'].includes(first) ? second : null) : null;
  if (id && /^[\w-]{6,}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`;
  const g = host === 'drive.google.com' ? parseGoogleLink(link) : null;
  return g?.kind === 'file' ? g.previewUrl : null;
}
