# Project Kitab Portal: Postgres / Supabase draft

**Status:** in use by the management team. Real management members are signed in on the free Supabase project
(Mumbai), with the website on Cloudflare. Tests and fixtures stay synthetic. All 39 migrations and the seed apply cleanly, and
**1064/1064 permission and workflow checks pass** (`tests/run_local.sh`; `npm test` on Windows; GitHub Actions on every push).

## 1. What's in this folder

| Path | Contents |
|---|---|
| `supabase/migrations/…0100_foundation.sql` | Schemas, capability/role catalogues, divisions, departments, members, department membership, role assignments, invitations, append-only audit log, permission helper functions |
| `supabase/migrations/…0200_modules.sql` | Onboarding, work, campaigns, volunteering (ledger as a derived view), governance, notifications |
| `supabase/migrations/…0300_rls.sql` | Row Level Security (RLS) on every table + grants |
| `supabase/migrations/…0400_api.sql` | 24 `api.*` workflow functions: the only write path |
| `supabase/migrations/…0500_founding_bootstrap.sql` | One-time founding Council bootstrap; invitations can carry roles; Council also receives HR onboarding notices |
| `supabase/migrations/…0600_small_council_rule.sql` | D8(b): Council appointments need 1 approval while the Council has fewer than 3 voters |
| `supabase/migrations/…0700_admin_structure_onboarding_trustee.sql` | Divisions/departments (archive, never delete), onboarding template publishing with run reopening, Trustee sign-off on major decisions |
| `supabase/migrations/…0800_volunteering_programme.sql` | Volunteering Hours Programme: credit catalogue (7 schedules, 34 activities), submission with late bands and daily caps, legacy claims, certificates, fraud removal, programme launch |
| `supabase/migrations/…0900_operations_system_health.sql` | Read-only Integrated Operations snapshot (counts, signals) and System Health integrity report |
| `supabase/migrations/…1000_role_template_changes.sql` | Role (access) template changes: per-role allow-list, requests by HR/Council, approval by a different Council voter (D1) |
| `supabase/migrations/…1100_cancel_invitation.sql` | Cancel an unclaimed invitation (reissuable later) |
| `supabase/migrations/…1200_invitation_cancel_parity.sql` | Invitation cancellation aligned with Administration.gs; System Health no longer flags cancelled invitations |
| `supabase/migrations/…1300_hr_onboarding_review.sql` | HR review of completed onboarding (approve / request changes) |
| `supabase/migrations/…1400_campaigns.sql` | Campaigns Division: campaigns, milestones, department deliverables, activity log; status follows D7 |
| `supabase/migrations/…1500_member_registry_export.sql` | Read-only Member Registry export, guarded by a registry token (only its hash is stored) |
| `supabase/migrations/…1600` to `…3900` | Department workspaces, drives, certificates and activity flags, the no-show list, issues and the Friday digest, requests, the workflow builder, practice area, leave and complaints, contribution, member card, official structure, intro and dashboard, joint onboarding, Division Director. Each is described in the PARITY.md change log |
| `supabase/migrations/…4100_role_groups.sql` | Role groups: `public.role_groups(group_code, role_code)` names who belongs to each multi-role rule (department heads, leave viewers, dashboard, …); `app.has_role_group`, `app.role_group_roles`; `api.my_profile` returns `groups` |
| `supabase/migrations/…4101_rate_limits.sql` | Per-member rate limits: `public.rate_hits` and `app.rate_limit(action, max, window)`, which raises `RATE_LIMITED` |
| `supabase/migrations/…4102_role_groups_and_rate_limits.sql` | **Generated** by `supabase/scripts/gen_role_groups.mjs`: every hard-coded role list becomes a group lookup, and every `api.*` write calls `app.rate_limit` |
| `.github/workflows/backup.yml` | Nightly encrypted backup of the live database (free), which also keeps the free project from pausing. Setup and restore: `docs/BACKUP.md` |
| `integrations/member-registry/MemberRegistrySync.gs` | Apps Script for the private registry Google Sheet: pulls the export hourly into "Master Registry" |
| `integrations/friday-digest/FridayDigest.gs` | Apps Script that emails the issue digest to the board and Integrated Operations every Friday, 5 to 6 pm (migration 2400) |
| `supabase/scripts/bootstrap_founding_council.sql` | The one-time script the owner fills in and runs in the SQL Editor (never commit the filled-in copy) |
| `supabase/seed.sql` | Capability catalogue, role templates, volunteering milestones, campaign transitions. **No member data.** |
| `tests/00_supabase_shim.sql` | Test-only stand-in for Supabase's `auth` schema and roles (never run this on Supabase) |
| `tests/10_rls_and_workflows.sql` | 73 checks across 10 synthetic accounts |
| `tests/20_founding_bootstrap.sql` | 30 checks for the founding bootstrap (each test file runs in its own fresh database) |
| `tests/30_admin_structure_onboarding.sql` | 44 checks for migration 0700 |
| `tests/40_volunteering.sql` | 90 checks for migration 0800 |
| `tests/50_operations_system_health.sql` | 23 checks for migration 0900 |
| `tests/60_role_template_changes.sql` | 29 checks for migration 1000 |
| `tests/70_cancel_invitation.sql` | 14 checks for migrations 1100 and 1200 |
| `tests/80_hr_onboarding_review.sql` | 15 checks for migration 1300 |
| `tests/90_campaigns.sql` | 37 checks for migration 1400 |
| `tests/95_member_registry.sql` | 23 checks for migration 1500 |
| `tests/99_role_groups.sql` | Every group, and every function that had a role list, gives the old answer for every role |
| `tests/99_rate_limits.sql` | Rate limits: allowed up to the limit, then `RATE_LIMITED`; per member, per action, rolling window, owner scripts exempt |
| `tests/run_local.sh` | Builds a throwaway database, applies everything, and runs the checks |
| `tests/run_windows.sh` | `npm test` on Windows: runs `tests/run_local.sh` against the local PostgreSQL 17 |
| `.github/workflows/test.yml` | Runs the whole suite on GitHub Actions (PostgreSQL 17) on every push and pull request, plus the website checks and the end-to-end tests |
| `supabase/config.jsonc` | **Local only:** settings for the throwaway Docker stack the end-to-end tests use (turns on email/password sign-in). Never push it to the live project |
| `tests/e2e/fixture.sql` | Synthetic departments and the five end-to-end personas (local stack only) |
| `web/e2e/` | Playwright end-to-end specs and their setup script (§7, "End-to-end tests") |
| `web/` | The website (React + Vite), hosted on Cloudflare Workers Static Assets. See `web/README.md` |
| `site/` | The public website, projectkitab.org (not launched yet). See `site/README.md` |
| `redirect/` | The old workers.dev address: a small Worker that redirects to https://portal.projectkitab.org. The portal itself is the Cloudflare Pages project `kitab-portal` (`npm run deploy`, which uses `wrangler` because `cf` cannot upload to Pages) |

