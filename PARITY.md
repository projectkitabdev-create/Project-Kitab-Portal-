# Feature parity tracker: Apps Script build (reference) → Supabase build

Status key: ✅ done & tested · 🟡 tables only · ⬜ not started

| Area | Old build (Apps Script) | New build status |
|---|---|---|
| Sign-in, invitation linking, profile | Code.gs, Auth.gs, Administration.gs | ✅ `claim_invitation`, `my_profile` |
| Founding authority bootstrap | EDITOR_ONLY/ExecutiveCouncilBootstrap.gs | ✅ `app.bootstrap_founding_council` (SQL Editor only) |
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
| Frontend: sign-in, access states, shell, Home, Profile, Inbox | Index/Client/Styles.html | ✅ slice 1 (`web/`), UI checks pass |
| Frontend: Onboarding, My Work, Dept Mgmt, HR, Admin, Volunteering, Campaigns, IO, Council | Client.html renderers | ⬜ |

## Change log from the old build (record each change reported from the ChatGPT track)
| Date | Change in old build | Mirrored here? |
|---|---|---|
| 2026-12-01 | Baseline = source snapshot 2026-12-01 | — |
| 2026-12-01 | (New build only) Founding Council bootstrap; Council covers HR during development | Equivalent of ExecutiveCouncilBootstrap.gs ✅ |
| 2026-12-01 | (New build only) D8(b) small-Council rule: 1 approval for Council appointments while Council < 3 | ✅ migration 0600 · *Tell ChatGPT track if the old build should match* |
