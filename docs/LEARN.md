# Learn (volunteer portal)

Status: **waiting for the owner's sign-off** (26 Dec 2026). Nothing is built.

Volunteers find the module for their drive, pre-drive instructions and the Volunteer Guidelines in a new Learn tab. Curriculum Development owns modules; Volunteer Management owns instructions.

## To be decided by the owner (recommendations)
1. **Storage:** short steps as text in the database, so they work with no signal, plus a Google Drive link to the full version. No file uploads (README D11).
2. **Drive files:** "Anyone with the link can view". Volunteers sign in with their own Google accounts, so restricted files would refuse them. Modules hold no names, phone numbers or photos of children.
3. **Approval:** a Curriculum Development member writes; a different person approves (a head of that department or the Programs and Education director).
4. **Reading before a drive:** a reminder, not a lock. The drive lead sees who has read it.

## Data
- `learn_items`: kind (`module`, `instruction`), topic, age group (`5-7`, `8-10`, `11-14`, as in `work_library`), owner department, live version, retired or not.
- `learn_versions`: one row per version: title, goal, what to bring, steps (Show, Try, Apply, Share, with minutes), Hindi text, Drive link, writer, "not written by AI" confirmation, status (`draft`, `submitted`, `returned`, `approved`), approver, note. An approved version is never edited; a change is a new version, and the old one stays live until the new one is approved.
- `drives.learn_version_id`: the version chosen for the drive, kept for past drives.
- `learn_reads`: volunteer or member, version, time.
- `volunteer_feedback`: two optional answers, "Did the module work?" and "What was hard?".

## Rules
- Every write is an `api.*` function. The writer can never approve their own version, and the database enforces it.
- Volunteers read approved versions through one function. Waiting accounts get instructions only; declined and paused accounts get neither.
- Module feedback reaches Curriculum Development and Programs and Education leadership without the volunteer's name.
- Who has read a module: the lead of that drive and Volunteer Management only.
- Links: `https://drive.google.com` or `https://docs.google.com` only.

## Order
1. Team side: writing, approval, versions, access tests. 2. Learn tab and module page, saved offline. 3. Module on a drive, ticket reminder, "I've read it". 4. Feedback and totals.

Not included: quizzes, scores, video hosting. Kipo does not use modules at first.

## Needed from the team
Three to five finished modules with Drive links and age groups, the topic list, today's pre-drive instructions, and a fluent speaker for any Hindi version.