## 2. Security model in one paragraph

Signed-in users can only **read**, and RLS decides which rows they see. They have **no insert, update
or delete rights on any table**. Every change goes through an `api.*` function that runs in a single
transaction: it identifies the actor from the login token (never from a parameter), checks the
permission, locks the rows it changes, writes the change, appends an audit row and creates
notifications. If any step fails, nothing is saved. Anonymous users can access nothing.
Mutating helpers (`app.audit`, `app.notify`, `app.apply_appointment`, `app.reopen_onboarding`)
cannot be called directly by users. The tests confirm all of this.

**Adding a role.** Rules that apply to several roles (department heads, who sees leave, who sees the dashboard, who hosts joint
onboarding, …) read **role groups** (`public.role_groups`, migration 4100), not lists in the code. A new role needs one new
migration that adds it to `role_definitions`/`role_capabilities` (as migration 3700 did) and inserts a `role_groups` row for each
group it should join. No function or page changes. The groups and what each one decides are listed in migration 4100.

**Rate limits.** Every `api.*` write counts against a per-member limit (migration 4101): complaints 5 a day, issues 10, requests 20,
leave 5, volunteering entries 30, invitations 40, card photos 10, joint sessions 5, card changes 30 an hour, and any other write
300 an hour. Past the limit the call fails with `RATE_LIMITED` and nothing is saved. Calls with no signed-in member (the founding
bootstrap, owner scripts) are not limited. To change a limit, write a new migration that re-creates that function.

## 3. Firestore collection → table mapping

