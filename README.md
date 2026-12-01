# Project Kitab IT AM Portal: Postgres / Supabase draft

**Status:** DRAFT for review. Nothing here has been deployed or connected to any live system.
It was executed against a throwaway local PostgreSQL 16 database with **synthetic data only**:
all 4 migrations and the seed apply cleanly, and **90/90 checks pass** (73 permission and workflow checks plus 17 for the first-admin bootstrap)
(`tests/run_local.sh`).

## 1. What's in this folder

| Path | Contents |
|---|---|
| `supabase/migrations/…0100_foundation.sql` | Schemas, capability/role catalogues, divisions, departments, members, department membership, role assignments, invitations, append-only audit log, permission helper functions |
| `supabase/migrations/…0200_modules.sql` | Onboarding, work, campaigns, volunteering (ledger as a derived view), governance, notifications |
| `supabase/migrations/…0300_rls.sql` | Row Level Security (RLS) on every table + grants |
| `supabase/migrations/…0400_api.sql` | 24 `api.*` workflow functions: the only write path |
| `supabase/seed.sql` | Capability catalogue, role templates, volunteering milestones, campaign transitions. **No member data.** |
| `tests/00_supabase_shim.sql` | Test-only stand-in for Supabase's `auth` schema and roles (never run this on Supabase) |
| `tests/10_rls_and_workflows.sql` | 73 checks across 10 synthetic accounts |
| `tests/20_bootstrap.sql` | 17 checks for `supabase/bootstrap/first_admin.sql`, run in a separate empty database |
| `.github/workflows/test.yml` | Runs the whole suite on GitHub Actions (PostgreSQL 17) on every push and pull request |
| `tests/run_local.sh` | Builds a throwaway database, applies everything, and runs the checks |
| `web/` | Static frontend (no build step): one module per screen in `web/js/views/`. See §8 |
| `tests/ui/fake-supabase.js` | Fake backend for the local smoke page `http://localhost:8788/__smoke/` (never deployed) |
| `tests/run_windows.sh` | `npm test` on Windows: runs `tests/run_local.sh` against the local PostgreSQL 17 |
| `scripts/serve-web.mjs` | Local preview server for `web/` that applies `web/_headers` (`npm run serve`) |

## 2. Security model in one paragraph

Signed-in users can only **read**, and RLS decides which rows they see. They have **no insert, update
or delete rights on any table**. Every change goes through an `api.*` function that runs in a single
transaction: it identifies the actor from the login token (never from a parameter), checks the
permission, locks the rows it changes, writes the change, appends an audit row and creates
notifications. If any step fails, nothing is saved. Anonymous users can access nothing.
Mutating helpers (`app.audit`, `app.notify`, `app.apply_appointment`, `app.reopen_onboarding`)
cannot be called directly by users. The tests confirm all of this.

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

## 5. Decisions (D1–D7 confirmed by the owner on 2026-12-01)

| # | Decision | Confirmed choice |
|---|---|---|
| **D1** | Capabilities come **only** from role templates; there are no per-member custom capability lists. Changing a template affects everyone holding that role. | Chosen for consistency. The migration script must **report any live member whose `capabilityCodes` differ from their template** before cut-over. |
| **D2** | At migration, each department leader's current `departmentIds` become their role scope rows. | This preserves today's authority exactly; only *future* HR membership edits stop widening it. |
| **D3** | Managing Trustee gets only `admin.members.read`, `admin.members.manage` and `executive.major_decision.signoff` (the capabilities that actually work today). | Today's template lists ~21, but most do nothing. In this model every listed capability would take effect, so the list was trimmed. |
| **D4** | Appointed members keep the `regular_member` role, so My Work, onboarding and volunteering still work for them. | Matches today's behaviour. |
| **D5** | A governance policy change still needs one *different* Council voter. | Same as today. The audit (SEC-004) suggests requiring more; not implemented. A `minimum_voting_days` field was added (default 0 = today). |
| **D6** | Revoking someone's last appointed role requires choosing the tier they return to. | Enforced; tested. |
| **D7** | Campaign status transitions table (planning → active / on hold / cancelled, …). | A proposal; campaign functions not written yet. |

## 6. Not yet ported (next steps)

