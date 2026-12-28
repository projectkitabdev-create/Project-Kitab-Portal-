# Messaging update: spec for sign-off

Status: **approved by the owner, 16 Dec 2026. All five phases built** (migrations 20261217000100 to 000400 and 20261219000100, function `link-preview`).
Builds on [MESSAGING.md](MESSAGING.md). Feature picks: owner, 16 Dec 2026.

## 1. Picked

- **Writing:** quote reply, swipe to reply, formatting, link previews, full emoji reactions, stickers,
  saved drafts, scheduled send, forward, copy message link, several pictures per message.
- **Finding:** search, jump to date, saved messages, media/files/links gallery, mentions and replies view.
- **Organising:** pin chats to the top, channel description and icon.
- **Control:** per-channel permissions, role mentions, @here, slow mode, delete own message for everyone.
- **Presence:** online and last seen, "typing…", read ticks, custom status, profile card.
- **Live:** polls, events with RSVP, Google Meet button.

**Not picked:** custom emoji, voice notes, video and other file uploads, creating channels, private
groups, GIF search, voice channels, channel categories, sub-channels, forum channels, mute timers, chat archive, temporary
channels, read-only on demand, removing or timing out people, direct messages, video and voice calls.
(Creating groups, private channels and direct messages were approved on 29 Dec 2026: see `MESSAGING-3.md`.)

## 2. How each works (proposed)

| Feature | Behaviour |
|---|---|
| Quote reply, swipe | Replies in the main conversation with the original quoted above. Swipe right on phone. Threads stay. |
| Formatting | `*bold*`, `_italic_`, lists, `code`. Rendered without raw HTML. |
| Link previews | A server function reads the page's title and picture, refusing private addresses. The thumbnail is shrunk and stored (about 20 KB). |
| Emoji, stickers | Any emoji as a reaction. A built-in set of about 24 Project Kitab stickers; no uploads. |
| Drafts | Kept per conversation on the device. |
| Scheduled send | Up to 30 days ahead; the author can edit or cancel. Membership and rules are checked again at send time. Uses Supabase's free scheduler (`pg_cron`). |
| Forward, copy link | Forward only to conversations you can post in, marked "Forwarded". A link opens only for members of that conversation. |
| Several pictures | Up to 5 per message, shrunk as now (about 200 KB each). Storage fills faster. |
| Search, jump, gallery, saved | Only messages you can already read. Hidden and deleted text never appears. |
| Pin chats, description, icon | Pins are personal. Moderators set the description and pick an icon from a built-in set. |
| Permissions | Moderators choose who can post, pin and share files. Defaults match today's tier rules. |
| Role mentions, @here | Department roles (Lead, Co-lead, Volunteer, Intern) and each department by name. @here reaches members online now, from Tier 2. |
| Slow mode | Moderators set one message per 10 s to 10 min per person. Moderators are exempt. |
| Delete for everyone | At any time. The author's message becomes "Message deleted". The text is kept for HR, as hidden messages are. Nothing is erased outside the yearly deletion. |
| Online, last seen, typing, status, profile card | Shown only to people who share a conversation with you, and always on. The card shows name, role, department, status and team photo. A status can expire. |
| Read ticks | One tick sent, two ticks read by everyone; message info lists who has read it. |
| Polls | 2 to 10 options, created by any member, one or several choices, optional closing time. Voters are visible. |
| Events | Created by any member. Title, date, place, Going / Maybe / Can't. Going events appear in the member's calendar feed. |
| Meet button | Attaches a Google Meet link with a Join button. The member creates the link in Google. |

Every write stays an `api.*` function with rate limits and allowed/blocked tests.

## 3. Limits

- **Presence and typing** reverse the earlier "none" choice. The free tier allows 200 open
  connections and 2 million realtime messages a month; about 60 members fits, and typing signals are
  throttled.
- **Storage:** link thumbnails and extra pictures use the shared free 1 GB.

## 4. Owner's answers (16 Dec 2026)

1. **GIF search:** left out. Nothing is sent to an outside service.
2. **Voice channels:** left out. The Google Meet button covers calls.
3. **Online, last seen, read ticks:** always on.
4. **Polls and events:** any member can create them.
5. **Delete for everyone:** at any time; HR keeps the text.

## 5. Build order

Each phase ships on its own with database and screen checks.

1. Quote reply, swipe, formatting, drafts, forward, copy link, delete for everyone, full emoji, pin chats, description and icon.
2. Search, jump to date, saved messages, gallery, mentions view.
3. Link previews, several pictures, stickers.
4. Permissions, role mentions, slow mode, scheduled send, polls, events, Meet button.
5. Online, last seen, typing, @here, read ticks, status, profile card.
