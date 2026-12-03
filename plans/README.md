# Animation plans

Written on 2026-12-03 from an audit of the motion in `web/` (Emil Kowalski's animation principles). Each plan is self-contained: hand one file to any agent or person and they can carry it out without this conversation.

Base: commit `20d04e0` plus the uncommitted working-tree changes of 2026-12-03 (sidebar overhaul and motion removal). Commit those changes before executing the plans, so line numbers match.

| # | Plan | Severity | Status |
| --- | --- | --- | --- |
| 001 | [Make the success toast leave with ease-out](001-toast-exit-ease-out.md) | HIGH | DONE |
| 002 | [Reduced motion: drop movement, keep colour and fade feedback](002-reduced-motion-keep-feedback.md) | MEDIUM | DONE |
| 003 | [Phone menu drawer: close on a flick, use a drawer curve](003-drawer-flick-and-curve.md) | MEDIUM | TODO |
| 004 | [Fade the menu scrim out with the drawer](004-scrim-fades-with-drawer.md) | MEDIUM | TODO |
| 005 | [A new toast fades the previous one out](005-toast-replace-fades.md) | LOW | TODO |
| 006 | [Focus room: drive the glow's transform directly](006-focus-glow-direct-transform.md) | LOW | TODO |
| 007 | [Remove the hover lift on finished onboarding stamps](007-stamp-slot-hover-lift.md) | LOW | TODO |
| 008 | [Soften the Organisation group's reveal](008-organisation-group-reveal.md) | LOW | TODO (applies to the More drawer only since the 3 Dec top navigation) |

## Recommended order

1. 001 (one line, biggest feel gain).
2. 003, then 004 (004 uses the `--ease-drawer` token that 003 adds).
3. 002 (touches the same drawer rules as 003, adding a reduced-motion override; do it after 003 so the two do not conflict).
4. 005, 006, 007, 008 in any order; they are independent.

## Dependencies and overlaps

- 004 depends on 003 (token `--ease-drawer`).
- 001 and 005 both edit `web/src/lib/motion.ts` (different functions); run them one after the other, not in parallel.
- 002, 003, 004, 007 and 008 all edit `web/src/styles/app.css` (different rules); run them one after the other.

## After each plan

From `web/`: `npx tsc -b` (then delete `tsconfig.tsbuildinfo`), then `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` must end with `ALL UI CHECKS PASSED`. Set the plan's **Status** to DONE. Deploy only with the owner's approval (`npm.cmd run deploy` from the repo root).
