import { useEffect, useRef, type ReactNode } from 'react';
import { reducedMotion, rubber, springBack } from '../lib/motion';

/**
 * A modal panel, so the page behind it keeps its place. By default it sits on the right;
 * `side="bottom"` makes it a sheet that rises from the bottom edge (phones), which can also be
 * dragged down to close.
 * Escape, the close button or a click on the dimmed page closes it.
 */
export function Drawer({ onClose, label, children, side = 'right' }: {
  onClose: () => void; label: string; children: ReactNode; side?: 'right' | 'bottom';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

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

  // Sheet: drag it down to close. A long drag (past 30% of its height) or a quick flick closes it;
  // anything shorter springs back. Pulling it up rubber-bands. The content keeps its own scrolling
  // (touch-action: pan-y), so the drag starts from the handle strip along the top edge.
  useEffect(() => {
    const el = ref.current;
    if (side !== 'bottom' || !el) return;
    let startY = 0; let dy = 0; let startAt = 0; let dragging = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      if ((e.target as HTMLElement).closest('input, select, textarea, button, a')) return;
      if ((bodyRef.current?.scrollTop ?? 0) > 0) return;
      startY = e.clientY; dy = 0; startAt = performance.now(); dragging = true;
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      dy = e.clientY - startY;
      if (Math.abs(dy) < 8) return;
      el.classList.add('is-dragging');
      el.style.transform = `translateY(${dy > 0 ? dy : rubber(dy, 24)}px)`;
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      const height = el.getBoundingClientRect().height;
      const flick = dy > 8 && dy / Math.max(1, performance.now() - startAt) > 0.11;
      if (dy > height * 0.3 || flick) {
        const from = el.style.transform;
        if (reducedMotion()) { closeRef.current(); return; }
        el.animate([{ transform: from }, { transform: 'translateY(100%)' }], { duration: 200, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' })
          .finished.then(() => closeRef.current()).catch(() => closeRef.current());
        return;
      }
      if (Math.abs(dy) >= 8) springBack(el, `translateY(${dy > 0 ? dy : rubber(dy, 24)}px)`);
      else el.style.transform = '';
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [side]);

  return (
    <dialog ref={ref} className={`task-drawer${side === 'bottom' ? ' is-sheet' : ''}`} aria-label={label}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {side === 'bottom' && <div className="sheet-handle" aria-hidden="true" />}
      <div ref={bodyRef} className="task-drawer-body">{children}</div>
    </dialog>
  );
}
