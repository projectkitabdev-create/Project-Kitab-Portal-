# Feature D: Partner register

Status: **signed off by the owner on 8 Dec 2026** (every proposal under Decisions accepted). Built from `pr-outreach.md`,
`integrated-operations.md` (colleges), `expansions.md` (city partners), `volunteer-management.md`
(university partners, site coordinators) and `executive-council.md` (MoUs are a board matter). The old
Apps Script build had no partner register; this is new.

## What it replaces
Today partners live in personal spreadsheets, chats and inboxes. Nobody can see who owns a school, when
it was last contacted, or whether Volunteer Management agreed to the dates PR promised. Feature D keeps
one record per partner, with one owner, a stage, a next step with a date, and a log of every contact.

## A partner
- **Name, type and city.** Type: school, NGO, college or university, company, community group, media
  outlet, government body, other. City is free text for now; feature G (places) will link it to a place.
- **One owner:** an active member of PR and Outreach, Integrated Operations or Expansions. Ownership can
  be handed over, with a note, and the handover is logged.
- **Stage** (from `pr-outreach.md`): 1 Identify, 2 Research, 3 First contact, 4 Meeting, 5 Proposal,
  6 Agreement, 7 Launch, 8 Active, 9 Review. Plus **Closed** (from any stage, with a reason: not
  interested, no capacity, went quiet, ended by us, ended by them). A closed partner can be reopened.
- **Next step and its date.** Every open partner below Active has one. This is what the Monday pipeline
  review walks through.
- **Contacts at the partner:** name, role, phone and email, and whether they are the site coordinator.
  These are outside people's details, so fewer people see them (see "Who sees what").
- **What we do together:** age groups, number of children, the volunteers they need, and preferred days.
  No child's name or details are ever stored.

## The interaction log
Each entry is a call, meeting, email, visit or message: the date, who from our side, one line on what
happened, and the next step. **Rules from the PR document:**
- A contact is logged **the same day** (the date can be today or yesterday; older dates are allowed but
  flagged "logged late").
- After a **meeting**, the next step must be due within **3 working days**.
- An **Active** partner needs a logged check-in at least **monthly**; after 31 days without one, it shows
  as "check-in due" to the owner and the PR head.

## Stage rules the portal enforces
| Move | Needs |
|---|---|
| Add a partner (stage 1) | A duplicate check: partners with the same or a very similar name in the same city are shown first, and the adder confirms it's new |
| 2 Research onward | An owner |
| 3 → 4 and later | At least one logged contact |
| 5 Proposal → 6 Agreement | **Capacity confirmed by Volunteer Management** when volunteers are involved: a volunteers request (feature B) linked to this partner and accepted by VM, for at least **1.5×** the volunteers the partner needs |
| 6 Agreement → 7 Launch | The agreement recorded: written confirmation (a link), or an **MoU approved by the board** (below) |
| 7 Launch → 8 Active | The launch checklist ticked: Volunteer Management, Curriculum (age groups and language), Expansions if it's a new city, Social Media announcement (only with the partner's consent, or "not announcing") |

A stage can always move back one step with a note (for example a proposal that needs rework).

## MoUs go to the board
An MoU is one of the three board-direct matters. From stage 6 the owner can **send the MoU for board
approval**: it creates a Council decision (category *partnership*) through the existing Council tools,
with a link to the draft. When the Council approves it, the partner shows "MoU approved"; the owner then
adds the **link to the signed copy** and the date it runs until. The portal reminds the owner 30 days
before an MoU ends. The signed file itself is kept in the organisation's shared drive, not in the portal.

## Who sees what
- **Every member of PR and Outreach, Integrated Operations and Expansions** sees the whole register:
  names, types, cities, stages, owners, next steps and the log.
- **Volunteer Management heads** see partners at stage 5 and later (they staff the drives), and partners
  linked to their requests.
- **Contacts (phone and email)** are seen only by the owner, the heads of PR and Outreach, Integrated
  Operations and Expansions, Volunteer Management heads for partners at stage 7 and later, and the board.
- **The board and HR** read everything. Everyone else sees nothing.
- **Who changes what:** the owner moves the stage, logs contacts and edits the record; the heads of the
  three departments and the board can do the same for any partner and reassign owners. Every change is
  in the audit log.

