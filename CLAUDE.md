# Working agreement: Project Kitab portal, new build

## Roles
- **Claude owns the NEW build:** Supabase (Postgres, Auth, RLS) + React + Vite website (`web/`) on Cloudflare Pages (project `kitab-portal`), deployed with `npm run deploy`, which uses `wrangler` because `cf` cannot upload to Pages, + GitHub. All tools must be free; never introduce anything that needs billing or a payment card.
- **The OLD build (ChatGPT track: Google Apps Script + Firebase) is paused** (owner, 3 Dec 2026): this build is the one going forward. Its source stays outside the repo as a read-only feature reference.
- **The new build is in use by real management members** (approved by the owner). Never put real names, emails or other member data in migrations, scripts, tests, commits or chat; refer to accounts by member ID only. Tests and fixtures stay synthetic.

## Implementation guide (scaled to the change)
When files are created or changed, end with an implementation guide:
- **Large change** (a new feature, a migration, anything the owner must act on): the full five parts: files and paths; commands in order; how to verify; how to roll back; what the owner must decide or supply (no secrets in chat; use dashboards or the credential tools).
- **Small change** (a fix, a doc edit, a step or two): two or three lines saying what changed, how it was verified, and how to undo it.

## Standing approval to ship (owner, 8 Dec 2026)
To cut waiting between steps, Claude ships without asking per step once checks pass:
- Commit, push and open a PR on its own.
- When CI is green, merge the PR, then apply new migrations to the live database (`npx.cmd supabase db push --remote --yes`), then deploy (`npm.cmd run deploy` from the repo root). Do both **from the main checkout only**: worktrees lack `web/.env.production.local`.
- Report what shipped afterwards.

Still **ask first** for:
- anything that deletes or overwrites live data, or drops a table or column;
- anything that can't be undone with a new migration or a redeploy;
- anything that costs money or touches secrets, auth settings or sharing;
- changing a decision recorded in README §5, or settling one still open there.

## Specs and parallel work
- **Small features:** write a short spec in the matching `docs/departments` file and build straight away. The owner reviews the result on the live site, not the spec beforehand.
- **Large features** (a new register or module, or anything that changes who can see member data): the spec still waits for the owner's sign-off.
- Independent features can run in their own sessions and worktrees at the same time. Give each one its own migration number range. A worktree session opens a PR; merging, the live database push and the deploy happen from the main checkout.

## The old build as a reference
- The old Apps Script build is a **feature reference** only; the ChatGPT track is paused, so there are no changes to mirror and nothing to report back to it.
- New features go migration → RLS → `api.*` function → tests → frontend. Record anything that differs from the old build in `PARITY.md`.
- If the owner restarts the old track, go back to mirroring its changes and ask for the changed files.

## Build conventions (see README.md for detail)
- Schema changes only as new timestamped files in `supabase/migrations/`; never edit an applied migration.
- Users get SELECT through RLS only; every write is an `api.*` SECURITY DEFINER function with `search_path = ''`.
- Each new function or policy gets tests in `tests/` (allowed + blocked cases); `tests/run_local.sh` must pass before anything is pushed.
- Decisions D1–D11 are settled in README §5; don't change them, or decide a new one, without asking.
