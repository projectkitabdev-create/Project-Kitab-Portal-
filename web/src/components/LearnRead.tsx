import '../styles/submissions.css';
import { useState } from 'react';
import { ageWords, inWords, minutesOf, safeDriveUrl, type LearnVersion } from '../lib/learn';

/** A module or set of instructions, as its readers see it. */
export function LearnRead({ v }: { v: LearnVersion }) {
  const [hindi, setHindi] = useState(false);
  const w = inWords(v, hindi);
  const url = safeDriveUrl(v.driveUrl);
  const mins = minutesOf(v);
  return (
    <div className="learn-read" lang={hindi ? 'hi' : undefined}>
      <p className="subtle" lang="en">{[v.topic, v.kind === 'module' ? ageWords(v.ageGroup) : '', mins ? `${mins} minutes` : ''].filter(Boolean).join('. ')}</p>
      {v.hindi && <div className="chips" role="group" aria-label="Language" lang="en">
        <button type="button" className="chip" aria-pressed={!hindi} onClick={() => setHindi(false)}>English</button>
        <button type="button" className="chip" aria-pressed={hindi} onClick={() => setHindi(true)}><span lang="hi">हिन्दी</span></button>
      </div>}
      {hindi && <p><strong>{w.title}</strong></p>}
      <p className="sub-text">{w.goal}</p>
      {w.bring && <p className="sub-text"><strong lang="en">Bring:</strong> {w.bring}</p>}
      <ol className="learn-steps">{w.steps.map((s, i) => (
        <li key={i}>{(s.name || s.minutes) && <strong lang="en">{[s.name, s.minutes ? `${s.minutes} min` : ''].filter(Boolean).join(', ')}</strong>}<span className="sub-text">{s.text}</span></li>
      ))}</ol>
      {url && <p><a href={url} target="_blank" rel="noopener noreferrer">Open the full version in Google Drive</a></p>}
    </div>
  );
}