## Links to the rest of the portal
- **Requests (B):** a partner introduction or volunteers request can name the partner.
- **Drives (C):** a drive can name its partner, so the partner's page lists its drives and turnout.
- **Issues (E):** a partner complaint can name the partner; one that could go public goes to the board as
  a reputation issue, as today.
- **KPIs (F):** two new counted numbers for PR: *contacts logged the same day* and *active partners
  checked in this month*, plus *new partners* and *conversion by stage* as tracked numbers.

## Build plan (after sign-off)
1. One migration: partners, partner contacts, interactions, stage history, the launch checklist and MoU
   fields; the links from requests, drives and issues; role groups for who sees what.
2. `api.*` functions to add, edit, hand over, move stage, close and reopen, log an interaction, send an
   MoU for approval and record the signed copy. Tests for each, allowed and blocked.
3. A **Partners** page in the Geometry Box style: the pipeline by stage, "needs attention" (overdue next
   steps, check-ins due, MoUs ending), each partner's record with its log, and the add form with the
   duplicate check.
4. The two KPI numbers for feature F, and a PARITY row.

Not in the first version: the press-release approval flow and the media coverage log (proposed below as
a follow-up), bulk import from spreadsheets, and maps.

**Press releases and the coverage log (built 16 Dec 2026, migration 9200, decision 5):** a **Press**
page. PR and Outreach members draft (the draft is a link in the shared drive) and send it to Content
Writing, who pass it to the Council once it is edited and fact-checked, or send it back with a note. The
Executive Council or the Managing Trustee approves or sends back. Only an approved release can be
marked distributed. PR logs coverage (outlet, date, link, tone, and the release it came from); Social
Media members see the coverage log, and are told about each new piece, for reposting. The board and HR
read everything. Every step is in the audit log.

## Decisions (owner, 8 Dec 2026: every proposal accepted)
1. **Who owns partners:** members of PR and Outreach, Integrated Operations and Expansions (proposed), or
   PR and Outreach only?
2. **Contacts' visibility:** limited as above (proposed), or open to everyone who sees the register?
3. **The capacity rule:** block stage 6 until Volunteer Management accepts a volunteers request for 1.5×
   the need (proposed), or only warn?
4. **MoU files:** keep a link to the signed copy in the shared drive (proposed, free and no storage in
   the portal), or upload the file to the portal's private storage?
5. **Press releases and the coverage log:** a separate small feature after D (proposed), or part of D?
6. **Existing partners:** the owner or PR head enters current partners by hand once D is live (proposed),
   or should there be a one-off spreadsheet import?

## Outreach tools (1 Jan 2027, migration 20270207000100)
Asked for by the owner ("build PR and outreach"), from the list of free tools for each department. No new
account, key or cost, and no new access: each tool shows only what the register already shows that person.

| Tool | What it does | Runs on |
|---|---|---|
| **Find partners nearby** | Schools, libraries, NGOs and colleges within 1, 2 or 5 km of a point, nearest first, marked when the name is already in the register. "Add as partner" fills in the form and saves the pin | OpenStreetMap's free search (overpass-api.de, about 10,000 searches a day). It receives the point and what to look for, never who asked |
| **Write a message** | Five messages with the names filled in, opened in WhatsApp or email. The member sends it, then logs it in one press. None promises dates, volunteers or money | Our own code |
| **Scan a business card** | Fills in the partner and the person from a photo. A person checks every field | Tesseract, on the device. The photo is not uploaded or kept. Reads English letters only |
| **Map pin and Plan visits** | Up to 8 partners in the shortest order, opened as a route in Google Maps. Distances are straight lines, not roads | Our own code |
| **News searches** (Press) | Links to Google News and Bing News for our name | Links a person opens |

**Not built:**
- **Automatic press alerts.** Google's and Bing's news feeds forbid automatic use, and GDELT, the free one
  that allows it, refused every test request on 1 Jan 2027.
- **Online signing of agreements.** It would send partners' names and emails to an outside company
  (Documenso), so it needs the owner's yes and its own plan.
