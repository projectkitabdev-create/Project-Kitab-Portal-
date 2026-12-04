import type { ReactNode } from 'react';
import { Drawer } from '@base-ui/react/drawer';

/* Phones: a bottom sheet for a page's filters, built on Base UI's Drawer (swipe to dismiss,
   snap points, focus trap, Escape). It opens at half the screen and snaps to full height;
   a drag down from half, or a quick flick, closes it. Drags start from the header strip and from
   the sheet's empty space; the content scrolls on its own, and anything marked with
   data-base-ui-swipe-ignore (filter chips, the search box) never starts a drag. */

const SNAP_POINTS = [0.5, 1];

export function FilterSheet({ open, onOpenChange, trigger, title, children, footer, doneLabel }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opens the sheet; focus returns to it on close. */
  trigger: ReactNode;
  title: string;
  children: ReactNode;
  /** Extra actions at the bottom, before the main button that closes the sheet. */
  footer?: ReactNode;
  doneLabel: string;
}) {
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} snapPoints={SNAP_POINTS} defaultSnapPoint={SNAP_POINTS[0]}>
      <Drawer.Trigger className="btn btn-secondary">{trigger}</Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Backdrop className="sheet-backdrop" />
        <Drawer.Viewport className="sheet-viewport">
          <Drawer.Popup className="sheet-popup">
            <div className="sheet-drag">
              <div className="sheet-grip" aria-hidden="true" />
              <Drawer.Title className="sheet-title">{title}</Drawer.Title>
            </div>
            <Drawer.Content className="sheet-scroll">{children}</Drawer.Content>
            <div className="sheet-actions">{footer}<Drawer.Close className="btn btn-primary">{doneLabel}</Drawer.Close></div>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

