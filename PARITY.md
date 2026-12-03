# Feature parity tracker: Apps Script build (reference) → Supabase build

> **The old build is paused (owner, 3 Dec 2026).** This table now records how the new build compares with the old one as a reference; "tell the ChatGPT track" notes below are historical and need no action.

Status key: ✅ done & tested · 🟡 tables only · ⬜ not started

| Area | Old build (Apps Script) | New build status |
|---|---|---|
| Sign-in, invitation linking, profile | Code.gs, Auth.gs, Administration.gs | ✅ `claim_invitation`, `my_profile` |
| Founding authority bootstrap | EDITOR_ONLY/ExecutiveCouncilBootstrap.gs | ✅ `app.bootstrap_founding_council` (SQL Editor only) |
| HR: departments, tier, status, onboarding review | HR.gs | ✅ (onboarding review: migration 1300, Members screen) |
| Cancel an unclaimed invitation | Administration.gs (apiAdminCancelMemberInvitation) | ✅ migrations 1100 + 1200, Members screen · confirmed against Administration.gs |
| My Work / Department Management | MyWork.gs, DepartmentManagement.gs | ✅ incl. new cancel |
| Onboarding member progress | Onboarding.gs | ✅ (template publishing ⬜) |
| Volunteering: submission + credit rules, late bands, daily cap, module bonus, review routing, legacy window and claims, certificates, fraud removal | Volunteering.gs | ✅ migration 0800, Volunteering screen + HR panel |
| Executive Council: policy, appointments, revocation, votes | ExecutiveCouncil.gs | ✅ |
| Notifications inbox | Notifications.gs | ✅ |
| Campaigns | Campaigns.gs | ✅ migration 1400, Campaigns screen |
| Administration: divisions, departments (archive rules), onboarding template publishing + run reopening | AdministrationGovernance.gs | ✅ migration 0700, Administration screen |
| Administration: access-template edits and appointed-access requests | AdministrationGovernance.gs | ✅ migration 1000, Administration screen (D1: every change needs a different Council approver) |
| Administration: volunteering programme launch | AdministrationGovernance.gs | ✅ migration 0800 |
| Executive Council: Trustee sign-off on major decisions | ExecutiveCouncil.gs (apiExecutiveTrusteeSignoffDecision) | ✅ migration 0700 (`api.trustee_decide_decision`) |
| Integrated Operations snapshot (30/90/365/all-time, per-department counts, signals) | IntegratedOperations.gs | ✅ migration 0900, Operations screen |
| System Health identity & access report | SystemHealth.gs | ✅ migration 0900, Council screen (checks re-mapped, see change log) |
| Member Registry Sheet sync | MemberRegistry.gs | ✅ migration 1500 + integrations/member-registry |
| Frontend: sign-in, access states, shell, Home, Profile, Inbox | Index/Client/Styles.html | ✅ slice 1 (`web/`), UI checks pass |
| Frontend: My Work, Onboarding, Volunteering (incl. submission + HR panel), Department Management, Members (HR/Admin), Administration, Operations, Council (incl. System Health) | Client.html renderers | ✅ slices 2–4 (`web/`), UI checks pass at 1440px and 390px |
| Frontend: Campaigns | Client.html renderers | ✅ migration 1400 |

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
| 2026-12-02 | Received Administration.gs, HR.gs, Campaigns.gs, MemberRegistry.gs | Kept outside the repo |
| 2026-12-02 | Invitation cancellation checked against Administration.gs: the member becomes 'inactive' (not left 'invited'); codes ADMIN_INVITATION_ALREADY_CLAIMED / ADMIN_INVITATION_NOT_ACTIVE. Permission (HR + hr.members.manage or Council + admin.members.manage) confirmed, which also confirms migration 0700's assumption. New build only: System Health's LINKED_MEMBER_MISSING_UID now ignores never-linked members, so cancelled invitations are not reported as critical | ✅ migration 1200 |
| 2026-12-02 | Ported HR.gs apiHRReviewOnboarding: same rules, codes and notifications | ✅ migration 1300 |
| 2026-12-02 | Ported Campaigns.gs: same access rules, validation, codes, activity log and notifications. Difference (D7, confirmed): campaign status follows the agreed transitions (the old build allowed any status); stage stays free | ✅ migration 1400 · *tell the ChatGPT track if the old build should match* |
| 2026-12-02 | Ported MemberRegistry.gs: same sheet, headers, matching, conflict codes and never-delete rule. Differences: the Sheet PULLS hourly with a revocable registry token (the old build pushed from the portal with full access); the "Firebase UID" column shows "Linked" instead of a raw sign-in ID; schema version 2.0 | ✅ migration 1500 · *tell the ChatGPT track if the old build should match* |
| 2026-12-03 | (New build only) Leave and Complaints, decision R6. The old-build source received on 2026-12-02 has neither module. Leave: any member asks; HR approves or declines (never their own); department managers and above see every member's leave. Complaints: any member files; only HR handles them; a complaint about an HR member goes to the Executive Council and the other HR members, never the person named; the filer sees the status and outcome, not internal notes; kept out of Records, search and the audit log | ✅ migration 2900 · *tell the ChatGPT track if the old build should match* |
| 2026-12-03 | (New build only) Contribution and credit, rework Phase 5. An approval notice names the task reference, the reviewer, and the reviewer's optional note (the thank-you). My contribution page: the member's own totals, the last 12 months, milestones, certificates and approvals with who approved them, downloadable as CSV. A milestone reached in the last fortnight shows on Home until closed. Never another member's figures, no ranking (R5) | ✅ migration 3000 |
| 2026-12-03 | (Layout only) Rework Phase 6, batch 3: Members, Drives, Volunteering and Onboarding. Summary tiles head each page; Invite a member, Edit member, Plan a drive and Log volunteering open in a drawer instead of inline forms. The rules, approvals and audit entries are unchanged. | ✅ no migration |
| 2026-12-03 | (Layout only) Rework Phase 6, batch 2: Council, Operations and Administration. Summary tiles head each page; Raise a resolution and New appointment request open in a drawer instead of inline forms. The rules, approvals and audit entries are unchanged. | ✅ no migration |
| 2026-12-03 | (Layout only) Rework Phase 6, batch 1: Requests, Issues and Campaigns. The old build listed each item's history inline; here the item's reference opens its full history (api.record_history) in a drawer. The rules, codes and notifications are unchanged. | ✅ no migration |
| 2026-12-03 | (Layout only) Home as an agenda (Comp B). The old build's Home listed the next four tasks by due date with due-soon and overdue counts. Here Home lists every open task and the drives the member is going to, grouped as Overdue, Next two weeks, Later and Waiting on others, with four counters (Overdue, Due this week, With reviewer, Unread). No rule, read or permission changed. |
| 2026-12-04 | (Layout only) Rework Phase 8, finish. Pages load on demand and are fetched ahead when a link is pointed at; accessible names, link underlines and the top bar were fixed after an axe-core audit. No rule, read or permission changed. |
