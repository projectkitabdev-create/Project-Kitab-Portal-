# Working agreement: Project Kitab IT AM, new build

## Roles
- **Claude owns the NEW build:** Supabase (Postgres, Auth, RLS) + React + Vite website (`web/`) on Cloudflare Workers Static Assets, deployed with the `cf` CLI (`npm run deploy`) + GitHub. (Workers chosen over Pages on 2026-12-01: Cloudflare's current recommendation for new static sites; still free.) All tools must be free; never introduce anything that needs billing or a payment card.
- **The owner continues the OLD build with ChatGPT:** Google Apps Script + Firebase (Auth + Firestore). It is a parallel, separate track.
- **Neither build is live.** No production data or real users exist yet. Never use real member data; synthetic data only.

## Standing rule for every reply in this project
Every time files are created or changed, end with an **implementation guide**:
1. Which files to put where (exact repo path).
2. The exact commands or console clicks to apply them, in order.
3. How to verify it worked (a test command or a visible check).
4. How to roll back.
5. Anything the owner must decide or supply (no secrets in chat; use dashboards or the credential tools).

## Keeping the two builds aligned
- The old Apps Script build is the **feature reference**; the new build must reach parity, then improve.
- When the owner reports a change from the ChatGPT/Apps Script track (new field, rule, screen or workflow), mirror it here: migration → RLS → `api.*` function → tests → frontend, and record it in `PARITY.md`.
- Never assume the old build's latest state; ask for the changed file or a description.

## Build conventions (see README.md for detail)
- Schema changes only as new timestamped files in `supabase/migrations/`; never edit an applied migration.
- Users get SELECT through RLS only; every write is an `api.*` SECURITY DEFINER function with `search_path = ''`.
- Each new function or policy gets tests in `tests/` (allowed + blocked cases); `tests/run_local.sh` must pass before anything is pushed.
- Open decisions D1–D7 are in README §5; don't silently decide them.
