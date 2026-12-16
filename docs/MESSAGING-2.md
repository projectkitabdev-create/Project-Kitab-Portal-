# Messaging update: spec for sign-off

Status: **waiting for the owner's sign-off** (questions in section 4). Nothing is built.
Builds on [MESSAGING.md](MESSAGING.md). Feature picks: owner, 16 Dec 2026.

## 1. Picked

- **Writing:** quote reply, swipe to reply, formatting, link previews, full emoji reactions, stickers,
  GIF search, saved drafts, scheduled send, forward, copy message link, several pictures per message.
- **Finding:** search, jump to date, saved messages, media/files/links gallery, mentions and replies view.
- **Organising:** pin chats to the top, channel description and icon.
- **Control:** per-channel permissions, role mentions, @here, slow mode, delete own message for everyone.
- **Presence:** online and last seen, "typing…", read ticks, custom status, profile card.
- **Live:** polls, events with RSVP, Google Meet button, voice channels (conditional, section 3).

**Not picked:** custom emoji, voice notes, video and other file uploads, creating channels, private
groups, channel categories, sub-channels, forum channels, mute timers, chat archive, temporary
channels, read-only on demand, removing or timing out people, direct messages, video and voice calls.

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
| Delete for everyone | The author's message becomes "Message deleted". The text is kept for HR, as hidden messages are. Nothing is erased outside the yearly deletion. |
| Online, last seen, typing, status, profile card | Shown only to people who share a conversation with you. The card shows name, role, department, status and team photo. A status can expire. |
| Read ticks | One tick sent, two ticks read by everyone; message info lists who has read it. |
| Polls | 2 to 10 options, one or several choices, optional closing time. Voters are visible. |
| Events | Title, date, place, Going / Maybe / Can't. Going events appear in the member's calendar feed. |
| Meet button | Attaches a Google Meet link with a Join button. The member creates the link in Google. |

Every write stays an `api.*` function with rate limits and allowed/blocked tests.

## 3. Limits and risks

- **GIF search** needs an outside company (Google's Tenor API has shut down). Search words, and the
  member's IP address if pictures load directly, go to that company. It needs an account and an API
  key, and its free terms can change.
- **Voice channels** cannot be promised to leave the site untouched. They need the microphone allowed
  in the site's security headers, and use the free realtime allowance to connect people. Without a
  paid-style relay server some members on mobile or office networks will not connect, members'
  IP addresses are visible to others in the call, and calls work for about 6 people at most.
- **Presence and typing** reverse the earlier "none" choice. The free tier allows 200 open
  connections and 2 million realtime messages a month; about 60 members fits, and typing signals are
  throttled.

## 4. Questions for sign-off

1. **GIF search:** leave out (recommended), or use an outside GIF service?
2. **Voice channels:** leave out and use the Meet button (recommended), or build with the limits above?
3. **Online, last seen and read ticks:** can each member switch theirs off (recommended), or always on?
4. **Who can create polls and events:** everyone (recommended), or Tier 3 and above?
5. **Delete for everyone:** any time (recommended), or only within 24 hours?

## 5. Build order

Each phase ships on its own with database and screen checks.

1. Quote reply, swipe, formatting, drafts, forward, copy link, delete for everyone, full emoji, pin chats, description and icon.
2. Search, jump to date, saved messages, gallery, mentions view.
3. Link previews, several pictures, stickers (and GIFs if chosen).
4. Permissions, role mentions, slow mode, scheduled send, polls, events, Meet button.
5. Online, last seen, typing, @here, read ticks, status, profile card (and voice if chosen).
