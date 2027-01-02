# Volunteer Management: workflow requirements

Sources, sent to the owner on 2026-12-02 and summarised here with names replaced by roles:
- the CEO's deck "How to Get Away with Volunteer Management" (four case files: survival, events, growth
  and success);
- the "Volunteer Guidelines" (20 Nov 2026), which apply to **every** volunteer, intern and POC.

Status: **received; drives built (feature C, migration 1700); roles and shifts built (migration 4800); the 3-day welcome built (migration 4900); the briefing pack and check-in by role built (migration 5000); the volunteer journey built (migration 5100); University POCs built (migration 5200); internship reports built (migration 5300).** This is the department that turns everything else into drives:
"Volunteers show up, briefed → drives happen, on time → children learn."

## Roles
- **Location POC** (one per location, from this department): speaks for Project Kitab and owns that
  location's drives from start to finish. The **site coordinator** belongs to the partner and speaks
  for the location.
- **Event POC:** owns one event.
- **University POC:** looks after a set of partner universities, grouped by location.

Locations today: CP and SRM, with Ghaziabad next. New locations come through Expansions
(`expansions.md`).

## Every drive: the four-step plan
| When | Step | What happens |
|---|---|---|
| 7 days before | Spread the word | Drive posted on the on-field group; coordinator reminded; everyone who joins is this drive's list |
| 1–2 days before | Brief | Guidelines, do's and don'ts, the curriculum, every doubt answered. **No briefing, no drive** |
| Drive day | Run | "Reached" and "Left" posted; at most **2 hours** on location; the POC is reachable throughout |
| After | Evidence | Photo link, feedback form, feedback analysed, hours logged for everyone who came |

From the Integrated Operations rules: confirmations go out **48 h and 24 h** before, and attendance is
recorded **the same day**.

**Evidence log:** one row per volunteer per drive, with name, phone, drive (location and date), entry
time, exit time and hours. Hours come from the entry and exit times. If it isn't in the log, it didn't
happen.

## Events (MUN, Volfest and other big days)
3–4 weeks before: get the brief (date, venue, timings, roles, headcount) → 2–3 weeks: call for
volunteers, with backups → 1 week: lock the list, assign roles and shifts, make the event group →
1–2 days: brief everyone (schedule, venue map, dress code, contacts) → on the day and after: check-in
and check-out, POC on site, then photos, feedback and hours.

**Event kit, ready before day one:** role sheet, shift timings, check-in and check-out, backups on
standby, venue map and reporting point, POC and emergency contacts, volunteer ID, then photos, feedback
and hours. Every event is added to the calendar the day it's confirmed. No surprise events.

## Recruitment and growth
- New form fillers are added **every 3 days**, never later than **5 days**. Only recent entries;
  never dig up old ones.
- Recruiting is everyone's job: share the form, make every first drive a good one, and ask new
  volunteers how they heard about us.
- **Journey:** fills the form → added and welcomed within 3 days → briefed, first drive → second
  drive → regular → brings a friend.
- **Four habits:** a personal welcome from the location POC; know them by name and thank them after
  every drive; talk beyond drives; ask regulars to bring one friend.

## Internship programme (university partners)
- Every intern reports to a director, manager or assistant manager, who fills in their internship
  report after **at least 1 month**. Reports are honest ("no grace marks"). An intern unhappy with
  theirs may repeat the internship.
- **Certificate after ≥10 hours** and **LOR after ≥20 hours**, with the exact hours written on them.

## Volunteer Guidelines (apply to everyone)
- **Conduct:** no abusive language; zero tolerance for discrimination (the drive doesn't count, the
  person leaves, no certificate); no harassment; no substances; no promises, money collection or media
  talk without approval; follow the POC and disagree in private.
- **Attendance:** more than **15 minutes late without telling** anyone means the drive doesn't
  count. Mark attendance with the POC on arrival and on leaving. Give at least **24 hours' notice** if
  you can't come. Stay through cleanup.
- **With children:** ask before any physical contact and before individual photos; never post
  beneficiaries on personal social media; share photos only with the NGO.
- **Teaching:** Show (5 min) → Try (10) → Apply (10) → Share (5). Use the learners' own language, and
  note who struggled for the next team.
