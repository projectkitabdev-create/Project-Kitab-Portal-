import { useEffect, useRef, type ReactNode } from 'react';
import { reducedMotion } from '../lib/motion';
import { useWide } from '../lib/useWide';

/** Records open beside the page, oldest first. A new one takes the place of the last. */
const beside: { el: HTMLDialogElement; close: () => void }[] = [];

/**
 * A modal panel on the right, so the page behind it keeps its place.
 * Escape, the close button or a click on the dimmed page closes it.
 *
 * With `beside`, a laptop shows it next to the page instead, and the page stays usable: for looking
 * at a record. Forms stay modal, so a stray click cannot replace what someone is typing.
 */
export function Drawer({ onClose, label, children, className = '', beside: wantsBeside = false }: { onClose: () => void; label: string; children: ReactNode; className?: string; beside?: boolean }) {
  const docked = useWide() && wantsBeside;
  const ref = useRef<HTMLDialogElement>(null);
  const leaving = useRef(0);
  const gone = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => () => clearTimeout(leaving.current), []);
  /** Slides the panel out, then runs the real close. Only the person's own dismissals come through
      here: a form that closes itself after saving is covered by the confirmation that follows. */
  const leave = (done: () => void) => {
    if (leaving.current) return;
    // Beside the page there is nothing to uncover, and the next click may already open another record.
    if (docked || reducedMotion()) { done(); return; }
    ref.current?.classList.add('is-leaving');
    leaving.current = window.setTimeout(() => {
      gone.current = true; done(); gone.current = false; leaving.current = 0;
      // A close the parent refused leaves the drawer open: bring it back.
      requestAnimationFrame(() => ref.current?.classList.remove('is-leaving'));
    }, 180);
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    const d = ref.current;
    // React removes the dialog before this cleanup runs, so the browser cannot hand focus back
    // itself: return it to whatever opened the drawer.
    const opener = document.activeElement as HTMLElement | null;
    if (d && !d.open) { if (docked) d.show(); else d.showModal(); }
    const entry = d && docked ? { el: d, close: () => closeRef.current() } : null;
    const onKey = (e: KeyboardEvent) => {
      // Escape belongs to whatever is on top: a modal or an open menu first.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog:modal, .menu-button[aria-expanded="true"]')) return;
      if (beside[beside.length - 1] === entry) { e.preventDefault(); leaveRef.current(() => closeRef.current()); }
    };
    if (entry) {
      beside.filter((o) => !o.el.contains(entry.el)).forEach((o) => o.close());
      beside.push(entry);
      window.addEventListener('keydown', onKey);
    }
    return () => {
      if (entry) { beside.splice(beside.indexOf(entry), 1); window.removeEventListener('keydown', onKey); }
      if (d?.open) d.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [docked]);
  return (
    <dialog ref={ref} className={`task-drawer${docked ? ' is-beside' : ''}${className ? ` ${className}` : ''}`} aria-label={label}
      onCancel={(e) => { e.preventDefault(); leave(onClose); }}
      onClick={(e) => { if (e.target === e.currentTarget) leave(onClose); }}
      onClickCapture={(e) => {
        const btn = (e.target as Element).closest<HTMLButtonElement>('.drawer-close');
        // With no slide-out to wait for, the button's own click does the closing.
        if (!btn || gone.current || docked || reducedMotion()) return;
        e.preventDefault(); e.stopPropagation();
        leave(() => btn.click());
      }}>
      <div className="task-drawer-body">{children}</div>
    </dialog>
  );
}
