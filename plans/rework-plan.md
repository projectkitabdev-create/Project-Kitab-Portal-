# Portal rework: plan of action

Status: Phase 0 in progress. Baseline committed (4977a95); three comps in `plans/comps/` (open `index.html`) wait for the owner's pick.
Written: 3 Dec 2026, against commit 20d04e0 plus the uncommitted sidebar and motion work.

## 1. What the portal is for

The rework is judged against two goals the owner set:

1. **Track and audit everything.** Tasks, campaigns, work, leaves, requests, complaints and every other organisational matter must be easy to find, easy to follow, and leave a record. Project Kitab will be a registered organisation, so any item must be answerable months later: who did what, when, and who approved it.
2. **Get more out of volunteers, and make them want to work in the system.** Opening the portal should feel like sitting down at a desk with your work on it, and finishing work should feel noticed.

How we will know it worked (checked with synthetic data before the management trial and again after):

- A member can answer "what do I owe, and by when?" from Home in under 5 seconds, without scrolling on a laptop.
- A head can answer "who is overloaded and what is late in my department?" from one screen.
- Any task, request, issue or campaign can be opened by its reference and shows its full history (every status change, by whom, when).
- Every list that matters can be exported to CSV for an auditor.
- A volunteer can see, on one page, what they have contributed this month and in total (tasks approved, hours, drives, certificates).

## 2. Why the current build feels wrong

Evidence from the current screenshots (`web/ui-check-output/home-1440.png`, `work-1440.png`, `workspace-1440.png`, `home-390.png`):

| Problem | Where you see it | Why it hurts the goals |
| --- | --- | --- |
| **Theatrical type.** Tall condensed all-caps titles ("GOOD AFTERNOON", "PICK WHAT'S NEXT"), a script name in italic gold, typewriter caps labels, and a handwriting font in the footer. That is five type voices on one screen. | Every page header | It reads as a poster, not a workplace. Shouting caps make every title equally loud, so nothing guides the eye. |
| **Stepped, overlapping "sheets".** Home tiles and board columns sit at staggered heights and overlap each other. | Home tiles, Workspace columns | It looks like a broken layout. This is the main source of "messy". Aligned edges are what make an interface look finished. |
| **Home does not show work.** Home says "2 updates are waiting" and shows counters, but not one task, due date or progress figure. The "My work" tile has no number at all. | Home | Nothing on the first screen says "you are working here". The old build's Home listed your next four tasks by due date, plus due-soon and overdue counts and onboarding progress. |
| **The phone Home is a sitemap.** Below the fold sit 20 equal tiles linking to every space. | `home-390.png` | It reads as a launcher, not a dashboard, and duplicates the menu. |
| **Novelty controls in daily paths.** My work opens on a "wheel" you turn to pick an assignment. | My work | A daily list should be scannable in one look. A wheel hides all but one item and is slower than a list. |
| **Board cramped and mixed with setup.** Six columns about 130px wide wrap every title onto three lines. The full assign form and the workflow settings sit under the board on the same page. | Workspace | The board, the main tracking surface, is the least readable thing on the page. Setup that is touched monthly sits in the way of work done daily. |
| **No record identity.** Items have no reference number and no visible history. Audit data exists (`audit_log`, `issue_events`, `campaign_status_transitions`, `department_request_events`) but is not shown on the item. | All item screens | It cannot be audited from the screen. The first goal is not met. |
| **No sense of progress or contribution.** Nothing shows what you finished, the hours you gave, or that anyone noticed. | Everywhere except the Volunteering page | Without this, the second goal is not met. |
| **An empty top bar.** It holds only your name and a thin gradient line. There is no page title, no search and no inbox button. | Shell | The bar that should orient you and give you quick reach does neither. |
| **The organisation is invisible.** The sidebar has no emblem or wordmark at the top. | Shell | "It doesn't feel like an organisation portal." |

What is *not* the cause: the reduced animation, the navy and gold colours, or the dark theme. The old build had all three and felt refined.

## 3. What the old Apps Script build got right (keep)

