# Volunteer Portal: Release 1 build spec

Status: **approved by the owner; steps 1 and 2 built** (23 December 2026). The full plan is the "Volunteer Portal plan" document; this file is what gets built first.
Phone design: **Ticket**. The full prototype, approved by the owner, is `plans/comps/volunteer-app/`; the earlier single-look version is `plans/comps/ticket/`. The three first ideas stay in `plans/comps/volunteer/`.

## Decided (owner, 23 December 2026)
- A volunteer signs up with Google. Volunteer Management or HR approves them before they can join a drive. No separate safeguarding check is recorded.
- Volunteer Management, HR, Integrated Operations, the Executive Council and Campaigns leadership see everything about volunteers and drives, including contact details.
- The Programs and Education director and that division's department heads see totals, drives and module feedback, without private details.
- Under-18s can sign up. They have 7 days after sign-up to add a parent's or guardian's email, and the portal emails that person to ask for consent. They can join drives during those 7 days, before consent.
- The phone design is Ticket.
- A shared link shows a drive's date, area and places left before sign-in, never its address or any name.

## Still open
- **No lawyer's check** (owner, 23 December 2026): sign-up does not wait for one. Known risk the owner accepted: India's data protection rules ask for verifiable consent before a child's data is used (main duties from around 13 May 2027), and under-18s can join drives during the first 7 days without consent.

## Step 1 as built (migration 20270105000100)
- Tables `volunteers`, `volunteer_private` (contact details) and `volunteer_settings`. No account can read them directly; everything goes through `api.my_volunteer`, `volunteer_sign_up`, `volunteer_set_parent_email`, `volunteer_directory`, `volunteer_contact` and `volunteer_decide`.
- Approving, and seeing a parent's email: HR, and the heads of the Volunteer Management department. Ordinary members of that department do not see the list. Reading the list and contact details: Integrated Operations, Campaigns leadership, the Executive Council and the Managing Trustee.
- Every look at contact details is written to the audit log.
- `app.volunteer_can_join(volunteer, date)` is the one rule for the 7 days and the lock. Step 2 must call it before every sign-up.
- `tests/99_volunteer_accounts.sql` calls every `api.*` function and reads every table as a volunteer. A new function that answers a non-member fails that test until it is listed there.
- **Must exist before `signup_open` is set to true:** the consent email and the page where a parent answers, the reminder, the automatic lock notice and deletion after 14 days, and an alert to the team when someone asks to join.

## Step 2 as built (migration 20270105000200)
- A drive is open to volunteers from the start since migration 20270105000400, and shows its site's sector and city. The drive lead can close it, or change the area, on the drive desk. Events start members-only.
- `api.volunteer_drives` gives the date, area and places left. The address, pin, drive lead and briefing pack come only with a place, and go once the drive is closed. People on the waitlist do not see them.
- Members and volunteers share places and one waitlist, oldest first (`app.drive_places_taken`, `app.drive_next_from_waitlist`). Every change locks the volunteer, then the drive.
- A volunteer cannot hold two drives, or waitlist places, that overlap. Members can still do so.
- Pausing or declining someone, or a parent's no, gives up their coming places at once.
- Attendance, lateness and hours follow the members' rules when the drive lead closes the drive.
- The drive lead sees who is under 18 and whether consent is in, and can open one phone number at a time, which is recorded.

