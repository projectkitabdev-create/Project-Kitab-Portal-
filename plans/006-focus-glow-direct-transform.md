# 006 — Focus room: drive the glow's transform directly

- **Status**: DONE (4 Dec 2026)
- **Commit**: 20d04e0 plus uncommitted working-tree changes of 2026-12-03. Line numbers refer to that working tree.
- **Severity**: LOW
- **Category**: Performance
- **Estimated scope**: 2 files, about 6 lines

## Problem

In the Focus room, an animation-frame loop sets a CSS variable on the dial's container every frame, and a child reads it. Changing a custom property on a parent makes the browser recalculate style for every element inside the dial, every frame. A 90ms transition also runs on a value the loop already updates each frame, which adds work without changing the look.

```tsx
// web/src/pages/Focus.tsx:60 — current
  const dialRef = useRef<HTMLDivElement>(null);
// web/src/pages/Focus.tsx:134-135 — current (inside frame())
      const amp = music.level();
      dialRef.current?.style.setProperty('--amp', String(1 + amp * 0.35));
// web/src/pages/Focus.tsx:195-196 — current
          <div ref={dialRef} className="dial">
            <div className="dial-glow" />
```

```css
/* web/src/styles/app.css:796-797 — current */
.dial-glow { position: absolute; inset: 12%; border-radius: 50%; background: radial-gradient(circle, rgba(233, 237, 243, 0.1), transparent 70%);
  filter: blur(18px); transform: scale(var(--amp, 1)); transition: transform 90ms linear; }
```

## Target

```tsx
// web/src/pages/Focus.tsx — target
  const glowRef = useRef<HTMLDivElement>(null);
      glowRef.current?.style.setProperty('transform', `scale(${(1 + amp * 0.35).toFixed(3)})`);
          <div className="dial">
            <div ref={glowRef} className="dial-glow" />
```

```css
/* web/src/styles/app.css — target */
.dial-glow { position: absolute; inset: 12%; border-radius: 50%; background: radial-gradient(circle, rgba(233, 237, 243, 0.1), transparent 70%);
  filter: blur(18px); will-change: transform; }
```

## Repo conventions to follow

- The task wheel already writes `transform` directly on each element from a frame loop: `web/src/pages/Work.tsx` (`c.style.transform = ...` inside `update`). Imitate it.

## Steps

1. `web/src/pages/Focus.tsx` line 60: rename `dialRef` to `glowRef`. Run `grep -n "dialRef" web/src/pages/Focus.tsx` first: it must list only lines 60, 135 and 195. If there are more, STOP and report.
2. Line 135: replace the `setProperty('--amp', ...)` call with the target line.
3. Lines 195-196: remove `ref={dialRef}` from `.dial` and add `ref={glowRef}` to `.dial-glow`.
4. `web/src/styles/app.css` lines 796-797: replace `transform: scale(var(--amp, 1)); transition: transform 90ms linear;` with `will-change: transform;`.
5. `web/src/styles/app.css` line 838: in `@media (prefers-reduced-motion: reduce) { .dial-glow, .dial-value, .focus-play { transition: none; } ... }`, remove `.dial-glow, ` from the selector list (it no longer has a transition). The frame loop already stops under reduced motion (`Focus.tsx:166`).

## Boundaries

- Do NOT change the canvas drawing, the moods, the music code or the timer dial (`.dial-value`).
- Do NOT add dependencies.
- If the code you find does not match the excerpts above, STOP and report instead of improvising.

## Verification

- **Mechanical** (from `web/`): `npx tsc -b` exits 0 (then delete `web/tsconfig.tsbuildinfo`); `npx vite build --mode uicheck --outDir dist-uicheck && node scripts/ui-check.mjs` ends with `ALL UI CHECKS PASSED` (the focus scenario checks the dial time).
- **Feel check**: open Focus, start a session with music on.
  - The glow still breathes with the music, without visible stepping.
  - DevTools > Performance, record 5 seconds: "Recalculate style" per frame covers 1 element, not the whole dial.
- **Done when**: `grep -n "\-\-amp" web/src` prints nothing and the checks above hold.
