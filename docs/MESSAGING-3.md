# Messaging, part 3: one place to talk

Status: approved by the owner on 29 December 2026 from the prototype, with groups across departments added.
Migration `20270128000100_private_chats.sql`, tests `tests/99_private_chats.sql`.

## Why
Members used a second app for casual talk because the portal had no private chats and no groups of their own, and many
messages went unseen because notifications were off. This part puts all talk in one list.

## Decisions (owner, 29 December 2026)
These replace the 7 December 2026 decision not to have direct messages, and the "not picked" line in
`MESSAGING-2.md` about creating channels and private channels.

| Topic | Rule |
| --- | --- |
| Who | Active members only. Never volunteer accounts. |
| Private chats | Two people. Either can start one, unless one has blocked the other. |
| Groups | Any member can start one with people from any department. |
| Whole departments | Can be added to a group, as everyone or only directors and managers. Allowed for organisation leads, HR, and a director or manager when their own department is included. |
| HR access | None standing. HR names a member and writes a reason to list their private chats, and gives a reason again to open one. Both are logged. |
| Reports | Go to HR only, never to the people who run the group. If HR wrote the message, the Executive Council can review it too and its author cannot. |
| Blocking | Stops private messages both ways and adding each other to groups. The blocked person is not told. Team chats are unaffected. |
| Keeping | Nothing is erased from HR's record. The yearly deletion skips private chats and groups. |

Not settled: whether any members are under 18. The portal holds no ages. Stricter rules would be needed for them.

## How it works
- **Limits:** 60 people added by name per group, 10 new groups a day and 40 new private chats a day for each member.
- **Department groups follow the register.** People join and leave with their department. They can mute such a group but not leave it.
- **New people see earlier messages.** The Add screen says so.
- **Notifications** start at every message in private chats and groups. Each chat can be muted.
- **Closing a group** makes it read-only for everyone.
- **A message can become** a task (for people who may assign work), a set time, or a decision kept in the chat's details.
- **Chat beside the page:** on laptops (1100px and wider) the Chat button and message pop-ups open the chat beside the page. On phones and tablets they open Messages.
- **Ask on a task** opens a private chat with the other person on it, with the task's title already typed.
- **The list** shows pinned chats, then newest first. Team chats nobody has written in fold away. A gold count means a private message or a mention.

## Data
- `channels` gains the kinds `direct` and `custom`, a title, who started it, the pair key, the department scope and when it closed.
- `chat_members`, `chat_departments`, `member_blocks` and `message_decisions` are new. Members read their own through RLS and write only through `api.*` functions.
