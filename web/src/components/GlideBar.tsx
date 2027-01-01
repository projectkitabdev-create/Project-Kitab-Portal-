import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Glide, type GlideOptions } from '../lib/glide';

/** A navigation bar whose marker can be tapped, dragged and flicked from page to page (lib/glide.ts). */
export function GlideBar({ className, label, children, ...o }: GlideOptions & { className: string; label: string; children: ReactNode }) {
  const root = useRef<HTMLElement>(null), row = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const glide = useRef<Glide | null>(null);
  const { items, axis, swell, round, glass, buzz } = o;
  useLayoutEffect(() => {
    glide.current = new Glide(root.current!, row.current!, layer.current!, { items, axis, swell, round, glass, buzz });
    return () => { glide.current?.end(); glide.current = null; };
  }, [items, axis, swell, round, glass, buzz]);
  // After every render, and after the links themselves have marked the current page.
  useEffect(() => { glide.current?.sync(); });
  return (
    <nav ref={root} className={`${className} glide`} aria-label={label}>
      <div ref={row} className="glide-row">{children}</div>
      <div className="glide-over" aria-hidden="true" inert><div ref={layer} className="glide-row glide-on" /></div>
    </nav>
  );
}
