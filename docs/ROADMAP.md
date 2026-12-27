# Feature roadmap (after the Geometry Box redesign)

Planning only: nothing here is built until every page is on the new design. Every feature gets a
one-page spec for the owner's sign-off, then migration → RLS → `api.*` → tests → page, and a
PARITY row. Everything must stay on free tiers.

Owner decisions so far are marked **Decided (date)**. Open questions are listed per feature.

## Order

1. Department features already specced: F (monthly reports and KPIs), D (partner register),
   G (places register).
2. Messaging (team conversations and announcements).
3. Google Calendar and Meet, with meetings, minutes and the notetaker.
4. Content calendar (social media), feature H.
5. The drive-day bundle: field check-in and the field volunteer portal, shift sign-up, book ledger.
6. Certificates, handbook shelf, recognition and leaderboard, impact on projectkitab.org, Google
   Forms feedback.

## 1. Google Calendar and Meet

**Decided (7 Dec 2026):** the Project Kitab admin Google account owns all events. It is over three
years old, so heavy invite sending is unlikely to be flagged.

- The portal books events in that account's calendar through the Google Calendar API (free) and
  invites people by email. Each person gets a normal Google invite with RSVP, reminders and, when
  asked, a Meet link (`conferenceData.createRequest`).
- A Supabase Edge Function (`calendar`) holds the account's refresh token as a secret. The owner
  signs in once to grant the `calendar.events` scope; Claude never signs in.
- The Google Cloud app must be set to **In production**, not Testing, or the refresh token expires
  after 7 days. A single consenting account needs no Google verification.
- Each portal event stores its Google event ID, so changes and cancellations update every invite.
- Also: a personal calendar feed (an ICS subscription link) per member, for tasks, drives, leave
  and meetings, with no Google setup.
- Hooks: schedule a meeting (team, department, Council), drive days, joint onboarding, optional task
  due dates.

**Decided (7 Dec 2026):** the admin account is a plain Gmail account. So:

- Meet links still work: the Calendar API can attach one to any event.
- Meet's own recording and transcripts are not available, so the notetaker (section 3) is the only
  way to get minutes.
- Gmail caps how many invites one account can send a day. The portal sends invites in batches and
  falls back to the ICS feed and a portal notification if Google refuses.

## 2. Messaging

**Decided (7 Dec 2026):** no direct (one-to-one) messages; WhatsApp covers those, with its own
safeguards. The portal has:

- **Team conversations**: one per department, campaign and the Council; members are added and
  removed automatically from their roles.
- **Announcements**: one-way, posted by leadership; members tap "Got it", and the sender sees who
  has and has not read them.

Built on Supabase Realtime (free tier: 200 concurrent connections, 2 million messages a month) and
the push notifications that are already live.

**Decided (7 Dec 2026), audit:** HR can open a conversation for audit; audit reports can be read by
the Executive Council and no one else. (Confirmed by the owner, 7 Dec 2026.)

- Messages are never hard-deleted; a deleted message is hidden and kept. Edits keep the earlier
  text.
- Opening a conversation for audit needs a written reason and is itself written to the audit log.

**Signed off (9 Dec 2026):** the full spec is in [MESSAGING.md](MESSAGING.md). Messages are kept 2
years, then archived; images and PDFs up to 5 MB are allowed, images shrunk on upload.

## 3. Meetings, minutes and the notetaker

Agenda → minutes → each action item becomes a Work task, each decision a recorded decision.

Notetaker, free: Google's own Meet transcripts and "Take notes for me" need paid Workspace plans, so
instead:

- A **Record** button on the meeting page captures audio in the browser: the microphone for an
  in-person meeting, or the Meet tab's audio (Chrome on a laptop) for an online one.
- Cloudflare Workers AI (free daily allowance, on the Cloudflare account the portal already uses)
  transcribes it with Whisper, then drafts minutes, decisions and action items.
- A person reviews and approves the draft before anything becomes a task. The audio is deleted after
  transcription. Everyone is told the meeting is being recorded.

Open: confirm that an hour of audio fits the free daily allowance (measure on a real meeting first).

## 4. Content calendar (feature H)

A desk planner in the Geometry Box style: a month or two-week grid of paper day slots. Each post is a
card dragged onto a day; its colour shows the stage (idea → copy → design → approved → posted). A
card opens a drawer with platform, caption, the linked copy and design requests, a consent check
(people in photos, especially minors) and the results after posting. On a phone it is a day list,
with "Move to…" instead of dragging. Deadlines can go to Google Calendar (section 1).

## 5. Drive-day bundle

### Field check-in and the field volunteer portal

**Decided (7 Dec 2026):** wanted, and it needs a field volunteer portal, to be mapped out first.

**Decided (7 Dec 2026):** field volunteers have no portal account today. They are records in the
volunteer management (VM) part of the PR department's database, not portal members.

To map out:

- Default path: a coordinator-led check-in. The site coordinator (a portal member) ticks or scans
  volunteers in and out, and the volunteer needs no account. SMS codes are not free, so phone-number
  sign-in is out.
- Later, optionally: let a field volunteer sign in with Google to see their own hours, linked to
  their VM record.
- What a field volunteer sees: today's site and shift, check in, check out, their hours.
- Check-in by QR (the member card already carries one) turns arrival and departure into volunteering
  hours for review, with no manual logging.

### Shift sign-up

**Decided (7 Dec 2026):** wanted. Drives post slots, members claim them, reminders go out by push,
no-shows are flagged (the no-show list already exists).

### Book ledger

**Decided (7 Dec 2026):** part of the PR department's database, together with volunteer management
(VM: field volunteer records, see above). Books received
from donors, held per place, given out per drive; "books in hands" becomes a real count.

## 6. The rest

### Volunteering certificates

**Decided (7 Dec 2026):** use the existing Canva template. Canva's autofill API needs a paid Enterprise
plan, so instead: export the template from Canva once, with the name and date left blank, and the
portal writes the volunteer's name and the date of issue onto it in the browser (as the story images
already do), as a PNG or PDF. Free, and it looks exactly like the Canva design. Only verified hours
count.

### Handbook shelf

**Built (27 Dec 2026):** see docs/HANDBOOK.md.

**Decided (7 Dec 2026):** wanted, with a visual, rewarding look. Proposal: documents as book spines on
a shelf (matching the book-spine skyline); a spine gets a gold ribbon when read; "4 of 6 read"
progress; required documents glow until acknowledged.

### Recognition and leaderboard

**Decided (7 Dec 2026):** a volunteer leaderboard, to add some competition. Guardrails to agree in the
spec: verified hours only; monthly boards that reset, plus per department; the top 10 shown, and
everyone else sees only their own rank; members can opt out. Plus milestones (100 hours, 10 drives)
and a share card for Instagram.

### Impact on projectkitab.org

**Decided (7 Dec 2026):** no separate public page; the website already exists. The portal publishes
aggregate numbers only (books given, sites, volunteers, no personal data) as a small public endpoint
or embed that projectkitab.org shows. The website is most likely hosted on Hostinger (owner to
confirm with its developer); the embed will be a short HTML snippet that works on Hostinger's site
builder or WordPress.

### Feedback forms

**Decided (7 Dec 2026):** keep the existing Google Form. An Apps Script trigger on the form sends each
response to a Supabase Edge Function with a shared secret; a pre-filled drive ID links each response to
its drive. Results feed the KPIs.
