import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A modal panel on the right, so the page behind it keeps its place.
 * Escape, the close button or a click on the dimmed page closes it.
 */
export function Drawer({ onClose, label, children, className = '' }: { onClose: () => void; label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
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
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="task-drawer-body">{children}</div>
    </dialog>
  );
}