- **After the drive, within 24 hours:** feedback form, photos to the POC or shared folder, issues to the
  POC or the VM team.
- **Certificates and letters** come from **HR**, only when eligibility is met. Attendance, feedback and
  photos are checked first.
- Volunteers sign an **acknowledgement** that they've read and agree to the guidelines.

## Mapping to the current build
| Asked for | Exists today | Gap |
|---|---|---|
| Acknowledgement of the guidelines | Onboarding book with seal | Put the guidelines in the volunteer onboarding template; **the seal is the acknowledgement** (content only, no code) |
| Locations, coordinators and POCs | none | **Sites** register (feature G) for location POCs; **University POCs done** (migration 5200). See "University POCs" below |
| Drives: post, RSVP, confirmations, attendance, evidence log | Volunteering entries | **Drives** (feature C): RSVP list, 48/24 h confirmations, entry/exit check-in, late-arrival and no-show rules, hours generated from attendance |
| Feedback form and analysis | Built (feedback form; per-drive summary and reminders in migration 6300) | A built-in drive feedback form, with a per-drive summary for the POC (replaces the "[add link]" placeholder) |
| Photo link | none | A per-drive link field (Drive or another free folder). Uploads in the portal are an owner decision (storage) |
| Events with roles and shifts | Drives (feature C) | **Done** (migration 4800): roles, shifts and backups on any drive or event. See "Roles and shifts" below |
| Briefing before every drive | "Mark briefing done" | **Done** (migration 5000): a briefing pack per drive, sent to everyone going. See "Briefing pack and check-in by role" below |
| New volunteers in 3 days (5 max) | Member invitations | **Done** (migration 4900): a welcome list with a 3-day timer from the day a volunteer is added. See "Welcoming new volunteers" below |
| The volunteer journey, and asking how they heard | none | **Done** (migration 5100): each volunteer's stage from added to bringing a friend, who needs a nudge, and how they heard. See "The volunteer journey" below |
| Internship report after 1 month | none | **Done** (migration 5300). See "Internship reports" below |
| Certificate 10 h, LOR 20 h | Milestone levels and certificate requests | **Done** (migration 1800): levels 1 and 2 are 10 h and 20 h; requests record the exact hours |
| Teaching method and curriculum | — | Links to the Curriculum Development module repository |

## Roles and shifts (short spec, 8 Dec 2026; built in migration 4800)
From the events plan: one week before, assign roles and shifts and keep backups on standby.

- **A shift** is a role with its own start, end and number of places, plus optional notes ("Registration
  desk, 9:30 to 11:00, 2 places, bring the sign-in sheet"). It can start up to 3 hours before the drive
  and end up to 2 hours after it, for set-up and clean-up. At most 30 shifts a drive.
- **Who plans them:** the drive's managers (its POC, its department's leaders, or organisation-wide work
  authority), while the drive is open and has not ended. It works on events and on ordinary drives; for a
  small drive it is optional.
- **Who goes on them:** only people who said they're going. Each person either has a place or is a backup
  (at most 5 backups a shift). Nobody has places on two shifts at the same time; being a backup on an
  overlapping shift is fine. A backup can be given a place when one is free.
- **Telling people:** a volunteer is told when they're put on a shift, made a backup, taken off, or when
  their shift changes or is removed. On the Drives page they see "Your shift" on the drive's card.
- **Pulling out:** saying "Can't come" takes the volunteer off every shift of that drive. If that leaves a
  place empty, the POC is told, with how many backups that shift has.
- **Who sees what:** every member sees the shift roles and times, like the drive itself. Who is on a shift
  is seen only by that person and the drive's managers, who already see the register.
- **On the drive desk:** a "Roles and shifts" step between "Spread the word" and "Brief everyone". It is
  done when every shift's places are filled.

Not in this version: locking the list (people can still join until the drive ends, so walk-ins can be
recorded), and hours per shift (hours still come from entry and exit times).

## Welcoming new volunteers (short spec, 9 Dec 2026; built in migration 4900)
From the volunteer journey: added and welcomed within 3 days, never later than 5.

- **The clock** starts when HR adds the volunteer to the portal (their invitation), whether or not they
  have signed in yet. A volunteer is due for 3 days, late from day 3 and overdue after day 5.
