# Handbook shelf

Status: wanted by the owner on 7 Dec 2026 (docs/ROADMAP.md, section 6); built on 27 Dec 2026 in migration
`20270123000100_handbook_shelf.sql`. The points marked "proposed" are Claude's and can be changed.

## What it is
One page, **Handbook shelf** (`/handbook`), with every document a member should know, drawn as books on a shelf. A gold
edge means the book is waiting for you. A gold ribbon means you have read it. The page counts "4 of 6 must-read documents read".

## Rules
- **Who sees it:** every active member. Volunteers do not; they have Learn and the guidelines.
- **Who keeps it (proposed):** the Executive Council, the Managing Trustee and HR, the same people who keep Meet the team.
- **What a document is:** a title (up to 60 characters), a line or two about it, and a Google Drive link. No files are stored
  in the portal. The file must be shared in Drive so members can open it.
- **Must read:** the keeper ticks it. Every active member then gets one Inbox alert, and never more than one unread at a time.
- **Reading is a reminder, never a lock (proposed).** Nothing in the portal is held back from someone who has not read a document.
- **Editions:** a small correction keeps everyone's ribbon. "New edition" clears the ribbons and asks everyone to read again.
  Older reads stay on record.
- **Who has read what:** keepers see the count and the names of members who have not read the current edition. Other members
  see only their own ribbons.
- **Taking a document off the shelf** hides it and deletes nothing. A keeper can put it back.

## Where things are
- Tables `handbook_documents` and `handbook_reads`; nobody reads them directly.
- `api.handbook`, `api.handbook_mark_read`, `api.handbook_save`, `api.handbook_shelve`, `api.handbook_unread`.
- Page `web/src/pages/Handbook.tsx`, styles `web/src/styles/handbook.css`, tests `tests/99_handbook.sql`.
