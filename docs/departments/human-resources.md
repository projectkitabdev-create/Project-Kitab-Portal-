# Human Resources: workflow and KPIs

Source: the "HR Department KPIs" document (Director, Manager, Members), sent to the owner on
2026-12-02 and summarised here. Status: **covered by the workflow builder and Reports** (16 Dec 2026):
the steps run as workflows on the Workflows page, and the KPIs below run in Reports (feature F). Every KPI is either done or not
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

## Department-specific roles (spec, 11 Dec 2026; migrations 6600–6699). Status: **signed off by the owner on 11 Dec 2026** (decisions below)
The owner asked for every role to say *which* department it is for: an HR member who is not the HR
Director or HR Manager is HR for one or more named departments, and a person is a named department's
director, manager or member. This changes who can see member data, so it waited for the owner's sign-off.

### What exists today (surveyed 11 Dec 2026)
- **Department membership** (`member_departments`, one or many, plus one primary) is set by HR. It gives
  no authority.
- **Director, Manager, Acting Manager, Division Director** are already appointed *per department*
  (`role_assignments.department_id`), through the Council appointment workflow. Their review, request,
  issue and workflow powers already apply only to the departments they are appointed to.
- Two things are not per department: department heads see **everyone's leave** (decision R6,
  3 Dec 2026), and the role list on Members says "Department Director (Graphic Design)" rather than
  plainly naming the job.
- **HR is one organisation-wide role** (`hr_admin`, shown as "Human Resources"). Everyone who holds it
  reads every member record, decides every leave request, reviews every onboarding run, sees every
  volunteering entry and certificate, and handles every conduct note and complaint. About 45 functions and
  policies check it. Nothing says which department an HR member looks after, so the HR KPI "every
  department has an assigned HR member" cannot be checked.

### The roles after this change
| Role (as shown in the portal) | Code | Scope | Holds it | Appointed by |
|---|---|---|---|---|
| **HR Lead (organisation-wide)** | `hr_admin` (renamed label only) | Whole organisation | The HR Director and the HR Manager | Council appointment, as today |
| **Department HR**, shown as "HR for Graphic Design" | `department_hr` (new) | One or more named departments | Each HR member (HR business partner) | The HR Lead directly (Members → Department HR), or the Council |
| **Director**, shown as "Director of Graphic Design" | `department_director` | Named departments | Department directors | unchanged |
| **Manager**, shown as "Manager of Graphic Design" | `department_manager` | Named departments | Department managers | unchanged |
| **Acting Manager**, shown as "Acting Manager of Graphic Design" | `acting_manager` | Named departments | Temporary cover | unchanged |
| **Division Director**, shown as "Division Director of" its departments | `division_director` | Every department of the division | Division directors | unchanged |
| **Member of a department** | `member_departments` | Named departments, one primary | Everyone | HR, as today |

The HR Director is "Director of Human Resources" plus HR Lead; the HR Manager is "Manager of Human
Resources" plus HR Lead. One person may hold Department HR for several departments, and a department may
have more than one Department HR.

### What each HR role can do
A Department HR's powers apply to **members of the departments they are appointed to** (a member counts
if the department is any of theirs, not only their primary one). The member themself is never covered:
nobody decides their own leave or reviews their own onboarding.

| Power | HR Lead | Department HR |
|---|---|---|
| Members page: read member records, departments, roles | Everyone | Their departments' members only |
| Decide leave | Everyone's | Their departments' members' |
| Review onboarding (approve, ask for changes) | Everyone's | Their departments' members' |
| Volunteering entries and certificates (read), activity flags, new-volunteer welcome | Everyone's | Their departments' members' |
| Conduct notes (drives) | Everyone's | Their departments' members' |
| Complaints | Handles all | None (complaints stay with the HR Lead and the Council) |
| Invite members, change tier, status or departments | Yes | No |
| Departments, divisions, onboarding templates, role templates, audit log | Yes | No |
| People issues (Issues page) | All | Read, for their departments only |
| Workflow approval (HR side), dashboard, practice area, joint onboarding | Yes | No |

