import type { CSSProperties } from 'react';
import { initials, memberHue } from '../../lib/colours';
import { monthYear } from '../../lib/team';

export type Person = {
  memberId: string; name: string; title: string; photoPath: string | null;
  ask?: string | null; about?: string | null; since?: string | null;
};

/** A team member's face: their team photo, or their initials on their own colour. Decorative. */
export function TeamFace({ person, url, size = 52, shape = 'round' }: { person: Pick<Person, 'memberId' | 'name'>; url?: string; size?: number; shape?: 'round' | 'portrait' }) {
  const style = { '--h': memberHue(person.memberId || person.name), '--s': `${size}px` } as CSSProperties;
  return (
    <span className={`tm-av hue${url ? ' has-photo' : ''}${shape === 'portrait' ? ' is-portrait' : ''}`} style={style} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} decoding="async" /> : initials(person.name)}
    </span>
  );
}

/** The full card: the tour shows one per person, and a tile on the page opens into one. */
export function TeamCard({ person, url, isNew = false, headingId }: { person: Person; url?: string; isNew?: boolean; headingId?: string }) {
  const since = monthYear(person.since);
  return (
    <article className="tm-card" aria-labelledby={headingId}>
      {isNew && <span className="tm-new">New</span>}
      <div className="tm-card-top">
        <span className="tm-portrait">
          <TeamFace person={person} url={url} size={184} shape="portrait" />
          {!url && <small className="tm-nophoto">No photo yet</small>}
        </span>
        <div>
          <h2 className="tm-name" id={headingId}>{person.name}</h2>
          <p className="tm-role">{person.title}</p>
        </div>
      </div>
      {(person.ask || person.about) && (
        <div className="tm-facts">
          {person.ask && <div className="tm-fact"><p className="tm-k">Ask me about</p><p>{person.ask}</p></div>}
          {person.about && <div className="tm-fact"><p className="tm-k">Something about me</p><p>{person.about}</p></div>}
        </div>
      )}
      {since && <p className="tm-k tm-since">On the team since {since}</p>}
    </article>
  );
}
