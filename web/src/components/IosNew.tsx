// iPhone: the round + beside the tab bar and the sheet it opens (prototype 2, 25 Dec 2026).
import { useRef, type PointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import '../styles/ios-today.css';

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const NEW = [
  { to: '/volunteering', label: 'Log hours', sub: 'Add volunteering you did', icon: svg(<><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>) },
  { to: '/leaves', label: 'Ask for leave', sub: 'Pick the days', icon: svg(<><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M4 10h16" /></>) },
  { to: '/complaints', label: 'Raise a complaint', sub: 'Tell HR in confidence', icon: svg(<path d="M5 21V4h11l-2 4 2 4H5" />) }
];

export function IosNew() {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  // The sheet follows the finger; a flick or a third of the way down closes it.
  const drag = (down: PointerEvent<HTMLDivElement>) => {
    const el = sheet.current!;
    const { clientY: y0, pointerId } = down;
    const t0 = down.timeStamp;
    let d = 0;
    const handle = down.currentTarget;
    handle.setPointerCapture(pointerId);
    const move = (e: globalThis.PointerEvent) => { d = e.clientY - y0; el.style.transform = `translateY(${d < 0 ? d * 0.15 : d}px)`; };
    const up = (e: globalThis.PointerEvent) => {
      handle.removeEventListener('pointermove', move);
      el.style.transform = '';
      if (d > el.offsetHeight / 3 || (d > 24 && d / (e.timeStamp - t0) > 0.11)) close();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
  };
  return (
    <>
      <button type="button" className="ios-plus" aria-label="New" aria-haspopup="dialog" onClick={() => sheet.current?.showModal()}>{svg(<path d="M12 5v14M5 12h14" />)}</button>
      <dialog ref={sheet} className="ios-sheet" aria-label="New" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className="ios-sheet-in">
          <div className="ios-grab" onPointerDown={drag}><span aria-hidden="true" /></div>
          <ul>{NEW.map((n) => (
            <li key={n.to}><Link className="ios-row has-icon" to={n.to} onClick={close}>
              <span className="ios-slip">{n.icon}</span>
              <span className="ios-t"><b>{n.label}</b><small>{n.sub}</small></span>
              <span className="ios-chev" aria-hidden="true" />
            </Link></li>
          ))}</ul>
          <button type="button" className="visually-hidden" onClick={close}>Close</button>
        </div>
      </dialog>
    </>
  );
}
