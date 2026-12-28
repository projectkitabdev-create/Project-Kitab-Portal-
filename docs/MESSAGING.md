# Messaging: spec for sign-off

Status: **signed off by the owner, 9 Dec 2026, with every proposal in section 9 accepted.** Built in the phases of section 7.
Prototype: `plans/comps/msg-a.html` (draft A, laptop and phone, every tier and role).

Messaging changes who can see member data, so it needed sign-off before any migration was
written (CLAUDE.md, "Large features").

## 1. Decisions already made

| Date | Decision |
|---|---|
| 7 Dec 2026 | No direct (one-to-one) messages. WhatsApp covers those, with its own safeguards.  **Replaced on 29 Dec 2026: see `MESSAGING-3.md`.** |
| 7 Dec 2026 | HR can open any conversation for audit, with a written reason that is itself logged. Audit reports are read by the Executive Council and no one else. |
| 7 Dec 2026 | Messages are never hard-deleted. A hidden message is kept for HR. Edits keep the earlier text. |
| 8 Dec 2026 | No end-to-end encryption. Messages are protected by TLS in transit, Supabase's encryption at rest, and row-level security. (End-to-end encryption would make the HR audit impossible.) |
| 9 Dec 2026 | Spec signed off: keep messages 2 years then archive; images and PDFs up to 5 MB, images shrunk; "Flag to a manager" for everyone; a Tier 3 mentors channel; drive channels open 2 days before and go read-only 3 days after; authors edit for 24 hours. |
| 9 Dec 2026 | Draft A ("a Messages page, like Slack") is the direction. Laptop view as prototyped; phone view reworked (section 3). |

## 2. What members get

### Channel types

| Type | Who is in it | Opens / closes |
|---|---|---|
| **Announcements** | Everyone. Only leadership posts (section 4). | Always open. |
| **Team** | Everyone holding a role in that department, plus the Council team and HR team. | Always open. |
| **Division** | Directors and managers of the division. | Always open. |
| **Campaign** | The campaign's team, Campaigns Leadership and the Campaigns department's heads (Campaign Director and managers). Opened by Campaigns Leadership. | Closes (read-only) when the campaign ends. |
| **Drive day** | Everyone signed up for the drive, its POCs and Integrated Operations. | Opens 2 days before; read-only 3 days after; kept. |
| **Campaigns leadership** | The campaigns_leadership role, the Campaigns department's heads (Campaign Director and managers) and the Board. Heads added 9 Dec 2026 (migration 6010). | Always open. |
| **Management** | The organisation leads (below) and every department director and manager. Added 14 Dec 2026 (migration 8650). | Always open. |

**Organisation leads** (owner, 14 Dec 2026): the Executive Council and Managing Trustee, Integrated Operations (and its Director), Campaigns Leadership and HR read and post in every Team, Division, Campaign, Drive-day, Campaigns leadership and Management channel. Being there only as an organisation lead gives no pin, hide or announce. Announcements and the HR, Executive Council, Integrated Operations and mentors groups are not widened. They count as members: announcements and @all in any of those channels reach them.