- **Calm type.** One clean sans serif for text, and one serif for page titles in sentence case ("My Home").
- **A real top bar.** A breadcrumb-style eyebrow, the page title, an inbox button and an avatar chip.
- **Brand at the top of the sidebar.** The emblem and wordmark, the "Member portal" label, grouped navigation, and a quiet "Secure member workspace" line at the foot.
- **A Home that is a dashboard of your own work.** A welcome line, four counters (active work, due soon or overdue, onboarding %, unread), your next four tasks sorted by due date, your departments, and your onboarding progress.
- **Plain cards with generous corners and soft depth, all aligned.**
- **Guided work cards.** Each assignment shows its status, one primary action ("Start work", "Submit for review"), the reviewer's note when changes are requested, and a clear "Submitted for review" state.
- **Command-centre pages per role.** HR, Council, Administration and Integrated Operations each get a page.

The new build already has more function than the old one (workflows, drives, issues, the council, campaigns, digests). The rework puts that function into a presentation as calm as the old build's, and adds the record and motivation layers neither build has.

## 4. Direction: "The Kitab Desk"

**Thesis.** A trusted organisational workspace: an institution's desk, not a darkroom.

- Everything is aligned, labelled and traceable.
- Your own work is always in front of you.
- Finished work is credited by name.

The owner's pinned items stay: the emblem and wordmark, navy and gold, dark by default, energetic, never generic SaaS.

- **Type.** Two families plus figures.
  - Text: a clear sans serif. Keep Atkinson Hyperlegible, already self-hosted and good on low-end phones, or move to Inter as in the old build (decision R2).
  - Headings: a book serif in sentence case. Newsreader, as in the old build, is the default proposal; it suits a reading charity.
  - Numbers use tabular figures.
  - Retire Oranienbaum caps, the Courier caps labels and the Playfair italic.
  - Keep the handwritten tagline only on the sign-in screen and the footer, as the one brand moment.
- **Colour.** Navy surface ramp (kept).
  - Gold stays reserved for the primary action and for achievements, so gold always means "do this" or "you did this".
  - Bring back the old build's teal as the secondary colour for links, focus and selection.
  - Add a fixed status set used everywhere: Not started, In progress, Waiting on review, Changes requested, Done, Overdue, Cancelled. Each status gets one colour plus an icon or text, never colour alone.
- **Shape.**
  - Radius 8px on controls and 12px on cards.
  - One elevation step by surface tone, with a soft shadow only on overlays.
  - Strict alignment: a 12-column grid on laptop, a single column on phone.
  - No stepped or overlapping panels.
- **Density.** Two levels. *Comfortable* for Home, My work and Inbox. *Compact tables* for records, members and audit views, which heads and HR scan.
- **Speed.** Snappy is a requirement, not a polish item.
  - Navigation never animates.
  - Buttons react within 90ms.
  - Status changes show at once (optimistic updates) and roll back on error.
  - Route code is prefetched on hover or focus.
  - Skeletons appear only when a load passes 300ms.
  - Motion is kept for meaning: a drawer opening, a toast arriving, and the approval stamp, which stays as the one celebration.
- **Voice.** Plain, warm and active. Titles say what the page is ("My work", "Content Writing board"), not slogans ("Pick what's next").

Before any page is rebuilt, Phase 0 produces two or three static comps of Home and the department board in this direction for the owner to choose between. The DESIGN.md North Star and the surface brief `.impeccable/surfaces/web-src.md` are rewritten only after a comp is chosen.

## 5. Information architecture

The navigation keeps today's three groups, renamed for clarity. A fourth, Records, is the audit layer.

1. **Me:** Home, Inbox, My work, My contribution (new), Focus, Profile.
2. **My department:** Board, Requests, Drives, People and load (heads only).
3. **Organisation** (shown by role): Campaigns, Issues and complaints, Leaves (new, see R6), Council, Integrated Operations, HR, Administration.
4. **Records** (heads, HR, Council, Admin): one searchable index of every task, request, issue, campaign, leave and decision, with filters, saved views and CSV export.

The shell:

