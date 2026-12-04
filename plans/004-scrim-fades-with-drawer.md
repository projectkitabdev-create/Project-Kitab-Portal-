# 004 — Fade the menu scrim out with the drawer

- **Status**: DONE (4 Dec 2026)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03. Line numbers refer to that working tree.
- **Severity**: MEDIUM
- **Category**: Interruptibility
- **Estimated scope**: 2 files, about 8 lines
- **Depends on**: 003 (uses the `--ease-drawer` token). If 003 is not done, use `var(--ease-out)` instead.

## Problem

On phones, the dimmed scrim behind the open menu is mounted only while the menu is open. On close it is unmounted at once, so the dim cuts off instantly while the drawer still takes 300ms to slide away.

```tsx
// web/src/components/AppShell.tsx:167 — current
      {menuOpen && <button type="button" className="scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
```

```css
/* web/src/styles/app.css:172-176 — current */
.scrim {
  position: fixed; inset: 0; background: rgba(2, 6, 14, 0.66); z-index: 40; border: 0; padding: 0;
  backdrop-filter: blur(2px); transition: opacity var(--t-base) var(--ease-out);
}
@starting-style { .scrim { opacity: 0; } }
```

## Target

The scrim is always in the DOM. A class shows it. `visibility` keeps it unclickable and out of the tab order while closed, and its fade matches the drawer (300ms, drawer curve).

```tsx
// web/src/components/AppShell.tsx — target
      <button type="button" className={`scrim${menuOpen ? ' is-open' : ''}`} aria-label="Close menu" aria-hidden={!menuOpen}
        tabIndex={menuOpen ? 0 : -1} onClick={() => setMenuOpen(false)} />
```

```css
/* web/src/styles/app.css — target, replaces lines 172-176 */
.scrim {
  position: fixed; inset: 0; background: rgba(2, 6, 14, 0.66); z-index: 40; border: 0; padding: 0;
  backdrop-filter: blur(2px); opacity: 0; visibility: hidden;
  transition: opacity var(--t-max) var(--ease-drawer), visibility 0s linear var(--t-max);
}
.scrim.is-open { opacity: 1; visibility: visible; transition: opacity var(--t-max) var(--ease-drawer), visibility 0s; }
@media (min-width: 900px) { .scrim { display: none; } }
```

## Repo conventions to follow

- The drawer itself already uses this exact pattern (opacity or transform plus a delayed `visibility`): `web/src/styles/app.css:164-169`. Imitate it.

## Steps

1. `web/src/components/AppShell.tsx` line 167: replace the conditional scrim with the target `<button>` above.
2. `web/src/styles/app.css` lines 172-176: replace the `.scrim` rule and the `@starting-style` line with the target CSS.

## Boundaries

- Do NOT change the drawer, its drag code, or the Escape handler.
- Do NOT add dependencies.
- If the code you find does not match the excerpts above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx tsc -b` exits 0 (then delete `web/tsconfig.tsbuildinfo`); `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED`.
- **Feel check** at 390px wide:
  - Open the Menu: the dim fades in with the drawer.
  - Close it by tapping the dim, pressing Escape, or dragging: the dim fades out together with the drawer, never cutting off first.
  - With the menu closed, Tab through the page: focus never lands on an invisible "Close menu" button.
  - At 1440px wide, there is no scrim at any time.
- **Done when**: the checks above hold.
