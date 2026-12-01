# Feature parity tracker: Apps Script build (reference) → Supabase build

Status key: ✅ done & tested · 🟡 tables only · ⬜ not started

| Area | Old build (Apps Script) | New build status |
|---|---|---|
| Sign-in, invitation linking, profile | Code.gs, Auth.gs, Administration.gs | ✅ `claim_invitation`, `my_profile` |
| HR: departments, tier, status | HR.gs | ✅ (HR onboarding review ⬜) |
| My Work / Department Management | MyWork.gs, DepartmentManagement.gs | ✅ incl. new cancel |
| Onboarding member progress | Onboarding.gs | ✅ (template publishing ⬜) |
| Volunteering review + ledger | Volunteering.gs | ✅ review · 🟡 submission/credit rules, legacy, certificates |
| Executive Council: policy, appointments, revocation, votes | ExecutiveCouncil.gs | ✅ |
| Notifications inbox | Notifications.gs | ✅ |
| Campaigns | Campaigns.gs | 🟡 |
| Administration structure / templates | AdministrationGovernance.gs | 🟡 |
| Integrated Operations, System Health | IntegratedOperations.gs, SystemHealth.gs | ⬜ (read views) |
| Member Registry Sheet sync | MemberRegistry.gs | ⬜ |
| Frontend | Index/Client/Styles.html | 🟡 `web/`: Home/inbox, My Work, Onboarding checklist, Volunteering ledger + review queue, Department Management, Members (HR/Admin: invite, departments, status, tier, audit), Council (policy, appointments/revocations, Trustee sign-off, resolutions). Not yet: screens for unported modules below |

## Change log from the old build (record each change reported from the ChatGPT track)
| Date | Change in old build | Mirrored here? |
|---|---|---|
| 2026-12-01 | Baseline = source snapshot 2026-12-01 | — |
| 2026-12-01 | Owner confirmed decisions D1–D7 (README §5) as drafted | ✅ already implemented |