- **Sidebar** with the emblem and wordmark on top, the groups, and "Up next" (kept).
- **Top bar** with the page title and breadcrumb, a global search (Ctrl+K) that finds any record by reference or title, an inbox bell with its count, and the avatar menu.
- **Phone** gets a bottom bar with Home, My work, Inbox and Menu, instead of the 20-tile grid.

## 6. The record pattern (goal 1: tracking and audit)

Every trackable item uses the same anatomy:

- **Reference.** A short, human-readable reference shown everywhere: `TSK-0142`, `REQ-0031`, `ISS-0007`, `CMP-0004`, `LVE-0012`. Format is decision R4.
- **Header.** Title, status chip, owner, department, due date, priority.
- **Body.** Description, attachments and links, and stage progress for workflow items.
- **History.** A timeline read from the audit tables: "Moved to Self-edit by Member A, 2 Dec 2026, 14:05", plus submissions, review notes and approvals, newest first. It cannot be edited.
- **Actions.** One primary action, others in a menu. Every action writes to history.

Lists of records share one table component: sortable columns, status filter, owner filter, date range, and "Export CSV" for anyone with read access to that list. Detail opens in a side drawer on laptop (the list stays visible) and as a full page on phone.

Database work this needs (each item is a new migration, an `api.*` function and tests):

- A read function that returns one item's history from `audit_log` and the per-module event tables, through RLS.
- Reference numbers, as a generated column or sequence per item type.
- Export goes through the same RLS-filtered reads, generated in the browser, so no new server is needed.

## 7. The motivation pattern (goal 2: volunteers want to work here)

Based on what makes volunteers return: seeing progress, being credited, and knowing the next step.

- **Home is "My desk".**
  - Greeting and today's date.
  - Four counters that each open their list: due this week, overdue, waiting on review, unread.
  - "Up next": the next four tasks by due date, each with its one action button inline.
  - "This month": tasks approved, hours logged, drives attended, with a small bar against last month.
  - "Recently credited": the last few approvals of your work.
- **My contribution** (new page). Totals and a month-by-month record of approved work, hours, drives, milestones reached and certificates, downloadable. It doubles as the volunteer's evidence for a CV or a certificate request, and as the organisation's audit of volunteer effort.
- **Credit by name.**
  - When a reviewer approves work, the approval note goes to the member's Inbox and the department's "Recently finished" strip on the board.
  - A short "thank you" from the reviewer is optional.
  - Public credit is for finished work only, never for hours ranked against each other (decision R5).
- **Milestones.** Volunteering milestones already exist in the database (`volunteering_milestones`, `volunteering_milestone_events`). Surface them on Home when reached, with the approval stamp as the celebration. This is the rare, earned delight moment.
- **Clear next step for newcomers.** Onboarding progress stays on Home until it is complete, as in the old build.
- **Department pulse for heads.** The board shows finished-this-month, late items and people load, so heads can praise and rebalance in one view.

## 8. Phased roadmap

Each phase ends with:

- `npx tsc -b` clean.
- `tests/run_local.sh` passing (for any database work).
- UI checks passing, with updated screenshots.
- The impeccable detector clean.
- The owner's approval, then deploy.

Nothing is deployed without approval.