| Firestore collection(s) | Postgres | Notes |
|---|---|---|
| `uidMappings` | `members.auth_user_id` | One unique link per Google identity; never remapped |
| `members` | `members` | Status, type and tier rules enforced by CHECK constraints |
| `memberAccess` | `member_departments` + `role_assignments` (+ `members.tier`) | `capabilityCodes` are now **derived** from roles (D1) |
| `memberInvitations` (SHA-256 IDs) | `member_invitations` | One pending invite per email via a partial unique index |
| `divisions`, `departments` | same | Departments gain `volunteer_rule_group` (fixes DATA-007) |
| `orgOverview` | *(not modelled)* | Should become a computed view; content to be agreed |
| `adminAccessTemplates` | `role_definitions` + `role_capabilities` | |
| `adminAccessRequests` | `role_template_change_requests` | Semantics change, see D1 |
| `onboardingTemplates` | `onboarding_templates` + `onboarding_template_items` | |
| `onboardingRuns` | `onboarding_runs` + `onboarding_item_completions` | One row per completed item; stable item IDs |
| `onboardingReviews` | `onboarding_reviews` | |
| `systemConfig/onboardingTemplateSeedV1` | *(dropped)* | Seeding is done by migrations |
| `workAssignments` | `work_assignments` | New cancel path |
| `workSubmissions` + `workReviews` | `work_submissions` | Review fields merged in; at most one pending submission per assignment |
| `campaigns`, `campaignMilestones`, `campaignWorkstreams`, `campaignActivity` | same + `campaign_departments` | Composite foreign keys guarantee a milestone/workstream only uses a participating department |
| `volunteeringProgramConfig` | `volunteering_config` (single row) | |
| `volunteeringEntries` + `volunteeringReviews` | `volunteering_entries` | Review fields merged in |
| `volunteeringLedgers` | **view** `volunteering_ledgers` + `volunteering_enrolments` | Totals are computed, so they can't drift from the entries |
| `volunteeringActivityKeys` | partial unique index | |
| `volunteeringDailyCounters` | `volunteering_entries.daily_units` | Limit check belongs in the not-yet-ported submission function |
| `volunteeringLegacyClaims`, `…CertificateRequests`, `…MilestoneEvents` | same | |
| `executiveGovernanceConfig` | `governance_policies` | Immutable history; current policy = highest version |
| `executiveGovernancePolicyProposals` | `governance_policy_proposals` | At most one pending proposal (DB-enforced) |
| `executiveAppointmentRequests` (approvals array) | `appointment_requests` + `appointment_approvals` | Adds `action = 'revoke'` (fixes SEC-002) |
| `executiveCouncilDecisions`, `executiveCouncilVotes` | `council_decisions`, `council_votes` | One vote per member is the primary key |
| `memberNotifications` | `notifications` | Indexed newest-first (fixes DATA-001) |
| `auditLogs`, `tierHistory`, `membershipHistory` | `audit_log` | Append-only: a trigger rejects UPDATE and DELETE |

## 4. Audit findings this draft fixes (each verified by a test)

| Finding | How |
|---|---|
| SEC-001: HR could widen a manager's scope | Department **membership** (HR) is separate from appointed **scope** (`role_assignments`, Council only) |
| SEC-002: no in-app revocation | `council_request_appointment('revoke', …)` uses the same approval chain; access is removed immediately |
| SEC-005: any Google account could read departments | Reference data needs an active member |
| DATA-001: arbitrary 60/100/120-row subsets | Ordered, filtered indexes; read all unread; mark-all marks everything |
| DATA-002: a missing template broke onboarding | Templates resolve by scope; missing ones are skipped |
| DATA-004: double-submits and overwrites | Row locks + "one pending submission" index + per-member onboarding lock (the global script lock is gone) |
| DATA-005: no cancel/decline paths | Work cancellation; Trustee can decline; one pending policy proposal |
| PERF-001/002: quota and per-call bootstrap | No per-read quota; permission checks are local SQL, with no network round trips |
| SEC-008: undocumented capability aliases | Only catalogued capabilities exist (foreign key) |

## 5. Decisions (D1–D7 confirmed by the owner on 2026-12-01; D8 decided the same day)

