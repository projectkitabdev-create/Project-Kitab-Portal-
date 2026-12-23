import { useState } from 'react';
import { Link } from 'react-router-dom';

/* Update the id and lines with each release worth telling members about. */
const NEWS = {
  id: '2026-12-23',
  lines: [
    { text: 'Search members, tasks, drives, places and meetings.', to: '/search' },
    { text: 'Ask for more time on a task, from the task itself.', to: '/work' },
    { text: 'A full drive now has a waitlist.', to: '/drives' },
    { text: 'Add your skills and days, and set quiet hours, on your profile.', to: '/profile' }
  ]
};
const KEY = 'kitab.news';

export function WhatsNew() {
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(KEY) === NEWS.id; } catch { return true; } });
  if (seen) return null;
  return (
    <section className="card" aria-labelledby="news-heading">
      <h2 id="news-heading">What’s new</h2>
      <ul>{NEWS.lines.map((l) => <li key={l.text}><Link to={l.to}>{l.text}</Link></li>)}</ul>
      <button type="button" className="btn btn-secondary" onClick={() => { try { localStorage.setItem(KEY, NEWS.id); } catch { /* hidden for this visit */ } setSeen(true); }}>Got it</button>
    </section>
  );
}
