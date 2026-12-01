# Project Kitab Member Portal — website (`web/`)

React + Vite single-page app, hosted free on Cloudflare Pages, talking directly to Supabase.
All permissions are enforced by the database (RLS + `api.*` functions); the website only hides
what a member can't use.

## Slice 1 (this version)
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
  `npm i -D playwright` then `npx playwright install chromium`.

## Deploy (Cloudflare Pages, free)
Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → this repository, then:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Root directory | `web` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Environment variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `NODE_VERSION` = `22` |

`public/_redirects` makes deep links work; `public/_headers` adds basic security headers.

After the first deploy, in Supabase → Authentication → URL Configuration:
- **Site URL**: your `https://<name>.pages.dev` address
- **Redirect URLs**: add `https://<name>.pages.dev/**` and `http://localhost:5173/**`