| # | Decision | Confirmed choice |
|---|---|---|
| **D1** | Capabilities come **only** from role templates; there are no per-member custom capability lists. Changing a template affects everyone holding that role. | Chosen for consistency. The migration script must **report any live member whose `capabilityCodes` differ from their template** before cut-over. |
| **D2** | At migration, each department leader's current `departmentIds` become their role scope rows. | This preserves today's authority exactly; only *future* HR membership edits stop widening it. |
| **D3** | Managing Trustee gets only `admin.members.read`, `admin.members.manage` and `executive.major_decision.signoff` (the capabilities that actually work today). | Today's template lists ~21, but most do nothing. In this model every listed capability would take effect, so the list was trimmed. |
| **D4** | Appointed members keep the `regular_member` role, so My Work, onboarding and volunteering still work for them. | Matches today's behaviour. |
| **D5** | ~~A governance policy change still needs one *different* Council voter.~~ **Changed 14 Dec 2026 (owner):** every active Executive Council voter and every active Integrated Operations member (including the Integrated Operations Director) must vote. The change stays open until all have voted, and passes if more than half voted yes. The proposer's proposal counts as their yes. | Answers the audit (SEC-004). `minimum_voting_days` still applies. |
| **D6** | Revoking someone's last appointed role requires choosing the tier they return to. | Enforced; tested. |
| **D8** | **Exactly 2 founding councillors (decided).** Under the current minimum of 2 approvals for Council appointments, a 3rd councillor can never be appointed: the requester cannot approve, leaving only 1 approver. Options: (a) bootstrap 3 founders; (b) let the policy allow 1 approval for Council appointments while the Council has fewer than 3 members; (c) count the requester's approval. | **Decided 2026-12-01: option (b)**, migration 0600. Tested: a 2-member Council appoints a 3rd with 1 approval; from 3 members the normal threshold applies again. Remaining edge: a 2-member Council still cannot *revoke* one of its own two members (the only possible approver is the target). **14 Dec 2026:** the Council has 4 members and 3 have joined, so the edge no longer applies while 3 or more are active. |
| **D7** | Campaign status transitions table (planning → active / on hold / cancelled, …). | Confirmed; enforced by api.update_campaign (migration 1400). |
| **D9** | **How each department gets its colour.** Department colours appear only on that department's own work (Home rows today; later its workspace, task cards and shelf). Options: (a) automatic: six-colour palette (`--dept-1..6` in `web/src/styles/tokens.css`) assigned in alphabetical order of department name; (b) each department head picks from the palette, stored as a `departments.colour` column set through an `api.*` function; (c) fixed by the owner once, in code. | **Decided 2026-12-02: random.** Each department gets a random colour from an eight-colour palette (`--dept-1..8`), picked by hashing its id in `web/src/lib/departmentColours.ts`. It stays the same everywhere and doesn't change when other departments are added. Two departments may share a colour. There is no database column, and no official brand codes exist yet. |
| **D11** | **Storage, maps and Google.** | **Decided 14 Dec 2026 (owner):** (a) uploads stay small: images shrunk to about 200 KB; documents are Google Drive links previewed in the portal. (b) Maps use OpenStreetMap (free, no card), with an "Open in Google Maps" link on every pin; Google's interactive map needs a billing card. (c) Google Docs, Sheets, Calendar and Meet are link-based with no Google sign-in setup: Docs and Sheets open and edit inside the portal in Google's own viewer under the member's own Google login, meetings carry a Meet link, and calendars use "Add to Google Calendar" plus a personal calendar feed. (d) Drive and on-field volunteer features are on hold; the portal is for internal members. |
| **D10** | **Money and the board's limit.** | **Decided 2026-12-03: no money limit for now**, because there are no funds yet. Once funds are raised there will be **one budget**, kept as a Google or Excel sheet from a template the portal can read; it is updated each quarter and expenses are logged against it. That is how the board sees money. Until then "Money" issues may still go straight to the board, with no amount check. |

## 6. Not yet ported (next steps)