- **Who is on the list:** regular members (volunteers), invited or active, added in the last 60 days and
  since this feature went live. Nobody added earlier is dug up. Appointed roles are not on it.
- **Who sees it and records welcomes:** members and heads of Volunteer Management, the board, and HR.
  The list shows each volunteer's name, department, date added and whether they've signed in; not their
  email (owner's sign-off, 9 Dec 2026). Nobody records their own welcome.
- **Recording a welcome:** how (a call, a message, in person or at a drive) and an optional note.
  Whoever recorded it can undo it; so can a VM head, the board or HR.
- **Telling the team:** when a volunteer is added, the VM team is told, with the date to welcome them by.
  The Drives page tells the team how many are waiting and how many are overdue, with a link to the list.

Not in this version: the volunteer form itself (it stays outside the portal, so "added within 3 days of
filling the form" is still HR's habit), and reminders on day 3 and day 5 (the portal has no scheduled
jobs; the list and the Drives page show who is late instead).

## Briefing pack and check-in by role (short spec, 9 Dec 2026; built in migration 5000)
From the four-step plan ("No briefing, no drive") and the event kit: before a drive, everyone going
needs the same short pack, and on the day the POC needs to see which roles are covered.

- **The pack:** where to report (place and time), a map link, what to wear, what to bring, who to call
  on the day, the drive's group link and anything else (do's and don'ts, the curriculum, answers to
  questions). Where to report and who to call are required.
- **Who writes it:** the drive's POC and its department's leaders, while the drive is open and before it
  ends. "Mark briefing done" stays off until the pack exists.
- **Who reads it:** the drive's managers and the people going. It can hold a phone number, so it is not
  shown to every member the way the drive itself is.
- **When it reaches people:** marking the briefing done sends everyone going a notice, and the pack
  appears on their drive card (open by default in the last 48 hours). A change after that sends one
  "Briefing changed" notice to everyone going.
- **Check-in by role:** on the drive desk the register is grouped by shift: each role with its times,
  "N of M arrived" and its backups by name. Once a shift has started, a role short of people says how
  many places are not covered and who the backups are. People going without a role are listed last.

Not in this version: a read receipt for the briefing (the 48 h and 24 h confirmations already show who
is still coming), and a briefing template per location (the Places register can add one later).

## The volunteer journey (short spec, 9 Dec 2026; built in migration 5100)
From "Recruitment and growth": fills the form, added and welcomed, first drive, second drive, regular,
brings a friend; and "ask new volunteers how they heard about us".

- **Who is on it:** every volunteer (regular member, invited or active) added since the welcome list
  started. Nobody added before then: "never dig up old ones".
- **Who sees it:** the same people as the welcome list (owner, 9 Dec 2026): the Volunteer Management
  team and its leaders, the board and HR. It shows each volunteer's stage, drives attended, last drive,
  how they heard and who brought them. No email or phone.
- **Stages:** added, welcomed, first drive (1 counted drive), second drive (2 or 3), regular (4 or
  more) and brought a friend (someone who names them as the friend who brought them is now a member).
- **Needs a nudge:** listed first, with the reason: welcomed but no drive after 2 weeks; one drive and
  none for a month; two or three drives and none for 6 weeks; a regular with none for 2 months. A
  volunteer not yet welcomed is left to the welcome list.
- **How they heard:** a friend, social media, their university, an event, seeing a drive, the website,
  or something else. With "a friend", the friend's Member ID (from their ID card) can be added, so the
  team never needs the member list to record it. Anyone who sees the journey can record or correct it.

Not in this version: an automatic nudge notification (the list is the prompt), a source question on
the sign-up form itself, and counts over time for the monthly report.

## University POCs (short spec, 9 Dec 2026; built in migration 5200)
From "Roles": a University POC looks after a set of partner universities, grouped by location.

- **What it is:** a Volunteer Management member named on a college or university partner in the
  partner register. One POC can look after several colleges; each college has at most one.
- **Who names them:** Volunteer Management heads and the partner heads, from the proposal stage (5),
  where Volunteer Management heads already see a partner, and while the college is open. The POC is
  told, and so is the one they replace. The change is kept in the partner's history.
- **What the POC sees:** the colleges they look after, and no other partner: stage, owner, next step,
  volunteers needed, preferred days and drives. The college's contacts show from launch (stage 7) while
  it is open, the same rule as Volunteer Management heads (owner, 9 Dec 2026).
