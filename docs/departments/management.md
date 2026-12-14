# Management (directors, managers, assistant managers): proposed workflow

Status: **proposed by Claude on 2026-12-02 at the owner's request.** It is built from the rules already
in the HR, Integrated Operations, Content Writing and Volunteer Management documents, so every
department is run the same way. It needs the Executive Council's sign-off.

## Who does what
| Level | Accountable for | In practice |
|---|---|---|
| **Director** | Outcomes | Sets the month's priorities and KPIs; takes decisions passed up; reports upward; owns hiring for the department |
| **Manager** | Execution | Assigns and reviews work, approves hours, settles most issues, keeps the records current |
| **Assistant Manager** | Support | Reviews first drafts, runs standups when the Manager is away, supervises interns, looks after new members |

The rule from the Integrated Operations plan: **most issues are settled at Manager level, before they
reach the Director.**

## The weekly rhythm (every department)
| When | What | Standard |
|---|---|---|
| **Monday** | Plan | Every task for the week has **one owner, a deadline and an expected outcome**. Work is spread fairly by availability and interest, not dumped on the same few people |
| **Monday or Tuesday** | Standup (15–20 min) | What's done, what's next, what's blocked. Short notes in the portal |
| **Within 48 h of submission** | Review work | Specific, actionable feedback. Approve, or return with notes |
| **Within 5 working days** | Approve hours | Department managers approve hours (HR only chases). The portal already tracks this deadline |
| **Within 24 h** | First response to any issue | Settle it, or pass it up the ladder with a recommendation |
| **Friday** | Close the week | Tracker current, overdue items flagged with a new date, and wins thanked by name |

## The monthly rhythm
| By | What |
|---|---|
| **2nd** | HR members' department snapshots go to the HR Manager |
| **3rd** | Each department head's **monthly report**: KPIs met or missed (one line each), tasks and hours, active and inactive members, joins and exits, open issues, next month's focus. The numbers are filled in by the portal; the head adds the lines |
| **5th** | Directors review; reports go to the CEO and Executive Council |
| **Last week** | **Month-end KPI review:** each KPI Met or Missed with a reason. Each miss gets a fix, an owner and a date next month |

Every **6 months**, each department reviews its own workflow document and proposes changes.

## Issues: the escalation ladder
**Department head → Integrated Operations Manager → Integrated Operations Director → Board.**
- Settle at the lowest level that can. Pass an issue up only **with a recommendation**.
- Only **money above the board's limit**, **legal or registration matters**, and **reputation or
  safety** may go to the board directly.
- Conflicts, welfare concerns and complaints about people also go to the department's **HR member
  within 48 hours**.
- Volunteers raise drive concerns with their POC, then the VM head (Volunteer Guidelines).

## People
- **New members:** welcomed, added to the group and onboarding started within **7 days** (with HR).
- **Inactive members (6+ weeks):** HR checks in; the manager offers a lighter or different task
  before anyone is removed.
- **Interns:** supervised by a director, manager or assistant manager, who writes an **honest** report
  after at least one month.
- **Growing leaders:** each manager names one member they're preparing as a future lead. This is the
  "grows its own next leaders" phase from the Volunteer Management deck.

## Working across departments
- Requests to another department go **through the portal as a request** (copy, design, volunteers, a
  partner introduction), not as a private message. That way they have an owner, a due date and a
  record.