1. *(Done in migration 0800: volunteering submission, credit rules as data, daily limit, late bands, legacy claims and window, certificates, programme removal and launch.)*
2. *(Campaign workflows: done in migration 1400.)*
3. *(Administration: role-template change requests done in migration 1000; invitation cancellation in migration 1100.)* *(Divisions, departments and onboarding template publishing: done in migration 0700.)*
4. *(HR onboarding review: done in migration 1300. Integrated Operations and System Health: done in migration 0900.)*
5. *(Member Registry: done in migration 1500. The Sheet pulls a token-guarded export; no service key leaves Supabase.)*
6. *(On hold: the old build is paused and held no live data, so there is nothing to import. Kept for reference in case the old track restarts.)* **Firestore → Postgres import:** a one-time Apps Script export of every collection to JSON. Then a load script that keeps the existing IDs, maps `memberAccess` per D1/D2, writes history into `audit_log`, and produces a **reconciliation report** (row counts plus D1 exceptions) before cut-over.
7. *(CI: done. `.github/workflows/test.yml` runs the database tests (`tests/run_local.sh` on a throwaway PostgreSQL 17) and the website checks (TypeScript, then `npm run check:ui`) on every pull request and on main, free on GitHub Actions. The screens run in five groups side by side (`UI_SHARD`). A failed UI check keeps its screenshots on the run page for 7 days. The `e2e` job runs the built website against the real `api.*` functions on a local Supabase stack; see §7.)*

## 7. Running it

**Locally (no account needed):** on Windows, `npm test` (uses the PostgreSQL 17 installed by winget). Elsewhere, with PostgreSQL 15+:
```bash
PGHOST=/path/to/socket PGPORT=5432 PGUSER=postgres tests/run_local.sh
```

### End-to-end tests

The SQL tests check each `api.*` function on its own, and `npm run check:ui` checks every screen against a
fake backend. Neither notices when the website and the functions drift apart (a renamed parameter, a changed
error code, a policy that hides a row the screen needs). The end-to-end tests do: Playwright drives the **built
website** against the **real functions** on a throwaway **local** Supabase stack in Docker.

- **What runs:** `npx supabase start` applies every migration and `supabase/seed.sql`. `web/e2e/prepare.mjs` creates
  five synthetic accounts through the local Auth admin API, loads `tests/e2e/fixture.sql`, and writes the local
  address and public key to `web/.env.e2e`. The site is built against that address and the specs in `web/e2e/` run.
- **Personas** (all `@example.org`, synthetic): volunteer (Content Writing member), department head (Department
  Director of Content Writing and of PR and Outreach), HR, IO (Integrated Operations), Council.
- **Flows covered:** every persona signs in and opens their main screen; assign → submit → approve work; log
  volunteering hours and have them approved; raise an issue, send it up the ladder and settle it; send a request
  to another department and accept it; ask for leave and have HR approve it; the notification appears in the
  Inbox. Push subscriptions and the offline banner join once those features land.
- **Sign-in:** the live site signs in with Google only. The local stack also allows email/password
  (`supabase/config.jsonc`), and each spec signs in that way with a fresh random password that `prepare.mjs` sets on
  every run (kept in the git-ignored `web/e2e/.state.json`).
- **Never the live project:** `prepare.mjs` refuses any API address that isn't `127.0.0.1`/`localhost`.
  **Never run `supabase config push`**: `supabase/config.jsonc` describes the local test stack only, and pushing it
  would turn on email/password sign-in for real members. If any CLI command (`link`, `db push`) offers to update the remote project's settings from this file, answer **no**.
- **CI:** the `e2e` job in `.github/workflows/test.yml`, on every push and pull request (free: Docker is on GitHub's
  runners). A failed run keeps Playwright's report and traces on the run page for 7 days (`e2e-report`).

**On Windows, locally (needs Docker Desktop, free for personal use):** from the repo root, once Docker is running:
```powershell
npm ci
```
```powershell
npm --prefix web ci
```
```powershell
npm --prefix web exec playwright install chromium
```
```powershell
npm run e2e:start
```
```powershell
npm run e2e
```
`npm run e2e` prepares the stack, builds `web/dist-e2e` and runs the specs; `npm --prefix web exec playwright test -- --ui`
opens them step by step. To start again from a clean database, `npm run e2e:reset` (local only: it re-applies the
migrations and seed), then `npm run e2e` again. `npm run e2e:stop` removes the stack and its data. Without Docker,
the end-to-end tests run in CI only.

