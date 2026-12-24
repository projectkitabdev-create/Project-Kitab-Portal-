import { useEffect, useRef, useState } from 'react';
import { VOLUNTEER_URL } from '../lib/volunteer';

/** The link anyone can open before signing in: it shows the date, area and places left (api.drive_preview). */
export function ShareDrive({ id, kind, area, startsAt }: { id: string; kind: string; area: string; startsAt: string }) {
  const [said, setSaid] = useState('');
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const url = `${VOLUNTEER_URL}/d/${id}`;
  const day = new Date(startsAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });
  const text = `Volunteer with Project Kitab: ${kind === 'event' ? 'an event' : 'a reading drive'} in ${area} on ${day}.`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setSaid('Link copied.'); } catch { setSaid('Copying is blocked in this browser. Select the link above instead.'); }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaid(''), 4000);
  };
  return (
    <div className="share-drive">
      <h3>Invite volunteers</h3>
      <p>Anyone with this link sees the date, area and places left. They see the time after signing up, and the address once they have a place.</p>
      <p className="share-drive-link">{url}</p>
      <div className="actions">
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
        <button type="button" className="btn btn-secondary" onClick={() => void copy()}>Copy link</button>
      </div>
      <p className="field-hint" role="status">{said}</p>
    </div>
  );
}