- The receiving department accepts or sends the request back within **1 working day**. *(Built: the Requests
  page, feature B, migration 2500. Working days are Monday to Friday, India time; holidays aren't modelled.)*
- Disagreements between teams go up the ladder. They don't go to the board directly.

## Management KPIs *(proposed, apply to every head)*
1. Every task has an owner, a deadline and an outcome (spot-checked monthly).
2. ≥90% of submissions reviewed within 48 h.
3. ≥95% of hours approved within 5 working days.
4. A first response to every issue within 24 h; zero unauthorised escalations.
5. The monthly report is on time, and the month-end review is held.
6. **Tracked, not scored:** active vs inactive members, and how evenly work is spread.

## Needs you *(built 9 Dec 2026, migration 6200)*
Leaders should not have to go looking for what waits on them. `api.my_needs()` returns, for the signed-in member, one row per kind of thing waiting (`{key, count, oldestAt}`), counted with the same rules as the pages they lead to: submissions and volunteering entries to review, requests sent to a department they head, open issues at a level they handle, leave to decide (HR), Council votes and sign-offs not yet given, onboarding runs to sign off, conduct notes awaiting HR, reports and KPI sets to review, workflow approvals, interns with no report for 30 days, drives in the next two days with no briefing, and new volunteers older than three days with no welcome. The member's own items never count. The rail shows these under "Needs you" and Today shows them as its first group of tiles; both refresh after every page change, save or return to the window.

## Portal features needed
A **manager dashboard**: the team's tasks, overdue items, submissions waiting more than 48 h, hours
waiting more than 5 days, inactive members and open issues. Also the **monthly report and KPI review**
(feature F), the **issue tracker** (feature E) and **cross-department requests** (feature B).

## Department-specific roles (spec, 11 Dec 2026)
Directors, managers, acting managers and division directors stay appointed per department, and the portal
names the department with the role everywhere ("Director of Graphic Design"). The owner kept decision R6: department
heads still see everyone's leave. Full spec,
including the new Department HR role: `human-resources.md`, "Department-specific roles".

## Executive Council titles (spec and build, 11 Dec 2026; migration 6700)
The owner asked for Executive Council titles that are "there in name" and change no one's powers.
- **Titles:** Chief Executive Officer, Strategy Director and General Secretary exist from the start. The Council
  can add more (for example Treasurer) and retire ones no longer used.
- **Names only:** a title grants no capability, sits in no role group and changes no RLS. Titles live in their own
  tables (`council_titles`, `member_council_titles`), apart from roles, so no permission check can see them.
- **Where they show:** the holder's profile ("Council title"), the front of their member card (the title replaces the
  role line) and the Members list (before their roles). The Council page lists every title and its holder.
- **Decisions (owner, 11 Dec 2026):**
  1. Any Executive Council member creates, gives, takes away and retires titles directly, with a reason
     (10+ characters). No vote, because titles grant nothing. Every change is audited and the holder is told.
  2. Only active Executive Council members can hold a title. Ending someone's Executive Council role, or their
     membership, ends their titles. Managing Trustees do not hold titles.
  3. One holder per title. Giving a title to someone else ends the previous holder's.
- **Also:** a Council member cannot give a title to themself; another Council member does.
- **Where:** Council → Council titles (**Give title**, **Take title away**, **Retire title**, **Add a title**).

## Managing Trustee has the Council's powers (owner decision and build, 11 Dec 2026; migration 6900)
The owner asked whether the Executive Council and the Founder / Managing Trustee have the same powers and level of
authority. They did not: the Council held 20 capabilities and the Managing Trustee 4. The owner decided they should match.
- **Capabilities:** the Managing Trustee now holds every capability the Council holds (HR members, tiers, onboarding
  review, volunteering, the HR audit log, all work, operations, campaigns, and review of managers' and executives'
  volunteering hours).
- **Role groups:** the Managing Trustee joins the two groups only the Council was in. Their own volunteering hours go
  to executive review, and they cannot be put on the no-show list.
- **Named checks:** every check that named the Council role directly also accepts the Managing Trustee: handling
  complaints against HR, managing the no-show list, onboarding review, the operations snapshot, campaigns, and
  creating, giving, taking away and retiring Council titles. The Trustee is told about the same submissions.
- **Unchanged:** Council membership. Only Council members vote on resolutions, appointments and policy, count towards
  the Council's size and hold a Council title. The final sign-off on major decisions stays with the Managing Trustee.
- **Record:** applied as a role template change and written to the audit log (decided by the owner, not by a Council
  request).