**Membership is automatic.** It is derived from roles, campaign teams and drive sign-ups. Nobody
adds or removes people by hand. When a role ends, access to that channel ends with it. The
channel details sheet says why you are there ("You are here because your role puts you in this
department").

### What each member can do

From the prototype's rights panel. Higher rows include everything in lower tiers unless noted.

| Who | Can | Cannot |
|---|---|---|
| Tier 1 | Read and post in their channels; reply in threads, react, mention; "Got it" on announcements | Share files, @here, pin |
| Tier 2 | + share images and files; @here in their channels | Pin, team announcements |
| Tier 3 | + pin; quick polls | Team announcements |
| Manager | + team announcements with read receipts; hide a message (with a reason) in channels they moderate | Organisation announcements, audit |
| Director | Every channel in their department; team announcements; hide | Organisation announcements, audit |
| Division Director | Every channel in their division; division announcements; hide | Organisation announcements, audit |
| Campaigns Leadership | Open and close campaign channels; campaign announcements; hide | Organisation announcements, audit |
| Integrated Operations | Every drive-day channel across departments; hide | Organisation announcements, audit |
| HR | Organisation announcements; open any conversation for audit (reason required, logged); hide | Read audit reports |
| Executive Council, Managing Trustee | Organisation announcements; read HR's audit reports | Open a conversation for audit |
| Organisation leads (14 Dec 2026) | Read and post in every group listed above | Pin, hide or announce where only this puts them there |

Nobody can send a direct message. (Replaced on 29 Dec 2026: see `MESSAGING-3.md`.)

### Moderation

- **Hide** (moderators only): asks for a reason. The message is replaced by "Message hidden by a
  manager" for members; moderators and HR still see the text and reason.
- **Edit** (own messages): the earlier text is kept and HR can see it. Members see "edited".
- **Flag to a manager** (everyone else; signed off 9 Dec). Sends the
  message to the channel's moderators and HR, not to the channel.
- Nothing is ever deleted from the database.

## 3. The interface

### Laptop (as prototyped, unchanged)

- A **Messages** item in the left rail, with an unread count.
- Three columns: the channel list (grouped by type, unread first), the conversation, and a thread
  panel that opens on the right.
- The composer shows only the tools the member has rights to (files, @here, poll, announcement).
- Narrow laptops: the rail shrinks to icons; when a thread is open the channel list hides.

### Phone (reworked 9 Dec)

- **Messages replaces Inbox** in the bottom bar (Today, My work, Messages, More). Inbox stays on
  the bell in the top bar.
- **List screen:** an unread announcement sits at the top as a card with a "Got it" button. Below it
  are rows of 68px, one per channel, grouped by type. Each row shows a preview of the last message,
  the time and an unread badge. Two tabs: Channels, and Mentions (mentions and replies to you).
- **Conversation screen:** full screen, with a blurred header. The header has a back button that
  shows your unread count elsewhere, the channel name (tap it for details) and search. Below it
  sit the pinned strip and a "New" line at the first unread message.
- **Press and hold a message** (or right-click, or Enter) to open the actions sheet:
  - quick reactions;
  - reply in thread, copy, mark unread;
  - pin, if allowed;
  - edit your own message;
  - hide, for moderators;
  - flag, for everyone else.
- **Threads and channel details open as bottom sheets.**
  - They follow the finger as you drag.
  - A flick carries on in the direction it was thrown.
  - They snap to full height, half height or closed.
  - The page behind dims in step with the drag.
- **Channel details:**
  - why you are in the channel;
  - the notify setting: Every message, Mentions only or Nothing;
  - Pinned, Files and People.
- **The + button** opens an attach sheet. Options you don't have the rights for are shown
  disabled, with the reason ("From Tier 2").
- Phone basics:
  - 44px touch targets;
  - press feedback on touch;
  - no grey tap flash;
  - a 16px composer, so iPhone doesn't zoom in;
  - safe-area padding;
  - reduced-motion fallbacks.

## 4. Announcements

- **Organisation announcements:** posted by HR, the Council or the Managing Trustee.
- **Team, division and campaign announcements:** posted by that unit's manager, director or
  campaign lead.
- **Read receipts:** members tap "Got it". The sender sees "41 of 58 read" and the list of who has
  not read it.
- Announcements always notify, whatever the member's notify setting.
- Announcements also appear in Inbox, so nobody misses one.

## 5. Notifications

| Event | Default |
|---|---|
| Announcement for you | Push + Inbox, always |
| @mention or reply to your thread | Push |
| @here in your channel | Push, unless the channel is set to Nothing |
| New message, drive day or announcements channel | Push ("Every message" default) |
| New message, team, division or campaign channel | Badge only ("Mentions only" default) |

Pushes use the existing `send-push` Edge Function and `push_subscriptions` table. A push shows
the channel name and "New message", never the message text: lock screens can be seen by others,
including children at drives. The same rule already applies to notifications.

### Message alerts (owner's request, 11 Dec 2026; migration 6800)

"If someone is messaged, or an announcement is made, they receive a push notification. If they are in
the app, it appears as a pop-up in the bottom corner with a unique notification sound."

- **Push.** Unchanged rules from the table above: mentions, replies to your threads, and every message
  in an "Every message" channel (Announcements and drive days by default) push to each device the member
  turned on. Never to the sender. A busy channel keeps one unread notification, so a burst is one push.
  There are no direct messages (decision of 7 Dec 2026), so "someone is messaged" means a mention or a
  reply. The lock screen shows the title ("New message in Announcements", "You were mentioned in …") and,
  since 11 Dec 2026 (owner decision), the sender and the first line of the message
  ("Sender: first 80 characters"). Other pushes show the first line of the notification text. A message push now opens that conversation, and pushes from one
  conversation share one banner (tag `msg:<channel>`), so a newer one replaces the older.
- **Pop-up while the portal is open.** A new message arrives over Realtime; `api.message_alert` says
  whether it should pop up for this member, by the same rules as the push, and returns the title, the
  sender, the start of the message and where to open it. The pop-up sits bottom right on a laptop and
  above the tab bar on a phone, shows **Open** and **Dismiss**, hides after 7 seconds (not while pointed
  at or focused), stacks at most three, one per conversation, and is read out politely by screen readers.
  None while the member is reading that conversation (or that thread, for a reply).
- **No double alert.** While the portal is on screen the service worker skips the banner for a message
  push and the page pops up instead; while it is hidden, only the banner. Exception: Safari and iPhone
  always get the banner, because Apple ends a push subscription whose pushes show nothing.
- **The chime.** Two glassy falling bell notes, unlike the wheel's click and chirp. Its own switch in
  Profile → Sounds, **on by default** (owner's choice, 11 Dec 2026), this device only. Browsers keep sound
  locked until the first tap on the page, so a message before that is silent. A burst chimes once. Phones
  with Vibration on also get a light buzz.

## 6. Data model (proposed)

All tables are in `public`. Members get SELECT only through RLS.

| Table | Purpose |
|---|---|
| `channels` | Columns: id, kind (announce, team, division, campaign, drive), department/division/campaign/drive id, name, opens_at, read_only_at, archived_at. |
| `channel_members` | A **view**, not a table: derived from `member_roles`, campaign teams and drive sign-ups, so membership can never drift from roles. |
| `channel_settings` | Columns: member_id, channel_id, notify (all, mentions, none), last_read_at. |
| `messages` | Columns: id, channel_id, author_id, parent_id (for thread replies), body, created_at, edited_at, hidden_at, hidden_by, hidden_reason. No delete. |
| `message_edits` | Every earlier version of an edited message: message_id, body, replaced_at. |
| `message_reactions` | Columns: message_id, member_id, emoji. |
| `message_pins` | Columns: message_id, pinned_by, pinned_at. |
| `announcement_reads` | Columns: message_id, member_id, read_at ("Got it"). |
| `message_flags` | Columns: message_id, channel_id, flagged_by, reason, created_at, resolved_by, resolved_at, outcome (kept or hidden). Migration 9400. |
| `audit_access` | Columns: id, hr_member_id, channel_id, reason, opened_at, closed_at. Written before HR can read. |
| `audit_reports` | Columns: id, audit_access_id, summary, created_at. Readable by the Council and the Managing Trustee only. |
| `message_files` | Columns: message_id, storage path, size, mime type. Only if attachments are approved (section 9). |

### RLS

- A member reads messages in channels where the `channel_members` view has them.
- HR reads a channel only while an open `audit_access` row exists for that channel and HR member.
- Hidden message text is readable by that channel's moderators and HR. Other members get the row
  without the body (through a view).
- `message_edits` are readable by HR only.
- `audit_reports` are readable by Council roles and the Managing Trustee only.

### Writes (`api.*`, SECURITY DEFINER, `search_path = ''`, rate-limited)

| Function | Who | Extra limit |
|---|---|---|
| `api.send_message(channel, body, parent)` | Members of an open channel | 60 per 10 minutes |
| `api.edit_message(id, body)` | Author, within 24 hours | |
| `api.react(id, emoji)` / `api.unreact` | Members | |
| `api.pin_message` / `api.unpin_message` | Tier 3 and above | |
| `api.hide_message(id, reason)` | Moderators of that channel, HR | |
| `api.flag_message(id, reason)` | Members who cannot hide in that conversation | 10 per day |
| `api.message_flag_queue()` / `api.resolve_message_flags(id, outcome)` | Moderators of the conversation, and HR | as other writes |
| `api.post_announcement(scope, title, body)` | Per section 4 | 10 per day |
| `api.got_it(message)` | Recipients | |
| `api.set_channel_notify(channel, level)` / `api.mark_read(channel, at)` | Members | |
| `api.open_campaign_channel` / `api.close_campaign_channel` | Campaigns Leadership | |
| `api.open_audit(channel, reason)` / `api.close_audit(id)` / `api.file_audit_report(id, summary)` | HR | 5 audits per day |

Every function also calls `app.rate_limit('api_write', 300, interval '1 hour')`, the existing
safety net. Each function gets tests for both allowed and blocked cases.

### Realtime

- **New messages:** Supabase Realtime `postgres_changes` on `messages`, filtered by channel. RLS
  still applies.
- **Typing indicators and presence:** none, to stay well inside the free tier.

**Free-tier fit:**

| | Free-tier limit | Expected use |
|---|---|---|
| Concurrent connections | 200 | One per open tab (about 60 active members) |
| Realtime messages | 2 million a month | Far fewer |

## 7. Build phases

Each phase ships on its own and passes the DB and UI suites.

1. **Read and post:**
   - migrations for channels, members, messages, settings and RLS;
   - `send_message`, `mark_read` and `set_channel_notify`;
   - the Messages page on laptop and phone, list and conversation;
   - Realtime;
   - push on mentions (mentions are ordinary notifications, so the existing push trigger sends them).

   Built 9 Dec 2026 as migration `20261210006000`. The Messages link sits at the foot of the
   laptop rail, beside the bell, so the rail keeps its four links; the unread count on that link
   comes in phase 2. Until then, counts show in the conversation list, and "every message"
   conversations raise one Inbox notification.
2. **Threads, reactions, pins, edits.**

   Built 9 Dec 2026 as migration `20261210006100`, with mark unread and the unread count on the
   Messages links. Choices made while building: threads are one level deep; reactions are a fixed
   set of six; a conversation holds at most 10 pins; a thread on a phone opens full screen with a
   back button, and the drag-to-dismiss sheets of section 3 are still to come. Replies, reactions,
   pins and edits reach open pages through an update on the message (`touched_at`), because
   Realtime does not filter deletes by RLS. Phase 4 (hide) must keep hidden text out of Realtime
   payloads, which carry the whole row.
3. **Announcements and read receipts:**
   - "Got it";
   - the read list for senders;
   - Inbox entries.
4. **Moderation and audit:**
   - hide;
   - the HR audit flow;
   - audit reports for the Council;
   - flag, if approved.
5. **Attachments,** if approved.

**Migration range:** `20261210006000`–`20261210006099`.

## 8. What changes elsewhere

- The phone bottom bar changes from Inbox to Messages. Inbox moves to the bell, which is already
  there.
- Drive pages get "Open the conversation". Campaign pages get the same once a channel exists.
- PARITY.md gets a row: the old build had no messaging.
- No change to who sees member profiles. A channel's People list shows only names and roles,
  which members already see in the directory.

## 9. Questions settled at sign-off (9 Dec 2026)

All six proposals below were accepted as written.

1. **How long are messages kept?** Proposal: keep for 2 years, then archive. The audit trail
   (hidden messages, edits, audit reports) is kept for as long as HR records are.
2. **Attachments?** Proposal: images and PDFs only, 5 MB each. Images are shrunk to at most
   1600px on upload. The free tier gives 1 GB of storage, shared with member photos. A storage
   meter goes on the admin page. Alternative: links to the shared drive only.
3. **"Flag to a manager"** for members who can't hide a message: yes or no?
4. **Tier 3 mentors channel** (Tier 3 volunteers and their managers, for welcoming newcomers):
   yes or no?
5. **Drive-day channel timing:** opens 2 days before, read-only 3 days after. Is that right?
6. **Edit window:** authors can edit for 24 hours. Is that right?

## Owner's answers, 14 Dec 2026 (these replace 1–4 above)

Phases 3, 4 and 5 are approved to build.

1. **Kept for 1 year.** Each year HR is prompted to download the full chat log as one file made by the portal. Once HR confirms the download, messages older than a year are deleted for good (the audit trail stays, as above).
2. **Attachments: yes.** Images upload and are shrunk to about 200 KB each (about 5,000 fit in the free 1 GB, shared with member photos). PDFs, Google Docs and Sheets are shared as Google Drive links that preview inside the portal and use no portal storage. Uploaded images go with the yearly deletion.
3. **"Flag to a manager": yes** (owner, 16 Dec 2026), and the managers are told who flagged it. Built in migration 9400, see below.
4. **Tier 3 mentors channel: yes.**
5. **Drive-day channels:** on hold with every drive feature (owner, 14 Dec 2026: the portal is for internal members; volunteers are external and on the field, and their system comes later).
6. **Edit window:** 24 hours, as built.

## Phases 3 to 5 as built (14 Dec 2026, migrations 8600 to 8640)

**Announcements (8610).** A message with a title. Who may post one: HR and the board in Announcements; a department's director or manager in its conversation; the Division Director in the division's; Campaigns Leadership and the Campaigns heads in a campaign's. Every recipient gets an Inbox entry and a push whatever their notify setting (title only in the Inbox). Only the sender sees who has tapped "Got it". Announcements of the last 30 days that wait for a member sit on top of their conversation list. At most 10 a day per member.

**Hiding (8620).** Who may hide: HR everywhere; department heads in their department; the Division Director; Campaigns Leadership and heads in campaign conversations; Integrated Operations in drive conversations; managers in the mentors channel. A reason is required and the message cannot be unhidden. The text moves to `message_hidden`, so the row members and Realtime see keeps none of it.

**Audit (8620).** HR chooses any conversation, writes a reason (10 characters or more, at most 5 audits a day), and reads it on a separate screen with hidden text, earlier versions and pictures. No row-level policy widens HR's access. An audit lapses after 24 hours. One report per audit; the Executive Council and Managing Trustee are told and read it. HR cannot read reports.

**Pictures (8630).** Private bucket `message-files`, shrunk in the browser to about 200 KB (the bucket refuses over 400 KB), Tier 2 and above and appointed members, one per message, at most 40 uploads an hour. Drive, Docs, Sheets and Slides links show a card; Google's `/preview` viewer loads only when asked (CSP `frame-src`). The Administration page shows storage used.

**Retention (8640).** When a message passes a year, HR gets an Inbox notice (at most once in 30 days; it is raised when someone next posts). On Administration, HR downloads the full log (one HTML file with every conversation, hidden text, earlier versions, and the pictures about to be deleted), ticks that it is saved, types DELETE, and messages over a year old are deleted with their pictures. The database refuses without a complete export by that HR member in the last 24 hours. Nothing is deleted on a timer. The audit trail (hidden text, earlier versions, audits, reports) stays. A thread starter over a year old with newer replies is emptied, not removed.

**Mentors channel.** Already in place since migration 6000: Tier 3 members and every department manager or acting manager. Now tested.

**Since migration 8650** HR is in every team, division, campaign and drive channel, so it reads those without an audit and can hide there. The audit flow still applies to the HR, Executive Council, Integrated Operations and mentors groups. The owner confirmed this on 14 Dec 2026, and that the Managing Trustee is one of the organisation leads.

**"Flag to a manager" (migration 9400, 16 Dec 2026).** A member who cannot hide a message flags it from the message's actions, with a reason of 5 to 300 characters (10 flags a day, one open flag per message). It goes to the Inbox of everyone who moderates that conversation, HR included, with the flagger's name and reason; the author and the rest of the conversation are not told. Moderators see a **Flags** list in Messages, one entry per message with every flag on it, and either hide the message (then the flags close as "hidden") or keep it. The flagger is not told the outcome; a kept message can be flagged again. Every flag and every decision is in the audit log.

**Not built.** Tier rights for Drive links: any member can paste a link in a message.

## @all (12 Dec 2026)

Typing @all in a conversation mentions everyone in it. The composer offers it first when you type @a, and sends the word `all` in `p_mentions`; `app.clean_mentions` (migration 7000) turns that into every active member of the channel except the author. Each is marked as mentioned and notified like a named mention, except members who set the conversation to Nothing. Anyone who may post can use it, at most six times an hour (`RATE_LIMITED` after that). Edits that add @all notify everyone not already mentioned.

## Colour, photos and department colours (13 Dec 2026)

- **Avatars:** a member who chose to show their profile photo to every member ("members") now has it next to their messages, in threads and in the People list. Everyone else gets their initials (up to two letters) on their own colour, picked from twelve hues by their member ID, so it stays the same everywhere. "Only me" photos stay private: migration 7400 adds the policy `shared_photos_read` on `member_cards`, which lets active members read only rows with a shared photo. Members could already open those files through the storage policy `member_photos_read`; this only says which file is whose. Links are signed for an hour and cached for 50 minutes.
- **Department colours:** each department conversation's tile is filled with that department's colour. Colours go round the colour wheel by the golden angle in department-ID order, so no two departments share one. Divisions, campaigns, groups, drives and announcements keep fixed colours by kind.
- **Contrast:** gold section labels, a gold outline on the open conversation, a tinted header, your own messages on a teal tint, badges as teal chips, and a stronger composer field.
