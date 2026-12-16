# Feature F: Monthly reports and KPIs

Status: **signed off by the owner on 7 Dec 2026** (one point still open: who stands for the CEO; see
Decisions). Built from `human-resources.md`, `integrated-operations.md`, `management.md` and
`executive-council.md`, which already set the rhythm and most of the KPIs.

## What it replaces
Today each head writes a monthly report by hand, and KPIs are marked Met or Missed in a document. The
portal already holds most of the numbers. Feature F fills them in, keeps one line of text per KPI, and
runs the month-end review with a record of who marked what.

## The month in the portal
| By (India time) | Who | What the portal does |
|---|---|---|
| **1st** | Everyone with a KPI set | The new month's set opens: standing KPIs copied in, plus any one-month KPIs their reviewer added |
| **2nd** | Each HR member | **Department snapshot** for their department: the numbers below, filled in, plus one line on open issues. Sent to the HR Manager |
| **3rd** | Each department head; HR Manager | **Department monthly report** (head): numbers, one line per KPI, next month's focus. **Compiled HR report** (HR Manager): the snapshots side by side, plus one line |
| **5th** | Directors; HR Director | Directors review their heads' reports and send them on; the HR Director sends the HR report. The Executive Council sees every report |
| **Last week** | Each reviewer | **Month-end review:** every KPI marked **Met** or **Missed** with a one-line reason. Each miss needs a fix, an owner and a date next month |

A reminder goes out the day before each deadline; anything late is flagged, and "on time" is itself a
KPI for heads (`management.md` KPI 5) and HR (`human-resources.md`).

## KPI sets
- **A KPI** has a title, a target in plain words, and a kind:
  - **Counted:** the portal computes the number (list below) and compares it with a target (for
    example "≥90% of submissions reviewed within 48 h").
  - **Checked:** done or not done, or a date check ("report sent by the 5th"). The holder ticks it with
    an optional link; the reviewer confirms.
  - **Tracked, not scored:** shown for trends only, never Met or Missed (retention, how evenly work is
    spread, active vs inactive members).
- **Standing KPIs** belong to a role (HR Member, HR Manager, HR Director, every department head, the
  Council). They are seeded from the documents above and copied into each month's set.