## Page merges (owner decision and build, 12 Dec 2026)
From the 11 Dec audit (plans/audit-2026-12-11.md), the owner chose seven merges to shorten the menu. Nobody gains or
loses access to any data: each tab or button shows to the people who could open the old page.
- **Operations → Dashboard.** The Dashboard has two tabs: **Overview** (every department in numbers) and **Delivery and
  follow-up** (the old Operations page: the snapshot, signals and the follow-up lists). Each tab shows only to the
  people who could open its old page.
- **Getting started → Manual.** The tour is the Manual's first tab, **Overview**; the task-by-task manual is the
  **Manual** tab.
- **Department management → Board.** On a department's Board, reviewers get a **Review** tab (submissions waiting, with
  Approve and Request changes) and leads get a **Team** tab (every assignment with Cancel, the follow-up flags and the
  roster). "Review N submissions" on the Board opens the Review tab.
- **My contribution → Volunteering.** Volunteering has **Hours** and **My record**. Volunteering is in everyone's menu
  now, because everyone has a record; members without hours rights see only My record.
- **Welcome and Journey → Volunteer pipeline.** One Drives view: stage 1, Welcome; stage 2, The journey.
- **Joint onboarding** left the menu. Hosts start it from **Start joint onboarding** on Members, the Dashboard or
  Campaigns, whichever of those they can open.
- **Places** shows in the menu only for the places register's people (the places board and heads), department heads,
  Integrated Operations and the board. What the database lets a member read is unchanged.
- **Old addresses still work:** /operations, /management, /guide and /contribution redirect to their new tab, and so do
  old Welcome and Journey links. Pins to a moved page follow it.

## Page-weight pass (audit, 12 Dec 2026)

The audit of 11 Dec found Council and Drives about 2,900px tall on a laptop and the same counts said several times
over. What changed:

- **Forms fold behind one button.** On Council, each resolution shows "Vote", each request "Review" (or "Sign off or
  decline" for the Managing Trustee) and a pending policy "Review the proposal"; the note box opens with the button,
  and Cancel folds it. A past drive shows "Give feedback" instead of an open rating and two text boxes.
- **Council** drops its four summary tiles. The appointments heading says how many are pending, and a line under
  Resolutions says how many are open, how many wait for your vote, and how many wait for the Managing Trustee. The
  System health check moves to Administration, shown to Council members (it needs their rights).
- **Drives** drops its four summary tiles, which repeated the list. Your hours are on Volunteering.
- **Dashboard** keeps three tiles, the ones someone has to act on: Overdue, Waiting for review and Requests open.
  The other counts move into the People and "Work and hours" cards.
- **Home** says what needs you once. The header line no longer lists it; on a laptop the rail's Needs you does,
  and on a phone, which has no rail, the Needs you rows under "Also yours" still do.
- **Fonts:** Newsreader loads in one weight (600) instead of three. The Focus clock and a drive card's day use
  Bricolage at 400.

## Member card: many departments (12 Dec 2026)

The front names at most two departments, primary first; with three or more it names the primary and adds "+N more". Long names end in an ellipsis on one line. The back lists up to three names and "and N more"; Profile and Verify list them all. Before this, a member in five or more departments pushed the member ID and tagline off the card.

## Phone setup: Home Screen, then notifications (12 Dec 2026)

Owner request. Phones only (a touch screen whose shorter side is under 600px); tablets and laptops are unchanged.

- **In a phone browser**, the first screen after signing in shows how to add the portal to the Home Screen: Share, Add to Home Screen on iPhone; an Install button, or the menu steps, on Android. It shows at every sign-in or reconnection until the member has opened the portal from the Home Screen once. The installed app records that against the member (`public.app_installs`, `api.mark_app_installed`, migration 7100) because on iPhone the browser cannot see the app's storage.
- **In the installed app**, the first screen is Turn on notifications, until this device has them on. If the phone has blocked them, it says where to allow them.
- **Not now** skips a screen for this visit only. If anything fails to load, the portal opens anyway.
- Order: phone setup, then the joint onboarding lobby and the first-sign-in intro, then the portal.

## Portal banner (13 Dec 2026)
The owner asked for an announcement banner across the whole portal that runs for 24 hours and "loops like an escalator".
- A gold strip with dark text sits at the top of every page, under the phone header. The text scrolls left without end, so the loop never shows a join. Hover or keyboard focus pauses it. With reduced motion, the text stands still and wraps. Screen readers hear the text once.
- It is set in **Members → Portal banner**. The card has the text (up to 200 characters), a live preview, and "Take it down now" while one is showing.
- Who may post: Integrated Operations and its director, department and division directors, the Executive Council and the Managing Trustee (role group `banner_poster`, migration 7200). Posters without access to member records see only the banner card on the Members page.
- One banner at a time. A new one replaces the one showing. Each one ends on its own 24 hours after it goes up. Posting and taking down are audited; 10 posts a day per member at most.

## Invite emails (13 Dec 2026)
The owner asked for free emails to invitees: one when the invite is made, and reminders until they sign in.
- **How it runs:** a GitHub Action (`.github/workflows/invite-emails.yml`) runs every hour and sends from the admin Gmail account over Gmail SMTP with an app password (`integrations/invite-emails/mailer.mjs`). Free: about 720 Actions minutes a month, well within Gmail's 500 emails a day.
- **When:** the first email within the hour of the invite; reminders 2 days and 7 days after it, and 3 days before it expires. Never more than one invite email and three reminders, never two within 36 hours, and a failed send waits 6 hours before it tries again.
- **Stops** when the person signs in, the invite is cancelled or expires, or HR presses **Stop emails** in Members → Invitations. **Email again** sends one more at the next run (and turns emails back on).
- **Members → Invitations** has an Emails column: when the invite went, how many reminders, and whether emails are stopped.
- **Privacy:** the repository is public, so the Actions log shows counts only. The database keeps when each email went and a short error code, never the message. Members cannot call the mailer's functions (migration 7300).
- **Owner setup (once):** turn on 2-Step Verification on the admin Gmail, create an app password (Google Account → Security → App passwords), then add the repository secrets `GMAIL_USER` and `GMAIL_APP_PASSWORD` (Settings → Secrets and variables → Actions). `SUPABASE_DB_URL` is already set for backups. Until the Gmail secrets exist, the job runs and sends nothing. To test, run the workflow by hand with "Count what is due, send nothing".

## Organisation leads read every department (owner decision and build, 14 Dec 2026; migration 8400)

Owner decision: four groups oversee the whole organisation, so they read every department's board and records. These are the Executive Council, Integrated Operations (including the Integrated Operations Director), the `campaigns_leadership` role and HR (`hr_admin`). In the portal they are called organisation leads. "Campaigns" here means the `campaigns_leadership` role only, not the Campaigns department's heads.

What organisation leads can read in every department:
- the department board (Workspace), with its tasks and roster;
- department requests, workflow proposals, KPI items and monthly reports;
- issues, except people issues;
- the content calendar, the partner register (with contacts), the places register and campaigns.

On the board, a department picker lists every department and marks the reader's own as "(yours)". With eight or fewer departments, the chips stay.

What does not change:
- **Acting stays with each department.** Reading adds no right to approve, assign, review, settle or edit. Those checks are separate and unchanged.
- **Private HR records stay with HR and the Council.** These are leave, check-ins, conduct notes, complaints, people issues, onboarding, volunteering and internship records.
- **Message groups are a separate change.** Organisation leads read and post in every message group, and there is a new Management group: the organisation leads plus every department director and manager. That change is built with messaging (see `docs/MESSAGING.md`).

Build:
- `app.is_org_lead()`.
- The Integrated Operations Director gets `work.read.all`. Integrated Operations, its Director and HR get `campaigns.read.all`.
- Campaigns leadership joins the `partner_reader` and `places_reader` role groups. Integrated Operations, its Director and Campaigns leadership join `kpi_report_reader`.
- The content calendar, KPI item, workflow proposal, issue and campaigns read checks let organisation leads in.
- The grant is audited as a role template change. Tests are in `tests/99_org_lead_read.sql`.


## Task types and recurring tasks (owner decisions and build, 14 Dec 2026; migration 8500)

Assign a task on any department board now asks for a **task type** and a **frequency**.

**Task type**
- *One task*: as before. Tick one member for a normal task, or several for a shared task where each keeps their own progress.
- *To-do list*: a list name and 2 to 25 items, one per line. The owner chose bulk assignment: every item becomes its own task, handed in and reviewed on its own. With several members, each member gets every item. The items carry the list's name and their place on it, and each member gets one notification for the whole list, not one per item. A list's items skip the workflow's extra fields; the description is optional.

**Frequency**
- *Does not repeat*, *every day*, *every week*, *every two weeks* or *every month*, with an optional end date. A repeating task needs a first due date, today or later.
- The first copy is issued at once. Each later copy is issued on the schedule: the day after the previous copy was due, whether or not that copy was done (the owner's choice). Unfinished copies stay and show as late.
- Monthly copies keep the first due date's day of the month, clamped to short months (31 Jan, 28 Feb, 31 Mar).
- A free GitHub Actions job (`.github/workflows/recurring-tasks.yml`) runs `app.issue_due_task_series()` every day at 00:05 IST. If the job misses days, copies whose due date has already passed are skipped, not issued late.
- Each copy is issued as the person who set the series up, through the usual assignment rules. If they can no longer assign to the department, or a member has left it, the series stops and they get a notification saying why.
- The board's **Repeating tasks** card lists the department's active series (how often, who, next due date, end date) and any the job had to stop. Leaders stop a series there with a short reason; copies already issued stay.

**Who sees a series**: its members, the person who set it up, and anyone who reads the department's work. Nothing else about who can see tasks changes.

## Google links (14 Dec 2026; migration 8700)
Owner decision D11: Google through links only. No Google sign-in, OAuth or Google Cloud project; the portal never holds a Google key.
- **Docs, Sheets, Slides, Forms and Drive files open inside the portal.** Wherever a link is shown (work evidence, department requests and their deliveries, monthly reports, volunteering hours, content calendar consent and live posts, partner agreements, drive photos), a Google link gets **View here** (or **Edit here** for the member who works on it). It opens Google's own viewer in a side panel, signed in as whatever Google account the browser already uses; Google decides what each person may see or change. **Open in Google** is always there, for files not shared with them or browsers that block Google's sign-in inside another site (Safari, strict privacy settings). Other links open in a new tab as before.
- **Department meeting link (owner, 14 Dec 2026).** Each department board has a **Department meeting** strip with the Google Meet link of the department's regular (weekly) meeting and, optionally, when it happens ("Mondays, 7 pm"). Everyone in the department gets **Join Google Meet**, which opens the meeting in a new tab. The department's Director or Division Director, and everyone above them (Integrated Operations Manager and Director, the Executive Council, the Managing Trustee), and Campaigns leadership (owner, 14 Dec 2026; migration 8900) add, change or remove it; department managers do not. Only `https://meet.google.com/...` links are accepted. Members of other departments don't see it. Drives and events carry no Meet link: weekly meetings belong to the department, not to a drive or event.
- **Add to Google Calendar** on upcoming drives and events (the records with a start and end time): Google's own "new event" page, filled in with the title, time, place and a link back to the portal. The member presses Save there.
- **Your calendar (Profile).** Each member can make a private calendar link and subscribe to it in Google Calendar (Other calendars → From URL), Apple Calendar or Outlook. It lists their open work by due date, the department requests they own (or sent, until someone owns them), their content posts, and the events they are going to or run. It does not list drives while drive features are on hold. Anyone with the link can read it, so **Make a new link** replaces it (the old one stops at once) and **Turn it off** removes it; both are audited. Google refreshes subscribed calendars every few hours. The link stops working if the member's account is not active.
- **Owner setup:** deploy the `calendar-feed` Edge Function once (README, "Calendar feed").
