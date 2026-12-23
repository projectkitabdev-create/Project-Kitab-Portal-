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
| Feature F: monthly reports and KPIs | `monthly-reports.md` | Built from HR, IO, Management and Council | Signed off 7 Dec 2026 |
| Feature D: partner register | `partner-register.md` | Built from PR, IO, Expansions, VM and Council | Signed off 8 Dec 2026 |
| Feature H: content calendar | `social-media-marketing.md` (Feature H section) | Built from SMM, CW and GD | Spec 8 Dec 2026 (owner's short-spec process), migration 4600 |
| Fundraising: donor desk and donation page | `fundraising.md` | Owner's request; Bloomerang as reference | Signed off 23 Dec 2026; releases 1 and 2 built (practice only) |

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

Suggested order: **A → C → E → B → F → D → G → H**. **Built:** A (department workspaces, migration 1600) and C (drives and events, migration 1700:
RSVPs, 48/24 h confirmations, running-late notice, briefing gate, entry/exit register, the 15-minute rule,
no-shows, hours from attendance, feedback and a photo link; event roles and shifts come later) and E (issues, migrations 2200 to 2400:
the ladder department head → IO Manager → IO Director → board, 24 h first-response and 48 h settle timers, board
tagging of allowed/unauthorised escalations with unauthorised ones sent back, HR told about people issues, and
the Friday digest on the Issues page and by email) and B (requests between departments, migration 2500: copy,
design, volunteers or a partner introduction, with a brief, needed-by date and link; the receiving heads accept
with an owner or send back within 1 working day; the requester fixes and resends; the owner marks it delivered;
Graphic Design's 5-working-day notice is shown as guidance, not enforced). Also built, outside the lettered list: the
**workflow builder** (migration 2600). Department managers, directors and acting managers (their own department) and the
board (any department) design a workflow of 2 to 8 stages and up to 8 task details. It takes effect only after both Human
Resources (so HR can update its policies) and Integrated Operations approve it: two different people, never the proposer.
Either can send it back; editing clears both approvals. An approved workflow is never edited in place; a change is a new
proposal. A gives every department its workspace. C fixes
the volunteer crisis tooling. E is the reason the Integrated Operations plan exists. Each is a
migration, `api.*` functions, tests, then the frontend, as usual.

## Conflicts and gaps found between the documents
1. **Certificate thresholds. Decided 2026-12-02:** the VM deck applies. Certificate at **10 h**, LOR at
   **20 h**, each with the exact verified hours. The higher levels stay above 20 h (60 h letter of
   appreciation, 100 h premium LOR, 150 h senior volunteer) and signers are unchanged. Built in
   migration 1800.
2. **Two kinds of "inactive". Decided 2026-12-02, refined 2026-12-03:** two separate flags. "Inactive"
   is 6+ weeks with no recorded activity (HR checks in within 2 weeks) and applies to **volunteers and
   appointed leaders alike**. The **no-show list is manual**: 3+ drive no-shows only *suggests* someone.
   Who adds and takes off (same rule both ways, always with a reason): the **Executive Council** (any
   member); **Integrated Operations and Campaigns Leadership** (any member except Integrated Operations,
   Campaigns and Executive Council members); **department heads** (Director, Manager or Acting Manager,
   only members of their own department). HR sees the lists but doesn't change them. The person **gets
   a notification with the reason** when added and when taken off. Every listing and removal is kept
   and audited, and drive POCs see the listing on their register. Neither flag changes anyone's status;
   both show on Members, Operations and Department management (migrations 1800, 1900, 2000 and 2100).
3. **"The board". Decided 2026-12-02:** the board is the **Executive Council, the trustees and the
   founders** together. Escalations (feature E) go to all three; the level-5 recognition names them.
4. **The ladder and the digest. Decided 2026-12-03:** the IO Manager and the IO Director are separate
   steps (department head → IO Manager → IO Director → board, migration 2300), and the Friday digest is
   emailed to the board and Integrated Operations every Friday, 5 to 6 pm (migration 2400). No money limit
   yet, because there are no funds; a quarterly budget sheet comes later (README D10).
5. **AI rule wording differs.** Curriculum: AI for reference and research only. Content Writing: AI as
   a skeleton, not the writing. Each department keeps its own wording on its submission form.
6. **Placeholders in the Volunteer Guidelines:** feedback form link, shared photo folder, HR contact
   and the Certificate Eligibility document. The portal can supply the first three (the built-in
   feedback form, a per-drive photo link, HR in the portal).
7. **Hours evidence.** VM's evidence log calculates hours from entry and exit times; HR's tracker
   records hours per task. Feature C makes attendance the single source for drive hours.
8. **Missing departments.** Teaching and Field Work, and Campaigns, have no workflow document yet.
   Campaigns already exists in the portal.
