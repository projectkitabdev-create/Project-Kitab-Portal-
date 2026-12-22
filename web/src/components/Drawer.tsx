import { useEffect, useRef, type ReactNode } from 'react';
import { reducedMotion } from '../lib/motion';

/**
 * A modal panel on the right, so the page behind it keeps its place.
 * Escape, the close button or a click on the dimmed page closes it.
 */
export function Drawer({ onClose, label, children, className = '' }: { onClose: () => void; label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const leaving = useRef(0);
  const gone = useRef(false);
  useEffect(() => () => clearTimeout(leaving.current), []);
  /** Slides the panel out, then runs the real close. Only the person's own dismissals come through
      here: a form that closes itself after saving is covered by the confirmation that follows. */
  const leave = (done: () => void) => {
    if (leaving.current) return;
    if (reducedMotion()) { done(); return; }
    ref.current?.classList.add('is-leaving');
    leaving.current = window.setTimeout(() => {
      gone.current = true; done(); gone.current = false; leaving.current = 0;
      // A close the parent refused leaves the drawer open: bring it back.
      requestAnimationFrame(() => ref.current?.classList.remove('is-leaving'));
    }, 180);
  };
  useEffect(() => {
    const d = ref.current;
    // React removes the dialog before this cleanup runs, so the browser cannot hand focus back
    // itself: return it to whatever opened the drawer.
    const opener = document.activeElement as HTMLElement | null;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} className={`task-drawer${className ? ` ${className}` : ''}`} aria-label={label}
      onCancel={(e) => { e.preventDefault(); leave(onClose); }}
      onClick={(e) => { if (e.target === e.currentTarget) leave(onClose); }}
      onClickCapture={(e) => {
        const btn = (e.target as Element).closest<HTMLButtonElement>('.drawer-close');
        if (!btn || gone.current) return;
        e.preventDefault(); e.stopPropagation();
        leave(() => btn.click());
      }}>
      <div className="task-drawer-body">{children}</div>
    </dialog>
  );
}
