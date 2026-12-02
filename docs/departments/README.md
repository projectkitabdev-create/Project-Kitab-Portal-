# Department and division workflows

These are the requirements for **department workspaces**. Each file says where it came from:
**received** (summarised from a document the owner sent) or **proposed** (designed by Claude at the
owner's request; needs sign-off). Names of people are replaced with roles. The original documents stay
with the owner.

| Area | File | Source | Status |
|---|---|---|---|
| Curriculum Development | `curriculum-development.md` | Department workflow document | Received |
| Content Writing | `content-writing.md` | Department workflow document | Received |
| Human Resources | `human-resources.md` | HR KPIs (Director, Manager, Members) | Received |
| Integrated Operations | `integrated-operations.md` | November 2026 KPIs | Received (the November targets are one month; the ladder and digest are standing) |
| Volunteer Management | `volunteer-management.md` | CEO's VM deck + Volunteer Guidelines | Received |
| Graphic Design | `graphic-design.md` | — | **Proposed** |
| Social Media Marketing | `social-media-marketing.md` | — | **Proposed** |
| PR and Outreach | `pr-outreach.md` | — | **Proposed** |
| Expansions Division | `expansions.md` | — | **Proposed** |
| Management (all heads) | `management.md` | Built from the rules above | **Proposed** |
| Executive Council | `executive-council.md` | Built from the rules above | **Proposed** |

## How the work flows between departments
```
                 Executive Council  ◄── Friday digest ── Integrated Operations ◄── issues (escalation ladder)
                        │ gates, MoUs, policies                                         ▲
                        ▼                                                               │
 Expansions ──city──► PR & Outreach ──partner + dates──► Volunteer Management ──drives──► children
     ▲                    │  (capacity check: 1.5× volunteers)  ▲      │  photos, feedback
     │ new-city signal    │ press release                      │      ▼
     └──── Social Media ◄─┴── copy ── Content Writing ── copy ─► Graphic Design
             │  ▲                      ▲                             │
             │  └──────── final visuals + alt text ──────────────────┘
             └─ volunteer enquiries ──► Volunteer Management     Curriculum Development ◄─► VM (modules ⇄ feedback)
                                                                  HR: hours, certificates, joiners, inactivity
```

## Shared portal features (build order recommended)
Most departments need the same few building blocks. Building these once, as data-driven features,
beats building eleven separate workspaces.

| # | Feature | Who uses it | Builds on |
|---|---|---|---|
| **A** | **Department workspace with its own stage pipeline.** Each department's stages are data (Curriculum: 7 stages; Content Writing; Design: 10; and so on), plus department-specific task fields (age group, platform, format) | Every department | `work_assignments`, `work_submissions`, the task wheel |
| **B** | **Cross-department requests:** copy, design, volunteers, partner intro. Accept or return within 1 working day | CW, GD, SMM, PR, VM, Expansions | A |
| **C** | **Drives and events:** RSVPs, 48/24 h confirmations, entry/exit attendance, 15-minute late rule, no-shows, feedback form, photo link, **hours generated from attendance** | VM, IO, HR, Expansions | Volunteering programme |
| **D** | **Partner register:** pipeline stages, one owner, interaction log, capacity check, MoU status | PR, IO (colleges), Expansions | — |
| **E** | **Issue tracker and escalation ladder:** timers (24 h first response, 48 h settle), allowed/unauthorised tag, Friday digest | Every head, IO, Council | Notifications, Inbox |
| **F** | **Monthly reports and KPIs:** per-role KPI sets per period, auto-filled numbers, Met/Missed review | Every head, HR chain, Council | Audit log, volunteering |
| **G** | **Places register:** state → city → sector → site, with coordinator, POC and drive days; expansion stages and gates | VM, Expansions, PR | Divisions/departments |
| **H** | **Content calendar:** two-week rolling plan, with posts linked to their copy and design requests, a consent check and results | SMM, CW, GD | A, B |

Suggested order: **A → C → E → B → F → D → G → H**. A gives every department its workspace. C fixes
the volunteer crisis tooling. E is the reason the Integrated Operations plan exists. Each is a
migration, `api.*` functions, tests, then the frontend, as usual.

## Conflicts and gaps found between the documents
1. **Certificate thresholds.** The VM deck says certificate at **10 h** and LOR at **20 h**. The portal's
   milestone levels came from the old build. The owner should confirm which applies.
2. **Two kinds of "inactive".** HR flags **6+ weeks without activity**; IO moves anyone with **3
   no-shows** to the inactive list. Proposal: keep both as separate flags ("inactive" vs
   "no-show list").
3. **"The board".** The IO plan escalates to "the board". The portal routes top-level hours reviews to
   the **Executive Council**. Is the board the Executive Council, the Trustees, or the founders?
4. **AI rule wording differs.** Curriculum: AI for reference and research only. Content Writing: AI as
   a skeleton, not the writing. Each department keeps its own wording on its submission form.
5. **Placeholders in the Volunteer Guidelines:** feedback form link, shared photo folder, HR contact
   and the Certificate Eligibility document. The portal can supply the first three (the built-in
   feedback form, a per-drive photo link, HR in the portal).
6. **Hours evidence.** VM's evidence log calculates hours from entry and exit times; HR's tracker
   records hours per task. Feature C makes attendance the single source for drive hours.
7. **Missing departments.** Teaching and Field Work, and Campaigns, have no workflow document yet.
   Campaigns already exists in the portal.
