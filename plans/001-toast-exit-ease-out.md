# 001 — Make the success toast leave with ease-out

- **Status**: DONE (2026-12-03)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03 (sidebar overhaul and motion removal). Line numbers refer to that working tree.
- **Severity**: HIGH
- **Category**: Easing & duration
- **Estimated scope**: 2 files, 2 lines

## Problem

Every successful save shows a "date slip" toast (`celebrate()` in `web/src/lib/motion.ts`). It leaves with an ease-in curve, which starts slow: the exit hangs for a beat before it moves, at exactly the moment the person is watching it. Ease-in on UI is always wrong.

```ts
// web/src/lib/motion.ts:145-150 — current
  const leave = () => {
    if (!flyX.isConnected) return;
    const a = flyX.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(12px) scale(0.96)' }],
      { duration: reducedMotion() ? 1 : 200, easing: EASE_IN, fill: 'forwards' });
    a.finished.then(() => flyX.remove()).catch(() => flyX.remove());
  };
```

The CSS token `--ease-in` is defined but used nowhere, which invites future misuse:

```css
/* web/src/styles/tokens.css:169 — current */
  --ease-in: cubic-bezier(0.55, 0, 1, 0.45);
```

## Target

```ts
// web/src/lib/motion.ts — target
      { duration: reducedMotion() ? 1 : 180, easing: EASE_OUT, fill: 'forwards' });
```

`EASE_OUT` is already defined at `web/src/lib/motion.ts:18` as `'cubic-bezier(0.22, 1, 0.36, 1)'` (the repo's strong ease-out; it matches the `--ease-out` token in `tokens.css:168`). The `--ease-in` line in `tokens.css` is deleted.

## Repo conventions to follow

- JS animations use the string constants at `web/src/lib/motion.ts:17-20`, which mirror the CSS tokens in `web/src/styles/tokens.css:168-173`.
- Exemplar of a correct exit in this file: the burst flecks at the end of `burst()` use `easing: EASE_OUT`.

## Steps

1. In `web/src/lib/motion.ts`, inside `leave` (around line 148), change `duration: reducedMotion() ? 1 : 200, easing: EASE_IN` to `duration: reducedMotion() ? 1 : 180, easing: EASE_OUT`. Change nothing else in that call.
2. Do NOT delete the `EASE_IN` constant at line 19: the stamp "slam" further down (`stamp.animate(... easing: EASE_IN ...)`, around line 207) still uses it on purpose (a falling stamp accelerates).
3. In `web/src/styles/tokens.css`, delete the whole line `  --ease-in: cubic-bezier(0.55, 0, 1, 0.45);` (line 169). First run `grep -rn "var(--ease-in)" web/src`; it must print nothing. If it prints anything, STOP and report.

## Boundaries

- Do NOT touch the toast's entrance (flight, squash, stamp) or its timers (3600 / 2600 / 2400 ms).
- Do NOT touch `--ease-in-out`.
- Do NOT add dependencies.
- If the code you find does not match the excerpts above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx tsc -b` exits 0 (then delete `web/tsconfig.tsbuildinfo`). `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED` (needs Playwright: `npm i --no-save playwright`).
- **Feel check**: run the app (`npm run dev` in `web/`), sign in with synthetic test data, save something that shows the date slip (for example, mark a task step done), then wait for it to leave, or tap it.
  - The slip starts moving and fading the instant it leaves, with no pause.
  - In DevTools > Animations, set playback to 10%: the exit curve is steep at the start and flat at the end.
  - With `prefers-reduced-motion: reduce` emulated (Rendering panel), the slip disappears at once (1ms), as before.
- **Done when**: `grep -n "EASE_IN, fill: 'forwards'" web/src/lib/motion.ts` prints nothing and `grep -n -- "--ease-in:" web/src/styles/tokens.css` prints nothing.
