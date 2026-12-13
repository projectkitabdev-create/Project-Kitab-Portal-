import type { CSSProperties } from 'react';
import { initials, memberHue } from '../lib/colours';

/** A member's round avatar: their photo if they show it to everyone, otherwise their initials on
    their own colour (Messages, 13 Dec 2026). Decorative: the name is always written beside it. */
export function MemberAvatar({ memberId, name, photo, size = 36 }: { memberId: string; name: string; photo?: string; size?: number }) {
  const style = { '--h': memberHue(memberId || name), width: size, height: size, fontSize: Math.round(size * 0.38) } as CSSProperties;
  return (
    <span className={`member-av hue${photo ? ' has-photo' : ''}`} style={style} aria-hidden="true">
      {photo ? <img src={photo} alt="" loading="lazy" decoding="async" width={size} height={size} /> : initials(name)}
    </span>
  );
}