### What each person sees
- **Members:** HR Lead and Council see everyone. A Department HR sees only their departments'
  members (read only, no invite or edit buttons), their inductions to review and their activity flags.
  Every role is shown with its department: "Director of Graphic Design · Manager of Content Writing".
- **Needs you:** a Department HR counts leave to decide, onboarding to sign off, conduct notes awaiting HR
  and new volunteers to welcome **for their departments only**. HR Lead counts stay as today.
- **Leave:** HR Lead decides all; a Department HR sees and decides their departments' members' leave.
  Directors, managers and everyone above still see everyone's leave (decision R6 kept).
- **Members → HR coverage** (HR Lead and Council): every active department with its Department
  HR, and a gap warning for any department with none (the HR Director KPI: gaps filled in 2 weeks).
- **Profile:** appointed roles read "HR for Graphic Design and Content Writing" or "Director of Graphic Design".
- **Menu:** Department HR sees Members, Conduct notes and Issues (people issues of their departments).

### Existing live members (no data loss)
- The migration is **additive**: it adds the `department_hr` role, its template and the checks. It
  removes and rewrites no role assignment, so everyone who holds HR today keeps organisation-wide HR.
- The Council then appoints each HR member as Department HR for their departments (normal appointment
  workflow), and afterwards removes their organisation-wide HR role where it should go. Each removal is a
  Council decision, made one person at a time in the portal; nothing is removed automatically.
- Until that happens HR coverage shows every department as "no Department HR yet".

### Build outline
1. Migration 6600: role `department_hr` (department scope, protected) with one new capability,
   `hr.department.members`. It deliberately holds none of the `hr.*` codes the HR Lead has: several
   helpers (`app.member_has_capability`) do not look at the department, so an `hr.*` code on a
   department role would leak organisation-wide reads. Role groups `issue_handler` and
   `onboarding_template_role`. Helpers `app.department_hr_covers(member)` and
   `app.hr_covers(member, capability)` (HR Lead capability, or Department HR for one of the member's
   departments).
2. RLS: members, member departments, role assignments, onboarding, volunteering, leave and conduct reads
   add the helper. `api.*`: leave, onboarding review, activity flags, welcome, conduct,
   people issues and `api.my_needs` use it. New: `api.hr_set_department_hr` (HR Lead appoints or ends
   Department HR, with a reason and audit entry) and `api.hr_coverage()`.
3. Tests for every changed function: allowed (own department), blocked (other department, own record,
   organisation-only actions).
4. Frontend: labels, Members for Department HR, HR coverage with "Set Department HR", Leave, Conduct in the
   menu, role names with departments. Needs you is counted by the server.

### Decisions (owner, 11 Dec 2026)
Asked with the recommended answer first; the owner's choice is in bold.
1. **Department HR powers: the recommended table.** *Recommended:* the table above (records, leave, onboarding, volunteering,
   conduct for their departments; no invites, tier, status, department changes or complaints). *Other:*
   also let them invite members into their departments.
