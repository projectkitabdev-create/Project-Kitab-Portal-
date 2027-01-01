import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { reducedMotion } from '../lib/motion';
import { newsDate, RELEASES, type NewsItem, type Release } from '../lib/whatsNew';
import '../styles/whats-new.css';

/** How many pieces each small picture is made of (drawn in styles/whats-new.css). */
const PARTS: Record<NewsItem['pic'], number> = { certificate: 5, today: 5, glide: 5, light: 5 };

/** The pop-up itself: a panel in the middle of a laptop, a sheet from the bottom of a phone. */
export function WhatsNew({ news, items, onClose }: { news: Release[]; items: NewsItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [past, setPast] = useState(false);
  const [turned, setTurned] = useState(false);
  const leaving = useRef(0);
  const navigate = useNavigate();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { clearTimeout(leaving.current); leaving.current = 0; if (d?.open) d.close(); };
  }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [past]);

  const close = () => {
    if (leaving.current) return;
    if (reducedMotion()) { onClose(); return; }
    ref.current?.classList.add('is-leaving');
    leaving.current = window.setTimeout(onClose, 240);
  };
  const fixed = news.map((r) => r.fixed).filter(Boolean).join(' ');
  const earlier = RELEASES.filter((r) => !news.includes(r));
  return (
    <dialog ref={ref} className="wn" aria-labelledby="wn-title"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="wn-body">
        <div className="wn-scroll" key={past ? 'past' : 'new'}>
          <h2 id="wn-title" ref={heading} tabIndex={-1}>{past ? 'Earlier updates' : 'What’s new'}</h2>
          {past ? (
            <ul className="wn-past">{earlier.map((r) => <li key={r.id}><h3>{newsDate(r.id)}</h3><p>{r.short}</p></li>)}</ul>
          ) : (
            <>
              <p className="wn-when">{newsDate(news[0].id)}</p>
              <ul className={`wn-rows${turned ? '' : ' is-playing'}`}>
                {items.map((i) => (
                  <li key={i.title}>
                    <div className={`wn-pic is-${i.pic}`} aria-hidden="true">{Array.from({ length: PARTS[i.pic] }, (_, k) => <i key={k} />)}</div>
                    <div>
                      <h3>{i.title}</h3><p>{i.text}</p>
                      {i.link && <button type="button" className="wn-go" onClick={() => { navigate(i.link!.to); close(); }}>{i.link.label}</button>}
                    </div>
                  </li>
                ))}
              </ul>
              {fixed && <p className="wn-fixed"><strong>Also fixed:</strong> {fixed}</p>}
            </>
          )}
        </div>
        <div className="wn-foot">
          <button type="button" className="btn btn-primary" onClick={close}>Continue</button>
          {earlier.length > 0 && <button type="button" className="btn btn-text" onClick={() => { setTurned(true); setPast(!past); }}>{past ? 'Back to this update' : 'Earlier updates'}</button>}
        </div>
      </div>
    </dialog>
  );
}
