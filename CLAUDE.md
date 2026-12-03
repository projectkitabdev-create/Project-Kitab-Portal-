# Working agreement: Project Kitab IT AM, new build

## Roles
- **Claude owns the NEW build:** Supabase (Postgres, Auth, RLS) + React + Vite website (`web/`) on Cloudflare Workers Static Assets, deployed with the `cf` CLI (`npm run deploy`) + GitHub. (Workers chosen over Pages on 2026-12-01: Cloudflare's current recommendation for new static sites; still free.) All tools must be free; never introduce anything that needs billing or a payment card.
- **The OLD build (ChatGPT track: Google Apps Script + Firebase) is paused** (owner, 3 Dec 2026): this build is the one going forward. Its source stays outside the repo as a read-only feature reference.
- **Neither build is live.** No production data or real users exist yet. Never use real member data; synthetic data only.

## Standing rule for every reply in this project
Every time files are created or changed, end with an **implementation guide**:
1. Which files to put where (exact repo path).
2. The exact commands or console clicks to apply them, in order.
3. How to verify it worked (a test command or a visible check).
4. How to roll back.
5. Anything the owner must decide or supply (no secrets in chat; use dashboards or the credential tools).

## The old build as a reference
- The old Apps Script build is a **feature reference** only; the ChatGPT track is paused, so there are no changes to mirror and nothing to report back to it.
- New features go migration → RLS → `api.*` function → tests → frontend. Record anything that differs from the old build in `PARITY.md`.
- If the owner restarts the old track, go back to mirroring its changes and ask for the changed files.

## Build conventions (see README.md for detail)
- Schema changes only as new timestamped files in `supabase/migrations/`; never edit an applied migration.
- Users get SELECT through RLS only; every write is an `api.*` SECURITY DEFINER function with `search_path = ''`.
- Each new function or policy gets tests in `tests/` (allowed + blocked cases); `tests/run_local.sh` must pass before anything is pushed.
- Open decisions D1–D7 are in README §5; don't silently decide them.