- **The list:** "University partners" under Drives, grouped by city, with "No POC yet" marked and the
  count of colleges without one. Volunteer Management heads, the register, its heads, HR and the board
  see every college from stage 5; a POC sees their own.

Not in this version: the POC logging contacts in the register (they tell the owner), and interns
linked to their university (part of internship reports).

## Internship reports (spec signed off by the owner on 9 Dec 2026 with every recommended answer; built in migration 5300)
From "Internship programme": every intern reports to a director, manager or assistant manager, who
fills in an honest internship report after at least 1 month; an intern unhappy with it may repeat the
internship. This changes who sees member data (a supervisor sees an intern's hours and report), so it
waits for sign-off.

**The internship.** An internship is a record on a member: their university (a partner college, or
typed in if the college is not in the register), the start date, a planned end date, and one
supervisor. A member can have one open internship at a time; a repeat is a new internship.

**The supervisor.** A director, manager or acting manager of the intern's department. (There is no
"assistant manager" role in the portal yet; see decision 3.) The supervisor can be changed, with a note.

**The report** (written by the supervisor, from 30 days after the start):
- the period it covers, and the intern's **counted hours** and **drives attended** in that period,
  filled in by the portal from the volunteering record and the drive register (not typed);
- four areas, each rated *needs work / meets / strong / outstanding* with a one-line reason:
  reliability (on time, kept commitments, 24 h notice), quality of work, communication, and
  teamwork and conduct (the Volunteer Guidelines);
- what went well, what to work on (both required, at least a sentence each);
- an outcome: **completed** or **repeat recommended**.

**Honest, then locked.** Once sent, the report cannot be edited. HR can reopen it with a reason, and
the reopening is kept in the audit log. The intern sees the whole report as soon as it is sent.

**Reminders.** The supervisor is told when the internship opens, with the date the report is due (day 30).
From day 30 it is listed under "Reports to write"; from day 37 it shows as overdue to the supervisor and
the department heads. The intern can see the due date. (The portal has no scheduler, so there is no
separate message on day 30.)

**Repeat.** An intern given "repeat recommended", or unhappy with a completed report, can ask HR to
open a new internship. The first report stays on record; it is not replaced.

**Not in this version:** a printable report or letter for the university (decision 5), interns'
certificates (the 10 h and 20 h certificates already cover them), and self-assessment by the intern.

### Decisions (owner, 9 Dec 2026: every recommended answer)
1. **Who opens an internship and names the supervisor:** HR (recommended), or HR and the head of the
   intern's department.
2. **What the supervisor sees:** the intern's counted hours and drives *for the internship period
   only*, and the report they write (recommended); or the intern's full volunteering history.
3. **Assistant managers:** supervisors are directors, managers and acting managers for now
   (recommended), or add an "assistant manager" role first.
4. **The University POC:** sees whether each intern from their college has a report and its outcome,
   not its text (recommended); or nothing; or the full report.
5. **The university:** nothing leaves the portal in this version (recommended); or a printable PDF of
   the sent report that HR can download and send.
6. **Who else reads reports:** HR and the board (recommended); the intern's department head too.

## Conduct on a drive (spec signed off by the owner on 9 Dec 2026 with every recommended answer; built in migration 5400)
From "Volunteer Guidelines": no abusive language; zero tolerance for discrimination (the drive doesn't
count, the person leaves, no certificate); no harassment; no substances; no promises, money collection
or media talk without approval; ask before physical contact or individual photos of children; never
post beneficiaries on personal social media. Today a breach is only reported in person. This records
it against the drive, so the consequences in the guidelines happen and are kept. It changes who sees
member data (a conduct record about a volunteer), so it waits for sign-off.

**Recording.** The drive's managers and anyone checking people in on the day can record a conduct
note against a volunteer at that drive, on the day or up to 48 hours after it ends. A note has:
- a **category**: abusive language, discrimination, harassment, substances, unapproved promise /
  money / media, children's safety or photos, ignoring the POC, or other;
- a **severity**: *reminder* (a word on the day, nothing more) or *serious*. Discrimination,
  harassment, substances and children's safety are always serious;
