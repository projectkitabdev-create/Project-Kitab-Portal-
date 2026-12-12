import { useBanner } from '../lib/banner';
import '../styles/banner.css';

/**
 * The announcement strip across the top of every page (owner, 13 Dec 2026). The text scrolls in
 * an endless loop, like an escalator: two copies side by side move left by one copy's width, so
 * the join never shows. Screen readers get the text once; the moving copies are hidden from them.
 * Hover or focus pauses it; with reduced motion it stands still and wraps.
 */
export function PortalBanner() {
  const { banner } = useBanner();
  if (!banner) return null;
  return <BannerStrip text={banner.body} />;
}

export function BannerStrip({ text, preview }: { text: string; preview?: boolean }) {
  // Long text scrolls slower per pass, so every banner reads at the same speed (about 70px a second).
  const seconds = Math.max(12, Math.round(text.length * 0.42 + 8));
  return (
    <section className={`pbanner${preview ? ' pbanner--preview' : ''}`} aria-label={preview ? 'Banner preview' : 'Announcement'} tabIndex={0}>
      <span className="pbanner-tag" aria-hidden="true">Announcement</span>
      <p className="visually-hidden">{text}</p>
      <div className="pbanner-window" aria-hidden="true">
        <div className="pbanner-track" style={{ animationDuration: `${seconds}s` }}>
          {[0, 1].map((i) => (
            <span key={i} className="pbanner-run">
              {[0, 1, 2, 3].map((j) => <span key={j} className="pbanner-item">{text}</span>)}
            </span>
          ))}
        </div>
        <p className="pbanner-still">{text}</p>
      </div>
    </section>
  );
}
