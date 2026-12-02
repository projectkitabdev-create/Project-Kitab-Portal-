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