## Step 3 as built (migration 20270105000300)
- `volunteer.projectkitab.org` opens the volunteer app; every other address opens the member portal. Each side downloads only its own files (`twoSides()` in `web/vite.config.ts`). Someone on the wrong side is told so and given a link to the right one.
- The app is in `web/src/volunteer/`: `views.ts` holds the screens, `app.ts` the movement and Back, `store.ts` the data and saved answers, `model.ts` the rules for what a ticket shows. `ios.css` and `android.css` hold the two looks. Text typed by people is always escaped by `html.ts`.
- Screens: welcome, four sign-up steps, approval, Today, Drives, a drive, the ticket, briefing cards, lesson steps, guidelines, feedback, parent's email, past drives and details.
- `api.volunteer_read_briefing` punches the "Briefed" hole. A drive with no limit now says places are open; before, it read as full.
- No signal: the app opens from its own offline copy (`web/scripts/volunteer-sw.js`) and shows the saved ticket and briefing. "I'm coming", "I've read it" and "Running late" wait on the phone and go out once. Taking or giving up a place needs a connection, because places are shared.
- The app refreshes when it is opened again and every two minutes, so a check-in by the drive lead tears the stub without a tap.
- Checked by `web/scripts/ui-check-volunteer.mjs` on both looks.
- Learn and Ask are built (docs/LEARN.md, docs/KIPO-CHATBOT.md). The certificate comes later.

## Step 4 as built (migration 20270105000500)
- **Parent's email.** The hourly mailer (`integrations/invite-emails/mailer.mjs`) sends one email when the address is given and one reminder 3 days later. It needs the repository secrets `GMAIL_USER` and `GMAIL_APP_PASSWORD`. Without them nothing is sent, and sign-up should stay off for that reason.
- **Parent's page.** `volunteer.projectkitab.org/parent#<code>` (`web/src/volunteer/ParentPage.tsx`), no account needed. It learns only the volunteer's first name. Only a hash of the code is kept. The link asks for 30 days; a parent who agreed can withdraw with it at any time after that. A changed address stops the older link.
- **The clock.** `app.volunteer_tick()` runs every 15 minutes: one reminder before each drive, the lock after day 7, and deletion 7 days after the lock or the day after a parent's "No". It deletes under-18s only. A parent always gets 7 days from our email, so if our email never went out, the account is kept and only the drives lock. The audit log keeps the volunteer's ID and nothing else.
- **Volunteer notifications.** `public.volunteer_notices` feeds Updates in the app and the phone notifications (`send-push`). They cover approval, consent, a place opening, a changed or cancelled drive, the briefing, reminders and hours. They never carry the address. Reminders have their own switch; changes and cancellations are always sent.
- **Sign-up's fifth step** asks for notifications, on phones that can show them. An iPhone must first add the app to the Home Screen; the Notifications page says how.
- **Team alerts.** HR and the Volunteer Management heads get one Inbox alert when someone asks to join, or reports their hours, until it is read.
- **Volunteers page.** Overview (volunteers going on drives, drives and people by region, feedback without names), the people, hours reports, and the sign-up switch. Heads in Programs and Education see the overview only.
- **Hours corrections.** A volunteer reports a drive once, within 30 days. HR or a Volunteer Management head corrects or keeps the hours and replies.
- **Left for later:** conduct notes and shifts cover members only. Pausing a volunteer, with a reason, covers a conduct problem until then.

## Coming Soon (migration 20270105000600)
- **Who sees it.** Until sign-up opens, everyone at volunteer.projectkitab.org sees the Ticket page (`web/src/volunteer/ComingSoon.tsx`; the owner chose it from three on 23 Dec 2026). It carries the Project Kitab logo; the volunteer app icon only tells the two installed apps apart. The parent's page (`/parent`) stays open.
- **The ticket is an object** (`soonTicket.ts`). It leans towards the pointer, follows a drag, swings back, drops a scrap when a hole is punched, and its stub tears off (a tap or dropping it back joins it again). One loop moves only transforms and opacity; the paper texture is drawn once. On iPhone the glass button swells and stretches under the finger. With reduced motion it follows a drag and nothing else moves.
- **Members.** "Member sign in" lets a member past it, to the volunteer app with made-up drives (`practice.ts`). Nothing they do there is sent or saved. Anyone else who signs in stays on the page, and no volunteer account is made.
- **When it goes.** `api.volunteer_coming_soon()` is public and answers only yes or no. Switching sign-up on ends it, with no release. If sign-up is later switched off while there are volunteers, it does not come back, because they need the page they sign in on.

