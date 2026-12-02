# Project Kitab Member Portal — website (`web/`)

React + Vite single-page app, hosted free on Cloudflare Workers Static Assets, talking directly to Supabase.
All permissions are enforced by the database (RLS + `api.*` functions); the website only hides
what a member can't use.

## Design and motion system (2026-12-02)
**Look:** "the reading room after dark". Night-ink surfaces from the brand navy; Literata (a typeface drawn for
book reading) for headings; Atkinson Hyperlegible Next for everything people read and operate. Both are
self-hosted from npm (free, OFL), so the security policy is unchanged. **Kitab gold marks the one primary action
on a screen**; everything else is quieter. Every value lives in `src/styles/tokens.css`.

**Hierarchy, in order:** page title (serif, largest) → the one gold action → section headings (serif) → body →
metadata (muted, smaller). Home shows one next step; on phones it adds large tiles for each space, and on wide
screens the sidebar already lists them (so they are not repeated). Navigation is split into *Your space* and
*Organisation*.

**Motion** (`src/lib/motion.ts`, no libraries): buttons squash where they are pressed and spring back; a ripple
grows from the touch point and retracts if you slide off (the click is cancelled too); a pressed button that is
still working after 400ms shows progress; a finished action earns a paper "date slip" that flies on an arc from
where you tapped and gets stamped, with gold flecks (repeats within 8 seconds get a quiet slip only); errors stay on
the page and shake once; the sidebar's gold bookmark stretches as it moves to the current page; the mobile menu
can be dragged shut; pulling past the top or bottom of a page on a phone stretches and springs back.
Animations are 90–300ms, and `prefers-reduced-motion` turns movement off while keeping every message.

## Slice 2: workspace screens
My work (start, submit, reviewer notes) · Onboarding checklist · Volunteering (ledger, entries, review queue) ·
Department management (roster, assign, review, cancel) · Members (invite, departments, status, tier, audit) ·
Council (governance policy, appointments and revocations with Trustee sign-off, resolutions and votes).
Each screen and route appears only for members whose capabilities allow it; the database still enforces everything.

## Slice 1
- Google sign-in (Supabase Auth, PKCE).
- Automatic invitation linking on first sign-in (`api.claim_invitation`), including founding Council invitations.
- "Access not available" screen for Google accounts that are not members.
- App shell: skip link, keyboard-friendly navigation, mobile menu, sign-out that clears all in-memory data.
- Home (one next step), My profile, Inbox (newest first, paged, mark read / mark all read).

## Run it on your laptop
```powershell
cd web
```
```powershell
npm install
```
```powershell
copy .env.example .env.local
```
Edit `.env.local` in Notepad: paste your **Project URL** and **anon / publishable key** from
Supabase → Project Settings → API. Both are public by design (every visitor's browser receives them).
Never put the `service_role` / secret key here.
```powershell
npm run dev
```
Open http://localhost:5173.

## Checks
- `npm run build`: type-check and production build.
- `npm run check:ui`: builds against a FAKE backend and checks every screen at 1440px and 390px for
  contrast (WCAG AA), text ≥ 12px, 44px touch targets, no horizontal overflow, skip link first in Tab order,
  and no JavaScript errors. Screenshots go to `web/ui-check-output/`. One-time setup:
  `npm i --no-save playwright` then `npx playwright install chromium`.

## Deploy (Cloudflare Workers Static Assets, free)
The live draft is https://kitab-portal.projectkitabdev.workers.dev. From the repository root, with the `cf` CLI signed in
(`cf auth login`) and `web/.env.production.local` holding the two public Supabase values (same format as `.env.example`):
```powershell
npm run deploy
```
That builds `web/` and runs `cf deploy web/dist`. `cloudflare.config.ts` (repo root) names the Worker and turns on
single-page-app routing so deep links like `/council` work; `public/_headers` adds the security headers (including a
Content-Security-Policy that only allows this site and `*.supabase.co`). Roll back with `cf workers versions list kitab-portal`.

After the first deploy, in Supabase → Authentication → URL Configuration:
- **Site URL**: `https://kitab-portal.projectkitabdev.workers.dev`
- **Redirect URLs**: add `https://kitab-portal.projectkitabdev.workers.dev/**` and `http://localhost:5173/**`
