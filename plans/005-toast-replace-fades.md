# 005 — A new toast fades the previous one out instead of deleting it

- **Status**: DONE (4 Dec 2026)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03. Line numbers refer to that working tree.
- **Severity**: LOW
- **Category**: Interruptibility
- **Estimated scope**: 1 file, about 6 lines

## Problem

When a second success toast arrives while one is showing (two quick saves), the first one is removed from the DOM on the spot, even mid-flight:

```ts
// web/src/lib/motion.ts:122-124 — current
function showSlip(text: string, from: { x: number; y: number }, stamped: boolean) {
  currentToast?.remove();
  const host = fxLayer();
```

The old slip blinks out of existence. A short fade lets the eye follow the hand-over.

## Target

```ts
// web/src/lib/motion.ts — target
function showSlip(text: string, from: { x: number; y: number }, stamped: boolean) {
  const prev = currentToast;
  if (prev?.isConnected) {
    prev.style.pointerEvents = 'none';
    prev.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reducedMotion() ? 1 : 120, easing: EASE_OUT, fill: 'forwards' })
      .finished.then(() => prev.remove()).catch(() => prev.remove());
  }
  const host = fxLayer();
```

Opacity only (no movement), 120ms, the repo's `EASE_OUT` (`cubic-bezier(0.22, 1, 0.36, 1)`, defined at `web/src/lib/motion.ts:18`).

## Repo conventions to follow

- WAAPI with `.finished.then(remove).catch(remove)` is the pattern used throughout this file; for example `leave()` at lines 145-150 and `burst()`.

## Steps

1. In `web/src/lib/motion.ts`, replace the single line `  currentToast?.remove();` (line 123) with the five target lines that start at `const prev = currentToast;`.

## Boundaries

- Do NOT change the new toast's entrance, its timers, or `leave()`. The old toast's own `leave()` may still fire later; it returns early once the element is disconnected, so no extra guard is needed.
- Do NOT add dependencies.
- If the code you find does not match the excerpt above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx tsc -b` exits 0 (then delete `web/tsconfig.tsbuildinfo`); `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED`.
- **Feel check**: trigger two successes within a second (for example, tick two steps quickly on a task).
  - The first slip fades out while the second flies in; nothing blinks.
  - At 10% playback in DevTools > Animations, the two never look like a hard cut.
  - Only one slip remains in the DOM after about 150ms (Elements panel, inside `.fx-layer`).
- **Done when**: the checks above hold.