- what happened, in a few factual lines, and whether the person was **asked to leave**.

**What happens.**
- A *reminder* is kept on the drive record; the volunteer is told, in neutral words.
- A *serious* note: the drive does not count for that volunteer (no hours, attendance shows
  "not counted: conduct"); the Volunteer Management heads and HR are told; the volunteer is told the
  drive won't count and that HR will be in touch.
- **Zero tolerance** (discrimination; see decision 2 for the rest): the note also **holds the
  volunteer's certificates and letters** until HR decides.
- **HR decides** each serious note within 7 days: *upheld* (hold stays, and HR may remove the person
  from the volunteering programme, which the portal already supports), *upheld, no further action*, or
  *not upheld* (the drive counts again and any hold lifts). The volunteer sees the decision and can
  reply once in writing before HR decides.

**No naming children.** Notes never name a child or beneficiary; the form says so.

**Not in this version:** conduct by members outside drives (that stays with Complaints), appeals beyond
HR (the Complaints route covers them), and police or legal escalation (handled outside the portal).

### Decisions for the owner
1. **Who can record a note:** the drive's managers and the people checking in on the day
   (recommended); or the drive's managers only.
2. **Which categories hold certificates:** discrimination, harassment, substances and children's
   safety (recommended); or discrimination only, as the guidelines say word for word.
3. **What the volunteer sees:** that a note exists, its category and outcome, and HR's decision, but
   not who wrote it (recommended); or the full text and the writer.
4. **Who reads notes:** the drive's managers (for their drive), Volunteer Management heads, HR and the
   board (recommended); or HR and the board only.
5. **How long notes are kept:** reminders for 12 months, serious notes for good (recommended); or
   everything for good.

### How it was built (migration 5400)
- "The people checking in on the day" are the members on a shift at that drive (any shift role), plus
  the drive's POC and managers. They record from 2 hours before the start to 48 hours after the end, on
  the new Conduct notes page (`/conduct`); shift members get a "Record a conduct note" link on the drive.
- A serious note sets the volunteer's attendance to "not counted: conduct" and rejects its hours entry,
  including when the drive is closed after the note. *Not upheld* puts both back.
- The certificate hold refuses new certificate requests and dispatching one while a hold-category note
  is with HR or upheld. *Upheld, no further action* lifts the hold; the drive still does not count.
- Reminders older than 12 months are no longer shown to anyone; nothing is deleted.

## Drive weather (short spec, 2 Jan 2027; no migration)

A drive with a map pin shows the forecast for its own hours, from 7 days before until it ends.

- **Where:** on the drive's card for everyone, and on the drive desk, which adds what to do about a warning. Drives without a
  pin show nothing on the card; the desk says to add one.
- **The hours:** from one hour before the start, when people travel, to the end.
- **Warnings (our own limits, not an official alert):** thunderstorm possible; heavy rain likely (15 mm in all, or 7.5 mm in an
  hour); rain likely (2 mm, or 0.5 mm with a 60% chance); very hot (feels like 41°C, or 40°C measured); hot (feels like 37°C).
- **Source:** Open-Meteo, free for non-profit sites without adverts or subscriptions, under 10,000 requests a day, no key. Its
  terms ask for a link beside each forecast. If the portal ever carries adverts or paid subscriptions, this must be looked at again.
- **Privacy:** the browser sends the drive's hours and its pin rounded to about 1 km. No title, name or account goes with it.
  Open-Meteo sees the device's internet address, and keeps its logs for 90 days.
- **Not built:** nobody is sent a notice, and the Volunteer Portal does not show it yet.

## Feedback summary (short spec, 9 Dec 2026; built in migration 6300)

The drive desk's "Photos and feedback" step shows the POC and the department's managers what the people who came
thought, and lets them chase the ones who have not replied.

- **Response rate:** "4.2 out of 5 from 6 of the 9 who came (67% replied)". Who came means everyone checked in on the register.
- **Spread:** one bar per rating from 5 down to 1, scaled to the most common, with the count beside it.
- **Low ratings first:** ratings of 2 or less are called out, and the comments table lists the lowest ratings first.
- **Who has not replied:** listed by name under the table. Only the drive's managers see it (they already see the register).
- **Remind them:** one button sends an in-portal notice to everyone who came and has not replied, never to the
  person pressing it. It is open from the end of the drive for 14 days, at most once a day per drive
  (`api.remind_drive_feedback`, migration 6300; `drives.feedback_reminded_at` records the last one). The notice says
  only "How did the drive go?" and the drive's title. Each reminder is audited with the count.