1. **Volunteering submission and credit calculation:** port `PK_VOLUNTEERING_RULES` as data, plus the daily limit and late-band logic. Also legacy claims, legacy window, certificates, and programme removal.
2. **Campaign workflows:** create/update campaign, milestone and workstream functions.
3. **Administration structure and templates:** save division/department, publish onboarding template (with reopen), role-template change requests, volunteering programme launch, invitation cancellation.
4. **HR onboarding review**, and the HR/Integrated Operations/system-health read models (as views).
5. **Member Registry:** a `service_role` read-only export view for the Apps Script Sheet sync.
6. **Firestore → Postgres import:** a one-time Apps Script export of every collection to JSON. Then a load script that keeps the existing IDs, maps `memberAccess` per D1/D2, writes history into `audit_log`, and produces a **reconciliation report** (row counts plus D1 exceptions) before cut-over.
7. Convert `tests/` to pgTAP so `supabase test db` runs them in CI (GitHub Actions, free).

## 7. Running it

**Locally (no account needed):** on Windows, `npm test` (uses the PostgreSQL 17 installed by winget). Elsewhere, with PostgreSQL 15+:
```bash
PGHOST=/path/to/socket PGPORT=5432 PGUSER=postgres tests/run_local.sh
```

**On Supabase:** the draft project is **Project Kitab Organisational Portal (Mumbai)**, ref `bmwvojumtvfrasimzfnc`,
in region `ap-south-1` on the free plan. Migrations and seed are applied. The Supabase CLI is a pinned dev dependency
(`npm install` once). It's pinned to 3.4.0 because Windows Smart App Control blocked the brand-new 3.5.0 binary.
On Windows PowerShell, use `npx.cmd` if scripts are blocked.
```bash
npx supabase link --project-ref bmwvojumtvfrasimzfnc
```
```bash
npx supabase db push --remote
```
```bash
npx supabase db query --remote -f supabase/seed.sql      # once per new project
```
**First admin (once per new project):** `supabase/bootstrap/first_admin.sql` creates a synthetic *Sandbox*
division and department, plus an invitation for one test Google account. After that account's first sign-in,
running the script again appoints it to the Executive Council. Fill in the email only in a temporary copy, never
in the committed file. On the Mumbai project, both phases were run on 2026-12-01. The first admin is the dev test account `PK-MBR-D07460B094`.

Enable **only** the Google auth provider, and add `api` to *Settings → Data API → Exposed schemas*. Do **not** run the
files in `tests/` on Supabase. The database password was randomly generated and never stored: reset it under
*Settings → Database* if you ever need it.

**From the website (supabase-js):**
```js
const { data: me } = await supabase.schema('api').rpc('my_profile'); // replaces apiBootstrap
await supabase.schema('api').rpc('claim_invitation');             // first sign-in only
const { data: inbox } = await supabase.from('notifications')       // newest first, paged
  .select('*').order('created_at', { ascending: false }).range(0, 24);
const { error } = await supabase.schema('api').rpc('submit_my_work',
  { p_assignment_id: id, p_note: note, p_evidence_url: url });     // error.message = stable code
```

## 8. Frontend (`web/`) and hosting

Plain HTML, CSS and JavaScript with **no build step**. supabase-js 2.120.0 is vendored in `web/vendor/`
(MIT licence alongside), so the strict Content-Security-Policy in `web/_headers` only has to allow this
site and `*.supabase.co`. The page reads through RLS and writes only through `api.*` functions, and it
renders data with `textContent`, never `innerHTML`.

- **Connect it to Supabase:** put the project URL and the **anon** key in `web/config.js`. Both are public by
  design. **Never** put the `service_role` key there. While they're empty, the site shows "Not connected yet".
- **In Supabase → Authentication → URL Configuration:** set *Site URL* to the deployed URL, and add it plus
  `http://localhost:8788` to *Redirect URLs*.
- **Preview locally:** `npm run serve`, then open http://localhost:8788.
- **Host:** Cloudflare Workers Static Assets (free), deployed with the `cf` CLI: `npm run deploy` (= `cf deploy web`).
  The Worker is named `kitab-portal` (from `package.json`) and is served at
  https://kitab-portal.projectkitabdev.workers.dev. The site sends `noindex` while it's a draft.
- **Roll back a deploy:** `cf workers versions list kitab-portal`, then redeploy an earlier commit of `web/`. To remove
  the site entirely: `cf workers delete kitab-portal`.
