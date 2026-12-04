import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { rpc } from '../../lib/data';
import { messageFor } from '../../lib/errors';
import { joinLink, type JointState } from '../../lib/joint';
import { sounds } from '../../lib/sound';
import '../../styles/joint.css';

/*
 * The joint onboarding lobby, "Lights come on" (prototype A, chosen 5 Dec 2026).
 * The lobby is the street from the first-sign-in intro, at night. Each house is a seat; when
 * someone opens the link their window lights up and their name appears under it. When the
 * host presses Start together, every screen counts down to the same moment (the server's
 * startsAt, corrected for each device's clock) and the sun comes up over the street. Then
 * everyone goes in: to the intro if they have not done it, or to the portal.
 */

const POLL_MS = 2000;
// With the host house, 12 houses: one row on a computer, two even rows of six on a phone.
const MIN_SEATS = 11;
const HEIGHTS = [0, 10, 4, 14, 2, 8];
const first = (name: string) => name.split(/\s+/)[0] || name;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Phase = 'lobby' | 'countdown' | 'dawn' | 'ended';

export function JointLobby({ initial, onEntered, onClose }: {
  initial: JointState;
  /** Everyone has gone in (or the session ended and the member continues). */
  onEntered: () => void;
  /** Host only: leave the lobby screen; the session stays open. */
  onClose?: () => void;
}) {
  const [snap, setSnap] = useState(initial);
  const [phase, setPhase] = useState<Phase>(initial.status === 'ended' ? 'ended' : 'lobby');
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const offset = useRef(Date.parse(initial.serverNow) - Date.now());
  const seen = useRef(initial.people.length);
  const headRef = useRef<HTMLHeadingElement>(null);

  const take = useCallback((s: JointState) => {
    offset.current = Date.parse(s.serverNow) - Date.now();
    if (s.people.length > seen.current) sounds.join();
    seen.current = s.people.length;
    setSnap(s);
  }, []);

  useEffect(() => { headRef.current?.focus(); }, []);

  // Keep the lobby live while it is open.
  useEffect(() => {
    if (phase !== 'lobby') return;
    let live = true;
    const id = window.setInterval(() => {
      rpc<JointState>('joint_session_state', { p_session_id: snap.sessionId })
        .then((s) => { if (live) { take(s); setError(''); } })
        .catch((e) => { if (live) setError(messageFor(e, 'Lost touch with the session. Trying again…')); });
    }, POLL_MS);
    return () => { live = false; window.clearInterval(id); };
  }, [phase, snap.sessionId, take]);

  // Follow the session: started → count down together; ended → say so.
  useEffect(() => {
    if (snap.status === 'ended' && phase === 'lobby') setPhase('ended');
    if (snap.status === 'started' && phase === 'lobby') setPhase('countdown');
  }, [snap.status, phase]);

  useEffect(() => {
    if (phase !== 'countdown' || !snap.startsAt) return;
    const at = Date.parse(snap.startsAt) - offset.current;
    let last = -1;
    const step = () => {
      const left = Math.ceil((at - Date.now()) / 1000);
      if (left <= 0) { setCount(null); setPhase('dawn'); return; }
      const shown = Math.min(left, 3);
      if (shown !== last) { last = shown; setCount(shown); sounds.tick(shown === 1); }
    };
    step();
    const id = window.setInterval(step, 100);
    return () => window.clearInterval(id);
  }, [phase, snap.startsAt]);

  useEffect(() => {
    if (phase !== 'dawn') return;
    sounds.choir();
    const id = window.setTimeout(onEntered, reduced() ? 400 : 2000);
    return () => window.clearTimeout(id);
  }, [phase, onEntered]);

  async function start() {
    setBusy(true); setError('');
    try { take(await rpc<JointState>('joint_session_start', { p_session_id: snap.sessionId })); }
    catch (e) { setError(messageFor(e, 'The session could not be started.')); }
    finally { setBusy(false); }
  }
  async function end() {
    setBusy(true); setError('');
    try { await rpc('joint_session_end', { p_session_id: snap.sessionId }); onClose?.(); }
    catch (e) { setError(messageFor(e, 'The session could not be ended.')); setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(joinLink(snap.sessionId)); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch { setError('Copy did not work here. Select the link and copy it yourself.'); }
  }

  const people = snap.people;
  const seats = Math.max(MIN_SEATS, people.length);
  const me = people.find((p) => p.you);
  const headline = phase === 'dawn' ? 'Good morning, everyone.'
    : people.length === 0 ? 'The street is waking up.'
    : `${people.length} ${people.length === 1 ? 'light' : 'lights'} on.`;

  // Into <body>, so no transformed page wrapper can trap the full-screen layer.
  return createPortal((
    <div className={`jl${phase === 'dawn' ? ' is-dawn' : ''}`} role="dialog" aria-modal="true" aria-labelledby="jl-title">
      <div className="jl-sky" aria-hidden="true" /><div className="jl-stars" aria-hidden="true" />
      <div className="jl-dawn" aria-hidden="true" /><div className="jl-sun" aria-hidden="true" />

      <header className="jl-head">
        <p className="jl-kicker">Joint onboarding</p>
        <h1 id="jl-title" ref={headRef} tabIndex={-1}>{headline}</h1>
      </header>

      <ul className="jl-street" aria-label="Who is here">
        <li className="jl-house is-host">
          <span className="jl-body" style={{ '--hgt': '16px' } as CSSProperties}><span className="jl-win" /><span className="jl-door" /></span>
          <span className="jl-name">{snap.isHost ? 'You' : first(snap.host.name)}<small>starts it</small></span>
        </li>
        {Array.from({ length: seats }, (_, i) => {
          const p = people[i];
          return (
            <li key={p?.memberId ?? `seat-${i}`} className={`jl-house${p ? ' is-lit' : ''}${p?.you ? ' is-you' : ''}`} aria-hidden={p ? undefined : true}>
              <span className="jl-body" style={{ '--hgt': `${HEIGHTS[i % HEIGHTS.length]}px` } as CSSProperties}><span className="jl-win" /><span className="jl-door" /></span>
              <span className="jl-name">{p ? (p.you ? 'You' : first(p.name)) : ''}{p?.department && <small>{p.department}</small>}</span>
            </li>
          );
        })}
      </ul>

      {count !== null && <div className="jl-count" aria-live="assertive"><b key={count}>{count}</b></div>}

      {phase === 'lobby' && (
        <section className="jl-panel" aria-label={snap.isHost ? 'Your session' : 'Waiting'}>
          {snap.isHost ? (
            <>
              <div className="jl-panel-head">
                <h2>Your joint session</h2>
                <p className="jl-sub"><span className="jl-live" aria-hidden="true" />Open · send the link to the people joining</p>
              </div>
              <div className="jl-link">
                <code>{joinLink(snap.sessionId)}</code>
                <button type="button" className="jl-btn" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy link'}</button>
              </div>
              <div className="jl-row">
                <span className="jl-n"><strong>{people.length}</strong> waiting</span>
                <span className="jl-actions">
                  {onClose && <button type="button" className="jl-btn jl-quiet" onClick={onClose} disabled={busy}>Close</button>}
                  <button type="button" className="jl-btn jl-quiet" onClick={() => void end()} disabled={busy}>End session</button>
                  <button type="button" className="jl-btn jl-gold" onClick={() => void start()} disabled={busy || people.length === 0}>Start together</button>
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="jl-panel-head">
                <h2>You’re in{me ? `, ${first(me.name)}` : ''}.</h2>
                <p className="jl-sub"><span className="jl-live" aria-hidden="true" />{people.length} waiting</p>
              </div>
              <p className="jl-note">{first(snap.host.name)} will start when everyone is here. Keep this tab open: you’ll all go in together.</p>
            </>
          )}
          {error && <p className="jl-error" role="alert">{error}</p>}
        </section>
      )}

      {phase === 'ended' && (
        <section className="jl-panel" aria-label="Session ended">
          <div className="jl-panel-head"><h2>This session has ended.</h2></div>
          <p className="jl-note">{snap.isHost ? 'Open a new one when you are ready.' : `${first(snap.host.name)} ended it before it started. You can go in on your own.`}</p>
          <div className="jl-row"><span className="jl-actions"><button type="button" className="jl-btn jl-gold" onClick={snap.isHost && onClose ? onClose : onEntered}>Continue</button></span></div>
        </section>
      )}
    </div>
  ), document.body);
}