- Volunteers see nothing new: feedback stays private to them and the drive's managers.

## Event timeline (spec signed off by the owner on 11 Dec 2026; built in migration 6500)

From "Events (MUN, Volfest and other big days)": a big event needs its steps started weeks ahead, not
days. Today an event is a drive with `kind = 'event'` and shifts, and nothing tells the POC that the call
for volunteers is due three weeks out. This adds a timeline to every event, counted back from its start.

### The stages
| Stage | Due | Done when | Already built? |
|---|---|---|---|
| 1. Brief in | 21 days before | The event is in the portal with date, venue, timings, details, and a headcount (`capacity`) | Yes: creating the event |
| 2. Call for volunteers | 14 days before | The POC presses **Call for volunteers** (new) | New |
| 3. Roles and backups | 7 days before | Every shift has its places filled, and at least one backup across the event | Shifts and backups exist (migration 4800); the check is new |
| 4. Lock the list | 7 days before | The POC presses **Lock the list** (new) | New |
| 5. Brief everyone | 1 day before | Briefing pack written and marked done | Yes (migration 5000) |
| 6. On the day | The day | 48 h and 24 h confirmations, register by role | Yes |
| 7. After | Within 24 hours of the end | Closed with hours, photo link, feedback | Yes (feedback summary in migration 6300) |

### What people see
- **Event desk:** the seven steps of the drive desk become the timeline above for events, each with its
  due date ("due Fri 2 Jan", "3 days late", "done Mon 22 Dec"). Drives keep the four-step plan.
- **Needs you (POC and the department's managers):** one item per event stage that is due within 3 days
  or late, e.g. "MUN 2027: call for volunteers, due in 2 days". It clears when the stage is done. This is
  computed when the page loads (as `api.my_needs` does today), so it needs no scheduled job.
- **Call for volunteers:** sends one in-portal notice ("Volunteers wanted for <event> on <date>") to every
  active member, skipping the person pressing it and anyone already going. Once per event. Everyone can
  still find the event on Drives as today.
- **Lock the list:** after it, a new sign-up joins **on standby**, even when the event is full, and the
  POC is told. Standby does not take a place; the POC moves someone onto the list from the event desk
  when there is one, and they are told. The POC can unlock it while the event is more than 48 hours away.
- **Late events:** an event created less than 21 days before its start shows "Started late: the
  timeline expects 3 weeks" on the desk, and its earlier stages show as late from day one.

### How it is built
- `drives`: new columns `volunteers_called_at`, `list_locked_at` (only ever set on events);
  `drive_rsvps.standby`.
- `api.call_event_volunteers(p_drive_id)`, `api.set_event_list_locked(p_drive_id, p_locked)` and
  `api.promote_event_standby(p_drive_id, p_member_id)`: drive managers only, open upcoming events only,
  rate-limited, audited. `app.event_open_stages` lists the stages not yet done with their due times.
- `api.my_needs` gains an `events` item (call, roles, lock); briefing stays in the `drives` item.
  `api.rsvp_drive` puts sign-ups after the lock on standby and counts places without standby.
  `api.drive_register` returns `standby`.
- Errors: `EVENT_ONLY`, `EVENT_ALREADY_CALLED`, `EVENT_UNLOCK_TOO_LATE`, `EVENT_NOT_ON_STANDBY`.
- Tests: `tests/99_event_timeline.sql`.

### Decisions (owner, 11 Dec 2026)
1. **Events created under 3 weeks out:** allowed, with the "Started late" warning.
2. **Who the call reaches:** every active member (not only the event's department).
3. **Sign-ups after the list is locked:** join on standby, which the POC can move onto the list.
4. **Drives too?** Events only; ordinary drives keep the 7-day / 48 h / 24 h steps.

Not in this version: adding the event to a calendar (next on the list, "calendar auto-add"), the
venue map and emergency contacts (the event kit item after this), and reminders sent by a scheduled job
(the portal has none yet; Needs you covers it).