| Phase | Scope | Database work | Size |
| --- | --- | --- | --- |
| **0. Baseline and comps** | Commit the current state on a branch as the rollback baseline (R1). Produce 2–3 static comps of Home and the board in the Kitab Desk direction. The owner picks one. Rewrite DESIGN.md and the surface brief for the chosen comp. | none | 1 session |
| **1. Foundation and shell** | New tokens (type, colour, status set, radii, spacing). Self-host the chosen fonts. Shell: sidebar brand, top bar with title, search placeholder and inbox bell, phone bottom bar. Shared components: Button, Card, Stat, StatusChip, RecordRow, DataTable, Drawer, EmptyState, Timeline. Remove the sheet styles. **Changed 3 Dec 2026 (owner's request):** wide screens (1200px and up) now use Comp B's top navigation in place of the sidebar. One row holds Home, My work, the department board (named for the department when there is one), Requests, Drives, an Organisation menu and Records; the member's own pages (Inbox stays on the bell) and Sign out sit in a menu under their name. The top bar lines up with the page content. Below 1200px the phone pattern stays: bottom bar, and More opens the grouped menu as a drawer. The icon-rail "Hide menu" option is gone, since there is no sidebar to fold. | none | 1–2 sessions |
| **2. The daily loop** | Home ("My desk"), My work list grouped by status with inline actions (the wheel stays: owner decision, 3 Dec 2026), Inbox, and task detail in a drawer. **Changed 3 Dec 2026 (owner's request):** Home now follows Comp B's agenda. A band holds the date, the member's departments, a greeting and a one-line summary ("You have 1 overdue task and 1 change request."), with four counters beside it: Overdue, Due this week, With reviewer and Unread. Below it, "Your agenda" lists every open task, plus the drives the member said they are going to, in date order and grouped as Overdue, Next two weeks, Later and Waiting on others. Each line shows the date, reference, department, priority, reviewer note, status and one action; only the first thing to do gets the gold button. Comp B's daily "Your December" ribbon is not built, because the contribution record has no daily figures; the existing "This month" card stays in its place. Its week streak is not built either (R5). | none (existing reads) | 1–2 sessions |
| **3. Records and audit** | Reference numbers, a history timeline on every item, the Records index with filters and CSV export, and global search. Built 3 Dec 2026 (migration 2800, `api.record_history`): history shows in the task drawer and in Records for every kind; the Requests, Issues and Campaigns screens get their own history panel when Phase 6 restyles them. | migration: references; `api` history read; tests | 2 sessions |
| **4. Department board** | Aligned, readable stage columns at a sensible width (horizontal scroll if needed), people and load panel, "Recently finished" strip. Assign moves to a dialog, and workflow settings move to their own tab. **Built 3 Dec 2026:** the title names the department ("Content Writing board"); lanes are at least 216px wide and scroll sideways; Board and Workflow settings are tabs (`?view=settings`); Assign a task opens a drawer with its own notice; the Approved lane became a Recently finished list (last 30 days, credited by name for leaders) beside Team load. | none | 1 session |
| **5. Contribution and credit** | My contribution page, the "This month" block, milestone moments, credited approvals, optional thank-you note. **Built 3 Dec 2026** (migration 3000): no new table, because the reviewer's optional approval note is the thank-you. The approval notice now reads "TSK-0142 approved: title" and names the reviewer with their note. `api.my_contribution()` returns only the caller's own record: totals, the last 12 months, milestones and the next one, certificates, and the last 10 approvals with who approved them. Home's "This month" and "Recently credited" now come from it, so adjusted hours count and each credit names the reviewer. A milestone reached in the last 14 days shows on Home until the member closes it. The new My contribution page (`/contribution`) has a CSV download and shows no ranking (R5). | possibly a thank-you note column or table; tests | 1–2 sessions |
| **6. Organisation pages** | Apply the system to Campaigns, Issues, Council, Operations, Administration, HR or Members, Drives, Volunteering and Onboarding. Mostly restyle, using the shared components. Batch 1 built 3 Dec 2026 (no database change): Requests, Issues and Campaigns. Each card's reference (REQ-, ISS-, CMP-) opens the item's full history in a drawer, in place of the old inline history lists; the Issues ladder and the Campaigns summary use the shared stat tiles, with a level past 48 hours or a blocked deliverable flagged; New campaign and Edit campaign open in a drawer. Batch 2 built 3 Dec 2026 (no database change): Council, Operations and Administration. Each opens with four stat tiles (Council: open resolutions, pending appointments, Trustee sign-off and the governance policy, flagged when a vote or a policy is missing; Operations: open, waiting for review, overdue and delivered; Administration: divisions, departments, onboarding templates and induction steps). Raise a resolution and a new appointment request open in a drawer, and the Operations period picker moved into the page header. Batch 3 built 3 Dec 2026 (no database change): Members, Drives, Volunteering and Onboarding. Members opens with active, inactive or suspended, open invitations and inductions to review, and Invite a member and Edit open in a drawer. Drives shows what is coming up, the drives you are going to (flagged when one needs confirming), your hours from drives in the last 45 days and feedback still to give; Plan a drive opens in a drawer, and each drive desk shows going, confirmed, arrived and the feedback rating. Volunteering shows verified hours, the milestone reached and the next one, entries approved and what waits for review; Log volunteering opens in a drawer. Onboarding keeps the book; its checklist view shows steps done, time left and the review state as tiles. Phase 6 is complete. | none | 2–3 sessions |
| **7. Missing modules** | Leaves, and complaints if they are separate from Issues (R6). Mirror the old build first if it has them (parity rule): migration, then RLS, `api.*`, tests, frontend, and a `PARITY.md` entry. **Built 3 Dec 2026** (migration 2900): Leave (LVE-0001 references, in Records and search) and Complaints (CPL-0001, kept out of Records, search and the audit log). The old build has neither. | new tables, RLS, `api`, tests | 1–2 sessions each |
| **8. Finish** | Phone pass on a low-end Android profile, accessibility audit, performance check (route prefetch, bundle size), finish review, and the final DESIGN.md. **Built 4 Dec 2026** (no database change). Performance: every page except Home now loads on demand and is fetched when the pointer or keyboard focus reaches a link to it (My work and Inbox when the browser is idle); React and Supabase sit in their own files; hashed files are cached for a year. The first download fell from 227 KB to about 155 KB compressed, of which the portal's own code is 16 KB. Accessibility: the UI check now runs axe-core (WCAG 2.2 AA) on every screen and fails on any serious finding; fixed were accessible names that did not start with the visible words, links in running text that relied on colour, an ARIA label on plain text, and the Records link, which slid under the search box at 1440px. Phone pass: `UI_PHONE=1` runs every screen at 360px with the CPU slowed 4x on Slow 4G; each shows its title in about 1.5 s, against a 4 s budget. DESIGN.md now describes the finished build. | none | 1 session |

**Effect on work in progress:**

- The sidebar grouping and "Up next" carry into Phase 1.
- Animation plans 003–008 in `plans/` are paused. Plans 003 and 004 (drawer feel) and 005 (toast replace) still apply and fold into Phase 1. Plans 006 and 007 target components the rework replaces, and are retired when those components go. Plan 008 is reconsidered with the new navigation.
- The management trial on 4 Dec 2026 (per the surface brief) falls before any phase can land. It runs on the current build unless the owner chooses otherwise (R7).

## 9. Decisions for the owner

| # | Decision | Proposed default |
| --- | --- | --- |
| R1 | Commit the current uncommitted work (sidebar, motion removal, plans 001–002) as a baseline before the rework starts? | Yes, on `main` as one commit, so the rework branches from a known state and can be rolled back. |
| R2 | Text font: keep Atkinson Hyperlegible, or return to Inter as in the old build? Headings in Newsreader? | Keep Atkinson for text (better on low-end phones); Newsreader for headings. |
| R3 | Dark only, or also a light theme? | Dark default, as pinned. A light theme is a later, optional phase; tokens are built so it can be added. |
| R4 | Reference number format. | Type prefix and a 4-digit sequence per type, for example `TSK-0142`. |
| R5 | Any public ranking of individuals (leaderboards)? | No. Credit finished work by name; show totals privately to the member and to their head. |
| R6 | Leaves and complaints: new modules, or covered by Requests and Issues? Does the old build have them? | **Decided by the owner, 3 Dec 2026:** two new modules, separate from Requests and Issues. Any member can file a leave or a complaint. Complaints are visible only to HR; Integrated Operations and the Executive Council cannot see them, except when the complaint is against an HR member. Leaves are visible to department managers and everyone above. Follow-up answers, the same day: a complaint against an HR member is seen by the Executive Council and by HR members other than the person named; department managers and above see every member's leave across the organisation; only HR approves or declines a leave; the person who filed a complaint sees its status and HR's final outcome note, not HR's internal notes. |
| R7 | Management trial on 4 Dec: run it on the current build, or postpone until Phases 1–2 land? | Run on the current build. Collect feedback as input to Phase 0 comps. |
| R8 | Approve the direction ("The Kitab Desk") as the basis for the Phase 0 comps? | Yes. |

Open decisions D1–D7 in README §5 are unchanged by this plan.
