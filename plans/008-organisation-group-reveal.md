# 008 — Soften the Organisation group's reveal in the sidebar

- **Status**: DONE (4 Dec 2026)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03. Line numbers refer to that working tree.
- **Severity**: LOW (missed opportunity: additive, not corrective)
- **Category**: Missed opportunities
- **Estimated scope**: 1 file, about 6 lines of CSS

## Problem

The sidebar's Organisation group folds away behind a toggle. When the member opens it, its links appear all at once, while the chevron rotates over 240ms. The jump from nothing to 8 links is the one jarring change left in the sidebar. The toggle is used occasionally, not constantly, so a short entrance is within budget.

```tsx
// web/src/components/AppShell.tsx:197-198 — current (the list mounts when opened)
                {open && (
                  <ul className="nav-list" id={`nav-list-${g}`} aria-labelledby={`nav-${g}`}>
```

```css
/* web/src/styles/app.css:228-229 — current */
.nav-chevron { transition: transform var(--t-base) var(--ease-out); }
.nav-group-toggle[aria-expanded="true"] .nav-chevron { transform: rotate(180deg); }
```

## Target

An entrance only: opacity 0 to 1 and a 4px drop, 160ms (`--t-quick`), ease-out, using `@starting-style` so no JS is needed. Closing stays instant (closing is a "put away" action; nothing needs explaining). Under reduced motion it fades without moving.

```css
/* web/src/styles/app.css — target, add directly after line 229 */
.nav-group-organisation .nav-list { transition: opacity var(--t-quick) var(--ease-out), transform var(--t-quick) var(--ease-out); }
@starting-style { .nav-group-organisation .nav-list { opacity: 0; transform: translateY(-4px); } }
@media (prefers-reduced-motion: reduce) {
  .nav-group-organisation .nav-list { transition: opacity var(--t-quick) var(--ease-out); }
  @starting-style { .nav-group-organisation .nav-list { opacity: 0; transform: none; } }
}
```

`--t-quick` is 160ms and `--ease-out` is `cubic-bezier(0.22, 1, 0.36, 1)` (`web/src/styles/tokens.css:165,168`).

## Repo conventions to follow

- `@starting-style` entrances are already used for the scrim: `web/src/styles/app.css:176`.
- The group wrapper has the class `nav-group-organisation` (`AppShell.tsx:188`: `className={`nav-group nav-group-${g}`}`).

## Steps

1. Add the target CSS to `web/src/styles/app.css` directly after the `.nav-group-toggle[aria-expanded="true"] .nav-chevron` rule.

## Boundaries

- Do NOT change the markup, the toggle logic, or the other groups.
- Do NOT animate height (the group is last in the menu; nothing below it moves except the footer, which is pinned to the bottom).
- If the code you find does not match the excerpts above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED` (the `nav` scenario opens Organisation).
- **Feel check**: at 1440px wide, sign in as a member who has organisation pages, then click Organisation.
  - The links fade in and settle 4px down, together with the chevron turn.
  - Clicking it shut hides them at once.
  - With "Hide menu" (icon rail) on, nothing fades on every page load beyond a single 160ms settle.
  - With `prefers-reduced-motion: reduce` emulated, the links fade without moving.
- **Done when**: the checks above hold.
