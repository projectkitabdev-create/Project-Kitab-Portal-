# Feature parity tracker: Apps Script build (reference) → Supabase build

Status key: ✅ done & tested · 🟡 tables only · ⬜ not started

| Area | Old build (Apps Script) | New build status |
|---|---|---|
| Sign-in, invitation linking, profile | Code.gs, Auth.gs, Administration.gs | ✅ `claim_invitation`, `my_profile` |
| Founding authority bootstrap | EDITOR_ONLY/ExecutiveCouncilBootstrap.gs | ✅ `app.bootstrap_founding_council` (SQL Editor only) |
| HR: departments, tier, status | HR.gs | ✅ (HR onboarding review ⬜) |
| Cancel an unclaimed invitation | Administration.gs (apiAdminCancelMemberInvitation) | ✅ migration 1100, Members screen · rules inferred from Client.html |
| My Work / Department Management | MyWork.gs, DepartmentManagement.gs | ✅ incl. new cancel |
| Onboarding member progress | Onboarding.gs | ✅ (template publishing ⬜) |
| Volunteering: submission + credit rules, late bands, daily cap, module bonus, review routing, legacy window and claims, certificates, fraud removal | Volunteering.gs | ✅ migration 0800, Volunteering screen + HR panel |
| Executive Council: policy, appointments, revocation, votes | ExecutiveCouncil.gs | ✅ |
| Notifications inbox | Notifications.gs | ✅ |
| Campaigns | Campaigns.gs | 🟡 |
| Administration: divisions, departments (archive rules), onboarding template publishing + run reopening | AdministrationGovernance.gs | ✅ migration 0700, Administration screen |
| Administration: access-template edits and appointed-access requests | AdministrationGovernance.gs | ✅ migration 1000, Administration screen (D1: every change needs a different Council approver) |
| Administration: volunteering programme launch | AdministrationGovernance.gs | ✅ migration 0800 |
| Executive Council: Trustee sign-off on major decisions | ExecutiveCouncil.gs (apiExecutiveTrusteeSignoffDecision) | ✅ migration 0700 (`api.trustee_decide_decision`) |
| Integrated Operations snapshot (30/90/365/all-time, per-department counts, signals) | IntegratedOperations.gs | ✅ migration 0900, Operations screen |
| System Health identity & access report | SystemHealth.gs | ✅ migration 0900, Council screen (checks re-mapped, see change log) |
| Member Registry Sheet sync | MemberRegistry.gs | ⬜ |
| Frontend: sign-in, access states, shell, Home, Profile, Inbox | Index/Client/Styles.html | ✅ slice 1 (`web/`), UI checks pass |
| Frontend: My Work, Onboarding, Volunteering (incl. submission + HR panel), Department Management, Members (HR/Admin), Administration, Operations, Council (incl. System Health) | Client.html renderers | ✅ slices 2–4 (`web/`), UI checks pass at 1440px and 390px |
| Frontend: Campaigns, HR onboarding review | Client.html renderers | ⬜ waiting for HR.gs and Campaigns.gs |

## Change log from the old build (record each change reported from the ChatGPT track)
| Date | Change in old build | Mirrored here? |
|---|---|---|
| 2026-12-01 | Baseline = source snapshot 2026-12-01 | — |
| 2026-12-01 | (New build only) Founding Council bootstrap; Council covers HR during development | Equivalent of ExecutiveCouncilBootstrap.gs ✅ |
| 2026-12-01 | (New build only) D8(b) small-Council rule: 1 approval for Council appointments while Council < 3 | ✅ migration 0600 · *Tell ChatGPT track if the old build should match* |
| 2026-12-01 | Owner confirmed decisions D1–D7 (README §5) as drafted | ✅ already implemented |
| 2026-12-02 | Old-build source received (AdministrationGovernance, ExecutiveCouncil, Volunteering, IntegratedOperations, SystemHealth, Index/Client/Styles). Not received: HR.gs, Campaigns.gs, MemberRegistry.gs | Kept outside the repo |
| 2026-12-02 | Ported structure + onboarding publishing + Trustee decision sign-off. Differences: permission = `hr.members.manage` (old check is in Administration.gs, not supplied); no 400-member/450-write reopen ceiling; Trustee may also decline (as for appointments, DATA-005) | ✅ migration 0700 · *confirm the permission with the ChatGPT track* |
| 2026-12-02 | Website fix (new build only): Inbox no longer re-fetches notifications in a loop | ✅ |
| 2026-12-02 | Ported Volunteering.gs (rule version PK-VOLUNTEERING-2025-v1). Differences: rule catalogue stored as data and each department's schedule can be set explicitly (DATA-007), with the old ID mapping as default; daily counts and one-time module keys derived from entries (a rejection frees them); department-route review requires a department-scoped manager role (SEC-001) rather than department membership; reviewers see member IDs, not names | ✅ migration 0800 · *tell the ChatGPT track about the schedule setting* |
| 2026-12-02 | Ported IntegratedOperations.gs and SystemHealth.gs. Differences: Operations counts every assignment (no 500-record cap); completion time = approving review. System Health keeps the report shape and severities, but the old memberAccess/uidMappings comparisons are re-mapped to this schema's equivalents (Google account email, base role, appointed roles, departments, expired invitations); several old failures are impossible here by constraint | ✅ migration 0900 |
| 2026-12-02 | Ported access templates (AdministrationGovernance.gs A2) under D1. Differences: a template is everyone's access, so EVERY change (including those an executive could save directly in the old build) is a request approved by a different Council voter; members cannot request changes to roles they hold; "apply a regular template to one member" has no equivalent (no per-member lists). Same allow-list, locked Executive Council template, core member permissions and error codes | ✅ migration 1000 · *tell the ChatGPT track* |
| 2026-12-02 | Ported invitation cancellation. Administration.gs was not supplied, so the rules follow Client.html and the existing tables: HR cancels an unclaimed invitation by member ID with a 10+ character reason; the member record stays unlinked so the invitation can be reissued; founding Council invitations cannot be cancelled here | ✅ migration 1100 · *confirm against Administration.gs* |
