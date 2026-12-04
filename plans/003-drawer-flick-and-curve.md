# 003 — Phone menu drawer: close on a flick, use a drawer curve

- **Status**: DONE (4 Dec 2026)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03. Line numbers refer to that working tree.
- **Severity**: MEDIUM
- **Category**: Interruptibility
- **Estimated scope**: 3 files, about 10 lines

## Problem

Below 900px the sidebar is a drawer the member can drag shut. It closes only when dragged past 30% of its width. A quick, short flick to the left (the natural gesture) springs back open, which feels broken.

```tsx
// web/src/components/AppShell.tsx:112-136 — current
  // Drag the drawer shut (follows the finger); dragging further open rubber-bands.
  useEffect(() => {
    const el = sidebarRef.current;
    if (!el || !menuOpen) return;
    let startX = 0; let dx = 0; let dragging = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      startX = e.clientX; dx = 0; dragging = true;
    };
    ...
    const up = () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      const width = el.getBoundingClientRect().width;
      if (dx < -width * 0.3) { el.style.transform = ''; setMenuOpen(false); return; }
      if (Math.abs(dx) >= 8) springBack(el, `translateX(${dx < 0 ? dx : rubber(dx, 40)}px)`);
      else el.style.transform = '';
    };
```

The drawer also slides on the general UI ease-out instead of a drawer curve:

```css
/* web/src/styles/app.css:167 and :169 — current */
    transition: transform var(--t-max) var(--ease-out), visibility 0s linear var(--t-max);
  .sidebar.is-open { transform: translateX(0); visibility: visible; transition: transform var(--t-max) var(--ease-out), visibility 0s; }
```

## Target

- Dismiss when dragged past 30% of the width OR when the leftward speed is above 0.11 px/ms (`Math.abs(dx) / elapsedMs > 0.11`).
- The drawer uses the iOS-like drawer curve `cubic-bezier(0.32, 0.72, 0, 1)` at the existing 300ms (`--t-max`).

```css
/* web/src/styles/tokens.css — add after --ease-in-out (line 170) */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
```

```css
/* web/src/styles/app.css — target, lines 167 and 169 */
    transition: transform var(--t-max) var(--ease-drawer), visibility 0s linear var(--t-max);
  .sidebar.is-open { transform: translateX(0); visibility: visible; transition: transform var(--t-max) var(--ease-drawer), visibility 0s; }
```

```tsx
// web/src/components/AppShell.tsx — target (only the changed lines)
    let startX = 0; let dx = 0; let dragging = false; let startAt = 0;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      startX = e.clientX; dx = 0; dragging = true; startAt = performance.now();
    };
    ...
      const width = el.getBoundingClientRect().width;
      const flick = dx < -8 && Math.abs(dx) / Math.max(1, performance.now() - startAt) > 0.11;
      if (dx < -width * 0.3 || flick) { el.style.transform = ''; setMenuOpen(false); return; }
```

## Repo conventions to follow

- Curves are tokens in `web/src/styles/tokens.css:168-173` (`--ease-out`, `--ease-in-out`, `--ease-spring`). Add `--ease-drawer` next to them in the same style.
- The drag code already uses `rubber()` and `springBack()` from `web/src/lib/motion.ts`; keep using them.

## Steps

1. `web/src/styles/tokens.css`: add `  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);` on a new line directly after the `--ease-in-out` line.
2. `web/src/styles/app.css` line 167: replace `var(--ease-out)` with `var(--ease-drawer)` in the `transform` part only.
3. `web/src/styles/app.css` line 169: same replacement.
4. `web/src/components/AppShell.tsx`: in the drawer-drag `useEffect`, add `let startAt = 0;` to the `let` line, set `startAt = performance.now();` in `down`, and replace the `if (dx < -width * 0.3) {...}` line with the two target lines above.

## Boundaries

- Do NOT change the rubber-band limit (40), the 8px dead zone, or `springBack`.
- Do NOT change the desktop sidebar (≥900px) or the rail mode.
- Do NOT add dependencies.
- If the code you find does not match the excerpts above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx tsc -b` exits 0 (then delete `web/tsconfig.tsbuildinfo`); `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED`.
- **Feel check** on a real phone (gesture feel cannot be judged in an emulator):
  - Open the Menu, then flick left quickly by about 40px: the drawer closes.
  - Drag slowly left by about 40px and let go: it springs back open.
  - Drag past a third of its width slowly: it closes.
  - The slide starts fast and settles softly. In DevTools > Animations at 10%, the curve has no visible slow start.
- **Done when**: the four gestures above behave as described.