**On Supabase:** the draft project is **Project Kitab Organisational Portal (Mumbai)**, ref `bmwvojumtvfrasimzfnc`,
region `ap-south-1`, free plan; all 39 migrations and the seed are applied. The Supabase CLI is a pinned dev
dependency (`npm install` once; pinned to 3.4.0 because Windows Smart App Control blocked a brand-new release).
On Windows PowerShell use `npx.cmd` if scripts are blocked.
```bash
npx supabase link --project-ref bmwvojumtvfrasimzfnc
```
```bash
npx supabase db push --remote
```
**Placeholder onboarding (draft project only):** `supabase/content/placeholder_onboarding.sql` adds a clearly marked five-step "Everyone" induction so the onboarding book and its seal can be tried out. It was applied on 2026-12-02. It uses template ID `organisation_v1`, so publishing the final organisation induction under Administration replaces it. The final processes for each tier and department come once they're agreed internally. To apply it again (it's safe to re-run and never overwrites a published template), run `npx supabase db query --remote -f supabase/content/placeholder_onboarding.sql`.

**Department workflows:** `docs/departments/README.md` indexes each department's and division's workflow, whether received from the department or proposed. It also lists the shared portal features (A–H) that department workspaces need, in build order, and the conflicts found between the source documents.

For a brand-new project, also run `npx supabase db query --remote -f supabase/seed.sql` once (it also fills the role allow-list from migration 1000). Enable **only** the Google auth provider, and add `api` to *Settings → API → Exposed schemas*. Do **not** run the files in `tests/` on Supabase.

**From the website (supabase-js):**
```js
const { data: me } = await supabase.schema('api').rpc('my_profile'); // replaces apiBootstrap
await supabase.schema('api').rpc('claim_invitation');             // first sign-in only
const { data: inbox } = await supabase.from('notifications')       // newest first, paged
  .select('*').order('created_at', { ascending: false }).range(0, 24);
const { error } = await supabase.schema('api').rpc('submit_my_work',
  { p_assignment_id: id, p_note: note, p_evidence_url: url });     // error.message = stable code
```

## Push notifications (one-off owner setup)

Migrations 20261206004000-4001 store each device's push subscription and hand every new
notification to the Edge Function `supabase/functions/send-push`, which sends the title, a short body
(for a message, the sender and the first line) and the page to open. All of it is free-tier (Edge Functions, pg_net, Vault, Realtime). Until the steps
below are done, the Profile card says notifications are not switched on yet and nothing is sent.

1. Apply the migrations (`npx.cmd supabase db push`).
2. From the repository root: `node supabase/scripts/push_setup.mjs --site https://<portal address>`.
   It makes the VAPID keys and the shared secret, stores them as Edge Function secrets, puts the
   public key in `web/.env.local`, and writes a Vault script to your temp folder. It prints no secret.
3. Open the Vault script it names, run it once in Supabase → SQL Editor, then delete the file.
4. `npx.cmd supabase functions deploy send-push --no-verify-jwt` (the database proves itself with
   the shared secret, not a sign-in token).
5. `npm.cmd run deploy`, then Profile → Notifications → Turn on for this device → Send a test.

Running the setup script again needs `--rotate` and makes every device turn notifications on again.

## Public donation page (one-off owner setup)

`give.projectkitab.org` is this same site. Its contact form goes through the Edge Function
`supabase/functions/give`, which checks Cloudflare Turnstile (free) before saving.

1. Apply the migrations, then `npx.cmd supabase functions deploy give --no-verify-jwt` (visitors cannot sign in;
   Turnstile and the database limits are the guard).
2. Owner: create the Turnstile widget, set its secret as `TURNSTILE_SECRET` in the Supabase dashboard, and add
   the custom domain to the Pages project. Details: `docs/departments/fundraising.md`.

## Calendar feed (one-off owner setup)

Migration 20261214008700 gives each member a private calendar link (Profile → Your calendar) that
Google Calendar, Apple Calendar or Outlook can subscribe to. The Edge Function
`supabase/functions/calendar-feed` answers it: it passes the link's token to `api.calendar_feed`,
which returns the member's due work, requests, content posts and events as an iCalendar file. No
Google sign-in, Google Cloud project or key is involved, and all of it is free-tier.

1. Apply the migration (`npx.cmd supabase db push --remote --yes`).
2. `npx.cmd supabase functions deploy calendar-feed --no-verify-jwt` (calendar apps cannot sign in;
   the token in the link is the guard).
3. Optional: if the portal moves, `npx.cmd supabase secrets set PORTAL_URL=https://<portal address>`
   so the "Open in the portal" line in each item points there.

Until step 2 is done, Profile still makes the link, but calendar apps get "not found" for it.
