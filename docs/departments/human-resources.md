# Human Resources: workflow and KPIs

Source: the "HR Department KPIs" document (Director, Manager, Members), sent to the owner on
2026-12-02 and summarised here. Status: **received, not yet built.** Every KPI is either done or not
done, or a date check, so the portal can show it as met or missed without judgement calls.

## Structure
- **HR Director:** owns direction, policy and accountability. Reports to the CEO.
- **HR Manager:** owns the system that keeps HR running. Reports to the HR Director.
- **HR Members:** one per department. Each owns their assigned department. Report to the HR Manager.

## Monthly reporting chain
| By | Who | What |
|---|---|---|
| 2nd | Each HR Member | Department snapshot to the HR Manager: tasks and hours logged, active vs inactive, joins and exits, open issues |
| 3rd | HR Manager | Compiled report to the HR Director |
| 5th | HR Director | Reviewed report to the CEO |

Snapshots stay short: a few numbers and one line on open issues. Long write-ups break the chain.

## KPIs
**HR Director**
1. Every hiring round runs to its announced timeline. Every applicant hears back within **5 days**
   of their interview, including rejections.
2. Every department has an assigned HR member at all times. Any gap is filled within **2 weeks**.
3. Every issue escalated by the HR Manager is resolved, or taken to the CEO with a proposed solution,
   within **7 days**.
4. The monthly HR report goes to the CEO by the **5th**.
5. The hiring process and the volunteer hours framework are reviewed **every 6 months**, with any
   changes proposed to the CEO.

**HR Manager**
1. Volunteer hours tracker reconciled by the **last Friday** of every month.
2. Certificates and LORs issued within **7 working days** of a volunteer crossing a milestone.
3. A weekly HR standup, every week, with all members.
4. Any member who misses the snapshot deadline is followed up **the same day**.
5. The compiled report goes to the HR Director by the **3rd**.

**HR Members**
1. Every completed volunteer task in the department is recorded (name, date, task, link to work,
   hours). The record is fully up to date **every Friday**.
2. Every new joiner is welcomed and added to the group and the tracker within **7 days** of acceptance.
3. Any hours submission pending more than **5 working days** is followed up with the department
   manager within **2 days**.
4. Every volunteer flagged inactive (**6+ weeks**) gets a check-in within **2 weeks** of the flag.
5. Any conflict, welfare concern or complaint goes to the HR Manager within **48 hours**.
6. Department snapshot by the **2nd**.

## Rules the portal must keep
- **HR members don't approve hours.** Department managers approve. HR chases pending approvals and is
  measured on the follow-up, not on a zero-pending count.
- **Retention is tracked, not scored.** It appears in reports for trends. HR is judged on whether it
  checked in with inactive volunteers.

## Mapping to the current build
| Asked for | Exists today | Gap |
|---|---|---|
| Hours tracker per department | Volunteering programme: entries, server-calculated credit, 5-working-day review | Replaces the tracker sheet. A per-department HR view with an "up to date this Friday" check |
| Pending approvals > 5 working days | Review due dates exist | A "pending past due" list per department, with a "followed up" mark (date and who) |
| Certificates in 7 working days | Certificate requests with `dispatchDueAt` | Met/missed shown per request |
| Joiners in 7 days | HR onboarding review (migration 1300) | Due date and met/missed on each new joiner |
| Inactive 6+ weeks, check-in in 2 weeks | none | Inactivity flag computed from the last approved entry, with a check-in log |
| Escalation in 48 h | none | The shared issue tracker (see `README.md`, feature E) |
| Monthly snapshot chain (2nd, 3rd, 5th) | none | Auto-filled snapshot forms; the numbers come from the portal, HR adds one line (feature F) |
| One HR member per department, gaps filled in 2 weeks | Department membership | An "assigned HR member" per department, with a coverage alert |

## Bulk invite (spec, 11 Dec 2026; migration 6400)
For intakes, HR can invite many people at once instead of one by one.
- **Who:** the same people who can use "Invite a member" (`hr.members.manage`). No new role, and no
  change to who can read member data: it creates the same invitations the single form does.
- **Where:** Members → **Invite several**. Paste one person per line (name, Google email, then
  optionally a tier 1/2/3 and departments separated by ";", first one primary), or choose a CSV file
  with the same columns. Blank cells take the tier and departments chosen in the form. A header line is
  skipped.
- **Checked before sending:** every line is shown with "Ready" or its problem: missing name, bad email,
  your own email, listed twice, already a member, already has an open invitation, unknown department or
  tier. Only ready lines are sent. One reason (10+ characters) covers the whole list.
- **Server:** `api.admin_bulk_create_invitations(rows, reason)` runs each row through
  `api.admin_create_invitation`, so the rules are identical. One bad row never stops the others; each
  comes back invited, sent again (a lapsed or cancelled invitation) or skipped with its reason. Each
  invitation keeps its own audit entry, and the list is audited once more with its counts.
- **Limits:** at most 40 people per list, and the existing limit of 40 invitations a day per inviter is
  shared with the single form (not raised). Rows past the daily limit come back skipped ("try again
  later") and can be sent the next day.
- **Not included:** inviting straight into a role (Council voters still use "Invite a member" for that).