- **One-month KPIs** (like Integrated Operations' November list) are added for one person for one month
  by their reviewer.
- A set is **locked on the 5th**: from then on KPIs can be marked but not added, removed or reworded.

## Numbers the portal fills in (no new data entry)
| Number | Source |
|---|---|
| Tasks assigned, finished, overdue; share with an owner and a deadline | `work_assignments` |
| Submissions reviewed within 48 h | `work_submissions` |
| Volunteering hours logged; approved within 5 working days | `volunteering_entries` |
| Certificates sent within 7 working days | `volunteering_certificate_requests` |
| Joiners onboarded within 7 days; exits | `onboarding_reviews`, `members` |
| Active and inactive (6+ weeks) members; no-show list changes | activity flags, `no_show_list` |
| Issues: first response within 24 h, settled within 48 h, unauthorised escalations | `issues`, `issue_events` |
| Requests answered within 1 working day | `department_requests` |
| Drives held; turnout against confirmed RSVPs; attendance logged | `drives`, `drive_rsvps`, `drive_attendance` |
| Friday digests sent (4 of 4) | `audit_log` |

The numbers are **frozen when a report is sent**, so a report never changes afterwards.

## Who sees what
- **Holders** see their own set and reports.
- **Reviewers** see the people they review: department heads by their director, directors by the
  Council, HR Members by the HR Manager, the HR Manager by the HR Director.
- **HR** reads every department report. **The Executive Council** reads everything.
- **Members never see each other's KPIs.** No ranking, the same rule as Contribution (R5).
- **A reviewer can never mark their own KPI.** Every mark and every change is in the audit log.

## KPIs for ordinary members (signed off as written by the owner, 16 Dec 2026; built)
Today only heads, directors, HR and the Council hold KPI sets. This proposal gives every member a
small personal set, because it changes who sees member data.

- **What a member's set holds:** three to five KPIs, each done or not done, or a number the portal
  already counts (tasks finished on time, drives attended, onboarding steps done). No free-text
  ratings and no scores out of ten.
- **Who sets them:** the member's department head, from a template per department that HR keeps.
  A member with no head yet has no set.
- **Who sees a member's KPIs:** the member, their department head, that department's director, and
  HR. The Executive Council sees department totals, not named members. Members never see each
  other's KPIs and there is still no ranking (R5).
- **Who marks them:** the department head, at month end, as for heads today. The member can add one
  line of context to each KPI before it is marked. Every mark is in the audit log.
- **Interns and volunteers:** not included in the first version. Internships keep their own ratings.
- **Data kept:** marks are kept for twelve months, then only the month's total stays.

Open questions, answered by the owner on 16 Dec 2026 ("approve as written"): (1) the people who can see a
member's KPIs are right as listed; (2) the Council, and the Managing Trustee with it, sees department
totals only, never named members; (3) interns and volunteers come later.

**As built (migration 20261216009300, the KPIs page):**
- Templates: HR adds, edits and retires a department's templates (up to 12 active). Each is "done or
  not done", or a counted number with a goal (at least or at most): tasks finished, tasks finished on
  time, tasks overdue, volunteering hours approved, drives attended, onboarding steps done. The
  numbers are counted for that member and month; nothing is typed in.
- Sets: the department head picks three to five of the department's templates for a member, for this
  month or next. The set can change until the first mark. The member is told by a notification.
  Nobody sets their own. Interns on an open internship and appointed roles are left out (appointed
  roles keep their own KPIs on the Reports page).
- Marks: from the last week of the month the head marks each KPI Met or Missed (or clears a mark). A
  counted KPI keeps its number as it stood when marked. Every set, note and mark is in the audit log.
- Notes: the member adds or clears one line (2 to 200 characters) per KPI until it is marked.
- Retention: lines older than twelve months are folded into the month's totals (met, missed, not
  marked) and removed. This runs whenever a head saves a set.
- The KPIs page sits under "You" in the navigation for ordinary members, heads, directors, HR and the
  board; each sees only their part (My KPIs, Members, Department totals, Templates).

## Build plan (after sign-off)
1. One migration, with tables for KPI definitions, monthly sets and their items, reports with frozen
   numbers, and review marks.
2. `api.*` functions to add a KPI, tick a checked KPI, send a report, review it, and mark Met or Missed
   with a fix. Tests for each, allowed and blocked.
3. A **Reports** page in the Geometry Box style: My KPIs, My reports, To review, plus a Council view.
4. Reminders through the existing notifications and push, and a PARITY row.

Not in the first version: charts across months, PDF export, and KPIs for ordinary members.

**Added 16 Dec 2026:** a **Trends** section in Reports charts each department's headline numbers
across the last twelve months, one small chart per number, from the frozen numbers in each sent
report (a month with no report is a gap, not a zero; a table view gives the same numbers as text).
Each report has **Save as PDF**, which prints only that report, with every number, through the
browser's own print dialog (free, no library). KPIs for ordinary members followed the same day (see
above).

## Decisions (owner, 7 Dec 2026: every proposal accepted)
1. **Standing KPIs:** HR proposes them and the Executive Council approves, like workflow changes.
2. **Reviewers:** as listed under "Who sees what". **Still open:** the documents name the **CEO** at the
   top of the HR chain and the portal has no CEO role. Until the owner decides, the Executive Council
   receives what goes "to the CEO".
3. **Met or Missed on counted KPIs:** the portal suggests it from the number; the reviewer confirms or
   overrides it with a reason.
4. **Misses become tasks:** each miss creates a task in the owner's department with the fix and its
   date.
5. **Deadlines:** calendar days (the 2nd, 3rd and 5th), moved to the next working day when one falls on
   a Saturday or Sunday.
6. **First month:** January 2027. December 2026 runs as a trial that counts for nothing.