## Meet the team (migration 20270107000100)
The owner chose the Photo wall from three designs on 24 Dec 2026 (`plans/comps/volunteer-team/`). The team is managed only in the member portal; the volunteer side reads it through `api.team_for_volunteers()`, and the database decides who is in the answer.
- **Coming Soon (public).** Everyone in a seat who has a team photo: photo, first name and role. These photos were given to be shown publicly (owner, 24 Dec 2026), so there is no separate switch. Removing the photo or the seat takes the person off. With nobody to show, the section is left out. Everyone is the same size. Names and roles sit under the photos, so no face is covered, and each photo is zoomed in a little with the face in the middle (docs/departments/meet-the-team.md, Faces).
- **Laptop app.** A glass panel stays beside every screen from 1000px wide, for approved volunteers and for members in the preview: everyone in a seat, full name, role and "Ask me about". It opens on the Volunteer Management lead.
- **Never shown here:** "Something about me", the joining date and the Past team.

## The shareable drive link (step 5)
`volunteer.projectkitab.org/d/<drive id>` opens without signing in (`DrivePage.tsx`).
- **Shows** the date, area and places left, from `api.drive_preview`. **Never** the title (someone may have typed a school's name), time, address, details or any person. Only drives open to volunteers answer; ids are random, so links cannot be guessed.
- **Sharing:** the drive desk's "Open it to volunteers" step has "Share on WhatsApp" and "Copy link" (`ShareDrive.tsx`). The message has the date and area, not the title.
- **Joining:** the drive is remembered on the device for 30 days (`driveLink.ts`) through Google, sign-up and approval, then opens once in the app. Volunteers go straight to it. Members get a button to the member portal.
- **While sign-up is off** it says sign-up opens soon and links to Coming Soon.
- **In WhatsApp** the link shows a picture and title. Chat apps do not run the page, so `public/_redirects` gives `/d/*` its own copy, `drive.html`, written by `vite.config.ts`. The picture comes from `scripts/make-drive-share.mjs`.

## Kipo, the face of the chatbot (Ask)
Final design and all 13 reactions approved by the owner, 24 December 2026. He is live in the Ask tab.
- **Files:** `plans/comps/kipo/`. `kipo3d.png` (full body), `kipo3d-head.png` (chat icon), `anim/` (one sheet of frames per reaction, six across; `frames.json` has the count and length). `index.html` plays them.
- **New poses:** add one to `poses.cjs` and run `make3d.cjs`. He is a 3D model (`kipo3d.glsl`), so he always looks the same.
- **Between reactions** (26 Dec 2026): he moves from one to the next, never cuts. `between.cjs` makes ten in-between frames per change (`make3d.cjs join`), kept in `web/public/kipo/join` and played by `web/src/volunteer/kipoMotion.ts`. Common changes have their own frames; the rest pass through waiting. A new reaction needs at least its `idle-` strip. The `kipo-moves` browser check fails if any step looks like a cut.
- **Every chat:** waiting (`idle`), `hello` (chat opens), `listening` (someone types), `thinking` (finding the answer), `answering`.
- **Good moments:** `happy` (it helped), `celebrate` (a place, a finished drive, an hours milestone), `thanks`.
- **Harder moments:** `unsure` (passes it to a person), `private` (asked for someone's details), `sorry` (cancelled drive, upset person, wrong answer), `serious` (a child's safety, injury, emergency), `asleep` (no signal, or left alone).
- **Rules:** in an emergency he skips thinking, goes straight to `serious` and shows a real person's contact. He never plays a cheerful reaction there. With reduced motion he holds one still frame. Load only the sheets a chat needs.

## Its own address
Volunteers will use `volunteer.projectkitab.org`, the same site and database as the member portal. A phone keeps sign-ins separately for each address. The address decides which side opens; the database still decides what an account may see.

**On a laptop** the volunteer app fills the window (`web/src/volunteer/wide.css`, from 900px wide): the welcome puts the picture beside the sign-in, text stays in a readable column, sideways lists become grids. Every laptop, Windows included, gets the iPhone look (owner, 24 Dec 2026); only Android phones and tablets get Material, whose tabs become a side rail on a large tablet. Every volunteer browser check runs at laptop and phone sizes.

**New releases.** The app keeps a copy of itself for days with no signal. When a new version arrives just after the page opened and nobody has touched it, the page switches at once; otherwise it waits until the app is out of sight (`worker.ts`).

The address also installs as its own app, "Kitab Volunteer", with its own iPhone and Android icons (`web/public/address-boot.js`, `volunteer.webmanifest`). The icon is the paper ticket with the sun from the Project Kitab logo (the owner chose it from three on 24 Dec 2026, in place of the reading figure). The member portal keeps its own icon. Artwork: `web/scripts/icons/`; sizes are made by `web/scripts/make-volunteer-icons.mjs`.

## Release 1 does
1. Google sign-up, a short form (name, phone, city and area, how they heard, 18 or over) and acceptance of the Volunteer Guidelines.
2. An approval list for Volunteer Management and HR, with the 3-day welcome target.
3. Today, Drives and Me on the phone: join, waitlist, confirm, cancel, running late. Learn and Ask come in Releases 2 and 3.
4. The briefing pack, directions and one-tap call to the drive lead, for people going on that drive only.
5. Check-in and check-out by the drive lead on the existing drive desk, with members and volunteers on one list. Hours are counted from those times.
6. Phone notifications, the drive preview link, a check that stops one person joining two drives at the same time, and "Report a mistake in my hours".

## Under-18s
1. The first sign-up step asks "Are you 18 or over?". If No, no phone number is asked for until a parent or guardian agrees.
2. Volunteer Management or HR approves them as usual. The 7 days start at approval, because nobody can join a drive before it. A reminder with the days left stays on Today.
3. During the 7 days they can join drives on or before the last day. Drives after it open once the parent agrees.
4. They add the parent's or guardian's email. Their own email is refused. The email says what volunteering involves and what data is kept, and links to a page with "I agree" and "No, delete the account". The link is single use and expires. It goes out through the same free Gmail sender as the invite emails, which runs hourly, so the screen must not promise instant delivery.
5. No consent by the end of day 7, whether the email was never added or never answered: drives lock and coming places are given up. The parent can still agree. After 7 more days the account and its data are deleted.
6. "No" at any time locks drives at once, gives up coming places and starts deletion. A parent who agreed can withdraw later with the same result.
7. The database enforces the lock, not only the screen. The answer, its time and the wording shown are recorded.
8. The volunteer area shows staff who is under 18 and where consent stands, and the drive lead sees "consent not in yet" on the drive list. The parent's email is visible only to Volunteer Management and HR.

## How the ticket works
- Four holes show progress: booked, confirmed, briefed, arrived. Each is punched by a real event, never by the clock.
- The stub always holds the one thing to do. It tears off when the drive lead checks the volunteer in.
- The big figure is the date until the drive day, then the time.
- "I'm running late" asks how late (about 10, about 20, 30 minutes or more) and the drive lead sees the answer.
- One hole on the punch card is one counted hour. After 10 hours the card stays full and the total is written above it.
- The ticket and the briefing stay readable with no signal. Answers given offline are saved and sent later, and the screen says so.
- Motion is used only when a hole is punched, the stub tears or a new ticket arrives. With reduced motion set, nothing moves.

## One workflow, two native looks
- The order of screens, the words and the ticket are the same on every phone. The bars, lists, controls, sheets, alerts, transitions and Back belong to the platform.
- Android follows Material 3 Expressive: tonal surfaces, a navigation bar, segmented lists, shapes that change on press, snackbars, system Back.
- iPhone follows Liquid Glass: a floating glass tab bar that shrinks on scroll, glass buttons, inset sheets, swipe from the edge to go back. Content stays solid; only controls are glass.
- Chrome-type browsers can bend the picture behind the glass. Safari cannot do this for a web app, so iPhones get blur, tint and light edges instead. With Reduce Transparency on, the glass is solid.
- iPhone motion runs on live springs (`Spring` in `web/src/volunteer/motion.ts`). Pages, panels, banners and the tab droplet follow the finger exactly, can be caught mid-move, leave at the finger’s speed and land where a flick was heading. No bounce unless a flick came first.
- Going back works by swiping right anywhere on a page, except on sideways lists. Panels drag from anywhere on them, banners flick up, switches can be dragged.
- iPhone text uses the phone’s own font and its own letter spacing, and follows the phone’s text size setting. Bars stay a fixed size. Reduce Motion replaces slides with short fades.
- Sign-up is four short steps: name, 18 or over and phone; area; how they heard; the four promises (press and hold). Notifications become the fifth in step 4.
- Before approval a volunteer sees a drive's area, never its address.

## How it is kept separate
- **New record, not a member.** `public.volunteers` has its own ID (`VOL-`), linked to the Google account, with a status: waiting, approved, declined, paused. `app.current_member_id()` stays empty for a volunteer, so rules based on it keep departments, messages, tasks and Council pages closed.
- **One account type at a time.** `claim_invitation` runs first, so an invited member always becomes a member. Someone with no invitation is offered the volunteer form.
- **New tables beside the members' ones** for sign-ups, attendance and feedback. The members' tables are not rewritten and no live row changes.
- **Places are counted together.** Members and volunteers share a drive's places and one waitlist, under the same row lock, so a drive cannot be overfilled.
- **Volunteers read through functions that return only their fields.** They get no direct access to `public.drives`, because it holds more than a volunteer needs.
- **Private details** (phone, email, emergency contact) sit in their own table. Opening them goes through a function that records who looked.

## To fix on the way
- `role_groups` can be read by every signed-in account. Limit it to active members before volunteers can sign in.
- Check every `api.*` function that signed-in accounts can call, and prove with a test that a volunteer account is refused by each one that is not meant for volunteers.
- Done (migration 20270105000400): every new drive names a site from the Places page. See "Drives at locations" in docs/departments/places-register.md.

## Order of work
Migrations use the range 20270105000100 to 20270105009900.

| Step | What | Can be seen by the public |
| --- | --- | --- |
| 1 | Volunteer record, sign-up, approval list, access tests | No, sign-up is off |
| 2 | Drives for volunteers: join, waitlist, clash check, confirm, attendance, hours | No |
| 3 | The phone screens in the chosen design | No |
| 4 | Parent's consent, Volunteers area for the teams, notifications, hours corrections | No |
| | **Sign-up opens** (owner, 23 Dec 2026: right after step 4, no separate pilot). Invite volunteers in small groups first | Yes |
| 5 | Drive preview link | Yes, date and area only |

Every function gets an allowed test and a refused test. Screens are checked at 360 px and 390 px.
Sign-up is one setting, so it can be switched off again without a deploy.

## Drive photos (owner, 25 Dec 2026)

Each drive can have one photo as its thumbnail: on the ticket, the drive cards and list, the drive's page and the member portal's Drives page. Without one, or with no signal, volunteers see the drawing as before.

- **Who sets it:** any active member of Programs and Education (Volunteer Management is one of its departments), Campaigns, Integrated Operations or the Executive Council, from the drive's card on the Drives page. The server decides (`app.can_set_drive_cover`).
- **Size:** the browser crops it to 3:2, at most 1200 px wide, and makes a WebP of about 160 KB or less, starting at high quality and lowering it only while the file is heavy. The bucket `drive-covers` takes only WebP, up to 400 KB.
- **iPhones and Safari** cannot make a WebP, so `web/src/lib/webpWorker.ts` does it there with Google's encoder (`@jsquash/webp`, Apache-2.0, free). It needs WebAssembly, which `web/public/_headers` allows for that one file only.
- **Who sees it:** signed-in members, and volunteers who can see that drive. Never the public drive link, because a photo can show a school's name. The upload button says to avoid a school's name or a child's face.
- Replacing a photo deletes the old file. Migration `20270117000100_drive_covers.sql`; tests `tests/99_drive_covers.sql`.
