# 007 — Remove the hover lift on finished onboarding stamps

- **Status**: DONE (4 Dec 2026)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03. Line numbers refer to that working tree.
- **Severity**: LOW
- **Category**: Purpose & frequency
- **Estimated scope**: 1 file, 1 line

## Problem

Finished stamp slots on the Onboarding page lift 2px on hover. The lift has no purpose. It is not gated to real hover devices, so on a phone it sticks after a tap. The same lift was already removed from unfinished slots (`.stamp-slot:hover`, line 592).

```css
/* web/src/styles/app.css:593-594 — current */
.stamp-slot.is-done { background: var(--z9); border: 2px solid var(--c); color: var(--kitab-navy); transform: rotate(-8deg); }
.stamp-slot.is-done:hover { transform: rotate(-8deg) translateY(-2px); }
```

## Target

Line 594 is deleted. The resting `rotate(-8deg)` on line 593 stays.

## Repo conventions to follow

- `web/src/styles/app.css:592` (`.stamp-slot:hover`) changes colour only. Hovers in this app change colour, never position.

## Steps

1. Delete the line `.stamp-slot.is-done:hover { transform: rotate(-8deg) translateY(-2px); }` from `web/src/styles/app.css`.

## Boundaries

- Do NOT touch line 593 or the stamp animations (`.stamp-mark.is-fresh`).
- If the code you find does not match the excerpt above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED`.
- **Feel check**: on Onboarding, hover a finished stamp: it keeps its tilt and does not move. On a phone, tap one: nothing stays lifted.
- **Done when**: `grep -n "is-done:hover" web/src/styles/app.css` prints nothing.