2. **Who sees leave: keep decision R6** (every head sees everyone's leave). *Recommended was:* department heads see leave for their own departments' members only;
   HR Lead, Integrated Operations and the board keep everyone's. *Other:* keep decision R6 (every head
   sees everyone's leave).
3. **Who appoints Department HR: the HR Lead, directly, with an audit entry.** *Recommended was:* the
   Council appointment workflow. The Council can still appoint it too; the HR Lead cannot appoint
   themself, and nobody else gets a new appointing route.
4. **Moving today's HR holders: the recommended way.** *Recommended:* additive migration; the Council appoints Department HR and
   then removes organisation-wide HR one person at a time. *Other:* Claude lists the member IDs holding HR
   and the owner says which to convert in one migration (needs a second sign-off, as it removes access).

## Department roles (owner's decisions, 16 Dec 2026; built, migration 9500)

Each person linked to a department has a role there, so the department's board lists the people who actually work in it rather than everyone who can see it.

- **Roles:** Lead, Co-lead, Volunteer, Intern, Oversight. The board lists Lead first, then Co-lead, then everyone else by name. Oversight keeps the person's link (and any access it gives) but hides them from the board, the Team load and the assign-work list.
- **Label only:** a role gives and takes away no powers. Managing a department still comes from appointments.
- **Per department:** a volunteer in two departments can be a Volunteer in one and Co-lead in the other.
- **Who sets it:** HR, the Executive Council and the Managing Trustee, on Members → Edit → Role in each department. Nobody changes their own. Each change is audited and the member gets an Inbox notice.
- **Existing links were sorted once:** a department head appointment for that department → Lead; any other leadership role linked to a department that isn't their primary one → Oversight; an open internship → Intern; everyone else → Volunteer. New links get the same default. Admins correct mistakes by hand.

## Member profile (31 Dec 2026; no migration). Status: **built**
One page per person at `/members?person=`, opened from a name on Members or in Search, with the list of people beside it on laptops.

- **No new access (owner, 31 Dec 2026).** Every part is read with the viewer's own rights, through the tables and functions that already serve other pages. A part the viewer has no right to is never requested. `web/src/lib/memberFiles.ts` holds these rules.
- **First on the page:** what waits on this viewer about this person: an appointment to vote on, an open complaint, a conduct note, leave, onboarding, or a check-in that is due. If nothing waits, it says how their work stands.
- **No overall score.** The page shows counts and dates only.
- **Your own record** never shows anything raised about you.
- Nothing on this page is kept on the device for offline use.

| Part | HR Lead | Department HR (own departments) | Integrated Operations | Council |
|---|---|---|---|---|
| Name, departments | Yes | Yes | People on a department board | Yes |
| Work | Yes | No | Yes | Yes |
| Hours | Yes | Yes | No | Yes |
| Drives, skills, free days | With organisation-wide assigning | No | No | Yes |
| Monthly KPIs | Yes | No | No | No |
| Leave, with reasons | Yes | Yes | Yes | Yes |
| Conduct notes | Yes | Yes | No | Yes |
| Complaints | Yes | No | No | About an HR Lead only |
| History | Yes | No | No | Yes |

**Left out, because each needs a decision or a migration:** check-in notes, a record of who opened Private, monthly KPIs for the Council, and keeping complaints about one HR Lead from another.

## HR tools (owner, 31 Dec 2026; migration 20270202000100). Status: **built**

### Certificate and letter maker
- **Where:** Volunteering → HR → a certificate request → **Make the certificate** or **Make the letter**. For the people who already handle certificate requests; no new access.
- **What it does:** draws an A4 page with the member's name, the exact verified hours from the request (or the ledger, for older requests) and the date, and saves a PDF. HR can correct the spelling of the name but not the hours. A letter opens with a short start, and cannot be saved until the part in [square brackets] is written by hand.
- **Signatures:** the line above each signer is always blank. The portal never signs for anyone.
- **Saving marks the request Preparing** on the server first, which also refuses it while a conduct note holds the member's certificates. Marking it dispatched stays a separate step.
- **Private:** the page is made in the browser. Nothing is uploaded and no copy is kept.
- **Off for now** (owner, 1 Jan 2027): the new certificate will carry the registration number, which is still being processed. Nothing can be made until the owner says so. Members can still ask, and their requests wait. To turn it on, add the number to the page and set `CERTIFICATES_ON` in `web/src/lib/certificate.ts`.
- **The design** is Claude's, in Kitab colours. The owner has not yet approved it as the official certificate.

### Quick check
- Five questions on the Onboarding page once every required stamp is in, about children's photos, pulling out, logging hours, complaints and running late. The answers come from the Manual.
- It never holds up an induction. Members can try again; a pass is kept.
- HR and the member's Department HR see passed, tried or not taken in the induction review. Nobody sees the answers, and the answer key never reaches the browser before the member has answered.

### Team pulse
- **Who starts it:** the HR Lead or the Council, at most every 28 days. Every active member gets an Inbox update, and it closes after 7 days.
- **Three questions,** 1 to 5: enjoying it, workload, getting help. No free text, because writing can give a person away.
- **Anonymous by design:** an answer is added to its department's total and never stored on its own. The portal keeps only that a person answered, so nobody answers twice.
- **Who reads it:** the people who already read every member record (HR Lead, Council, Managing Trustee). Averages only, after it closes, and only for groups with 5 or more answers. When the groups too small to show come to 1 to 4 answers together, the overall figure is held back too, or it could be used to work them out. Someone with no primary department counts under "No department".

## Applicant tracker and interview booking (migration 20270203000100). Status: **built**

The owner signed off the plan below on 1 Jan 2027 with all four recommended answers. Nothing is public until HR opens a round on the Applicants page.

### What it solves
Every applicant hears back within 5 days of their interview, including rejections (HR Director KPI 1), and interview times are agreed without message chains.

### How it would work
1. **Open a round:** HR names it, picks the departments and sets the dates.
2. **Apply:** a public form with name, email, city, age band, department, why they want to join, and a link to their work. Protected against spam the way the volunteer sign-up is.
3. **Review:** the round shows as columns: New, Shortlisted, Interview, Decision, Closed. Two reviewers fill in the same short scorecard, each before seeing the other's.
4. **Book:** interviewers mark their free times. A shortlisted applicant gets a private link and picks one. The link shows times only, never who else applied.
5. **Decide:** a 5-day timer starts after the interview. Late ones show in **Needs you**. A rejection needs a kind, ready-made message that HR can edit.
6. **Join:** accepting someone fills in **Invite a member**, so nothing is typed twice.

### Who would see what
| | HR Lead | Department HR | Interviewer | Council, Managing Trustee | Everyone else |
|---|---|---|---|---|---|
| Applications | All | Their departments | Only people they interview | All | None |
| Scorecards | All | Their departments | Their own | All | None |

### Decisions (owner, 1 Jan 2027: the recommended answer to each)
1. **Under-18 applicants.** *Recommended:* allow them with a parent's consent by email, the same rule as the Volunteer Portal. *Other:* 18 and over only.
2. **How long to keep people who did not join.** *Recommended:* delete their details 6 months after the round closes. *Other:* 12 months.
3. **How applicants get their messages.** *Recommended:* email sent by the portal in the same way as invitations, if the free daily limit allows. *Other:* HR copies the message into WhatsApp or email.
4. **Who may read applications.** *Recommended:* the table above.

### How it was built
- **Applying** (`/apply`): the applicant signs in with Google, which proves the address is theirs, as in the Volunteer Portal. One application per round. They get no member account.
- **Interview times:** the email links to the applicant's own page, where they sign in with the same Google account. The plan said a private link; signing in means a forwarded email gives nothing away. The page shows times only.
- **Under 18:** nobody at Project Kitab sees the name or the answers until a parent agrees; HR sees a count. This is stricter than the Volunteer Portal, which lets someone start while a parent is being asked. One reminder after 3 days, deletion after 30 days without an answer, and at once when a parent says no or withdraws.
- **Managing Trustee:** the same access as the HR Lead and the Council (owner, 1 Jan 2027, migration 20270206000100). The first release left them out, because the approved table did not name them.
- **Scorecards:** HR, Department HR and the Council see the other scorecard after filling in their own, or once two are in. An interviewer only ever sees their own. Accepting needs two.
- **Interviewers** can be any active member. They see the people booked with them, without the email address. The meeting link is one they make themselves (D11).
- **Emails** go with the hourly mailer (GitHub sometimes runs it hours late: gaps of 5 to 7 hours were seen on 31 Dec 2026), at most 300 a day about applications, because Gmail's limit is shared with invitations. HR sees on each application whether an email went.
- **Deletion:** people who did not join go 6 months after their round closes, with their scorecards and their sign-in. The application of someone who did join is kept.
- **Records:** opening an application is written to the audit log by ID. The log never holds an applicant's name or address.
