import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { rpc } from '../lib/data';
import { supabase } from '../lib/supabase';
import { faceFrame, type Face as FaceAt } from '../lib/faceFrame';
import './team.css';
import './kipo.css';

/* Meet the team, from the member portal's own list (docs/departments/meet-the-team.md). The database
   decides who is in the answer: on the public page people with a team photo, by first name; for approved
   volunteers and members everyone in a seat. */

type Person = { id: string; name: string; title: string; photoPath: string | null; ask: string | null; face?: FaceAt | null; url?: string };

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** null while loading. Empty when nobody may be shown, or the team cannot be read. */
function useTeamPeople(on: boolean): Person[] | null {
  const [people, setPeople] = useState<Person[] | null>(null);
  useEffect(() => {
    if (!on) { setPeople(null); return; }
    let live = true;
    void (async () => {
      const list = (await rpc<{ people?: Person[] }>('team_for_volunteers')).people ?? [];
      const paths = list.flatMap((p) => (p.photoPath ? [p.photoPath] : []));
      const links = paths.length ? (await supabase.storage.from('team-photos').createSignedUrls(paths, 600)).data ?? [] : [];
      if (live) setPeople(list.map((p) => ({ ...p, url: links[paths.indexOf(p.photoPath ?? '')]?.signedUrl || undefined })));
    })().catch(() => { if (live) setPeople([]); });
    return () => { live = false; };
  }, [on]);
  return people;
}

/** The photo, zoomed in a little with the face in the middle, or initials when there is none or it does not load. */
function Face({ person, n }: { person: Person; n: number }) {
  const [broken, setBroken] = useState(false);
  if (person.url && !broken) {
    const { zoom, left, top } = faceFrame(person.face);
    const side = `${zoom * 100}%`;
    return <span className="tphoto"><img src={person.url} alt="" draggable={false} onError={() => setBroken(true)} style={{ width: side, height: side, left: `${-left * zoom * 100}%`, top: `${-top * zoom * 100}%` }} /></span>;
  }
  const initials = person.name.split(/\s+/).filter(Boolean).map((w) => [...w][0]);
  return <span className={`tface t${n % 4}`} aria-hidden="true">{[initials[0], initials.length > 1 ? initials.at(-1) : ''].join('')}</span>;
}

/** The public page's wall. Nothing shows until someone in a seat has a team photo. */
export function TeamWall() {
  const people = useTeamPeople(true);
  const wall = useRef<HTMLElement>(null);
  const some = !!people?.length;
  // Each row rises once, as it comes into view. team.css moves the sheet itself with the scroll.
  useEffect(() => {
    const el = wall.current;
    if (!some || !el || calm()) return;
    const items = [...el.querySelectorAll<HTMLElement>('h2,.tw-in>p,li')];
    for (const i of items) i.dataset.rise = 'wait';
    const seen = new IntersectionObserver((hits) => {
      hits.filter((h) => h.isIntersecting).forEach(({ target }, n) => {
        seen.unobserve(target);
        (target as HTMLElement).style.transitionDelay = `${Math.min(n, 7) * 45}ms`;
        (target as HTMLElement).dataset.rise = 'in';
      });
    }, { rootMargin: '0px 0px -6% 0px' });
    items.forEach((i) => seen.observe(i));
    return () => { seen.disconnect(); items.forEach((i) => { delete i.dataset.rise; }); };
  }, [some]);
  if (!people?.length) return null;
  const n = people.length;
  // Everyone is the same size. A laptop puts 7, 6 or 5 to a row, whichever leaves the last row fullest.
  const gaps = (c: number) => (c - (n % c)) % c;
  const cols = n < 5 ? n : [7, 6, 5].reduce((best, c) => (gaps(c) < gaps(best) ? c : best));
  const go = () => {
    wall.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
    wall.current?.querySelector('h2')?.focus({ preventScroll: true });
  };
  return (<>
    <button type="button" className="tw-cue" onClick={go}>Meet the team<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6" /></svg></button>
    <section ref={wall} className="teamwall" aria-labelledby="teamwall-h">
      <div className="tw-in">
        <h2 id="teamwall-h" tabIndex={-1}>Meet the team</h2>
        <p>The people behind every drive.</p>
        <ul className={n % 2 ? 'odd' : undefined} style={{ '--cols': cols } as CSSProperties}>{people.map((p, i) => (
          <li key={p.id}><Face person={p} n={i} /><span className="tw-cap"><b>{p.name}</b><small>{p.title}</small></span></li>
        ))}</ul>
      </div>
    </section>
  </>);
}

const WIDE = '(min-width:1000px) and (min-height:520px)';
/** The team to keep beside the app on a laptop, or null when there is no room or nobody to show. */
export function useBesideTeam(allowed: boolean): Person[] | 'loading' | null {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => { const m = matchMedia(WIDE); const on = () => setWide(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  const people = useTeamPeople(allowed && wide);
  if (!allowed || !wide) return null;
  return people === null ? 'loading' : people.length ? people : null;
}

export function TeamPanel({ team }: { team: Person[] | 'loading' }) {
  const [picked, setPicked] = useState<string | null>(null);
  const people = team === 'loading' ? [] : team;
  // Opens on the person volunteers need first.
  const at = Math.max(0, people.findIndex((p) => (picked ? p.id === picked : /volunteer/i.test(p.title))));
  const now = people[at];
  return (
    <aside className="teamside" aria-labelledby="teamside-h" aria-busy={team === 'loading'}>
      <h2 id="teamside-h">Meet the team</h2>
      {now && <>
        <div className="ts-now" key={now.id} aria-live="polite"><Face person={now} n={at} /><div>
          <b>{now.name}</b><small>{now.title}</small>
          {now.ask && <p><span>Ask me about</span>{now.ask}</p>}
        </div></div>
        {people.length > 1 && <div className="ts-faces">{people.map((p, i) => (
          <button key={p.id} type="button" aria-label={`${p.name}, ${p.title}`} aria-pressed={p.id === now.id} onClick={() => setPicked(p.id)}><Face person={p} n={i} /></button>
        ))}</div>}
      </>}
    </aside>
  );
}
