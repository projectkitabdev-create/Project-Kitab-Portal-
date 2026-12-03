# 002 — Reduced motion: drop movement, keep colour and fade feedback

- **Status**: DONE (2026-12-03)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03. Line numbers refer to that working tree.
- **Severity**: MEDIUM
- **Category**: Accessibility
- **Estimated scope**: 2 files, about 20 lines of CSS

## Problem

When the operating system asks for reduced motion, the tokens set every duration to zero:

```css
/* web/src/styles/tokens.css:182-186 — current */
@media (prefers-reduced-motion: reduce) {
  :root {
    --t-tap: 0ms; --t-quick: 0ms; --t-base: 0ms; --t-max: 0ms;
    --motion: 0ms linear;
  }
}
```

That removes much more than movement. Hover colour changes, the scrim fade and the `details` fade all become instant cuts, and the phone menu drawer (`web/src/styles/app.css:164-170`) jumps open and shut. Reduced motion should mean fewer and gentler animations, not none: keep opacity and colour changes, drop position, scale and rotation changes.

Movement that currently relies on these tokens:

```css
/* web/src/styles/app.css — current, movement driven by the tokens */
.btn.is-pressed { transform: scale(0.97); ... }                       /* line 67 */
a.tile.is-pressed { transform: scale(0.98); ... }                     /* line 370 */
.space-link.is-pressed { transform: scale(0.98); ... }                /* line 409 */
.nav-chevron { transition: transform var(--t-base) var(--ease-out); } /* line 228 */
details > summary::before { ... transform: rotate(-45deg); transition: transform var(--t-base) var(--ease-spring); } /* line 427-431 */
details::details-content { block-size: 0; ... transition: block-size var(--t-base) var(--ease-out), opacity var(--t-quick) var(--ease-out), content-visibility var(--t-base) allow-discrete; } /* line 433-436 */
/* phone drawer, inside @media (max-width: 899.98px), lines 164-170 */
.sidebar { transform: translateX(-104%); visibility: hidden; transition: transform var(--t-max) var(--ease-out), visibility 0s linear var(--t-max); }
.sidebar.is-open { transform: translateX(0); visibility: visible; transition: transform var(--t-max) var(--ease-out), visibility 0s; }
```

## Target

1. Tokens keep real durations under reduced motion, only shortened:

```css
/* web/src/styles/tokens.css — target */
@media (prefers-reduced-motion: reduce) {
  :root {
    /* Movement is removed per component in app.css; colour and opacity changes keep a short fade. */
    --t-base: var(--t-quick); --t-max: var(--t-quick);
  }
}
```

(`--t-tap` stays 90ms, `--t-quick` stays 160ms, and `--motion` is no longer overridden.)

2. One block at the very end of `web/src/styles/app.css` removes the movement:

```css
/* Reduced motion: no movement, but colour and opacity feedback stay ============ */
@media (prefers-reduced-motion: reduce) {
  .btn.is-pressed, a.tile.is-pressed, .space-link.is-pressed, .seal:active, .focus-play:active { transform: none; }
  .nav-chevron, details > summary::before { transition: none; }
  details::details-content { transition: opacity var(--t-quick) var(--ease-out), content-visibility var(--t-quick) allow-discrete; }
}
@media (max-width: 899.98px) and (prefers-reduced-motion: reduce) {
  /* The drawer fades in place instead of sliding. */
  .sidebar { transform: none; opacity: 0; transition: opacity var(--t-quick) var(--ease-out), visibility 0s linear var(--t-quick); }
  .sidebar.is-open { opacity: 1; transition: opacity var(--t-quick) var(--ease-out), visibility 0s; }
}
```

## Repo conventions to follow

- Tokens live in `web/src/styles/tokens.css`; components in `web/src/styles/app.css`.
- Per-component reduced-motion blocks already exist and use the same media query, for example `web/src/styles/app.css:102-104` (`.btn.is-pending::after`).
- The JS side already checks `reducedMotion()` from `web/src/lib/motion.ts` (drawer drag spring-back, badge bump, toast flight). Do not change it.

## Steps

1. In `web/src/styles/tokens.css`, replace the body of the `@media (prefers-reduced-motion: reduce)` block (lines 182-186) with the target above.
2. Append the two target blocks to the very end of `web/src/styles/app.css`. They must be last in the file so they win over the earlier rules of equal specificity.
3. Leave the existing per-component reduced-motion rules (lines 148, 378, 449, 455, 612, 675, 774, 838, 952, 1021 and 102-104) as they are.

## Boundaries

- Do NOT change any rule outside the reduced-motion media queries.
- Do NOT change markup or TypeScript.
- Do NOT add dependencies.
- If the code you find does not match the excerpts above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED`.
- **Feel check**: in DevTools > Rendering, emulate `prefers-reduced-motion: reduce`.
  - Hover a menu link: the background still fades in about 90ms (not an instant cut).
  - Press a button: it does not shrink, but its colour still responds.
  - At 390px wide, open and close the Menu: the drawer fades in place, it does not slide.
  - Open a collapsible `<details>` section (find one with `grep -rln "<details" web/src`): the content fades, the height snaps, the chevron does not rotate.
  - Turn the emulation off: all of the above slide, shrink and rotate as before.
- **Done when**: the checks above hold and `grep -n "t-tap: 0ms" web/src/styles/tokens.css` prints nothing.
