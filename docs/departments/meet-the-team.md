# Meet the team: spec

Status: **built 16 Dec 2026** (migration 20261216009100, `web/src/pages/Team.tsx`, `web/src/components/team/`). New in this build; the old build had no equivalent.
This is a large feature: it shows member photos and details to every member.

The owner picked prototype **1 · Lineup** on 16 Dec 2026 (prototypes: `plans/comps/meet/`,
published as "Meet the team: three prototypes"). The prototypes use drawn stand-in faces; the real
page uses real member photos.

## What members see

**First visit (once per member).** After a member signs in for the first time and the Lid off
arrival has played, the portal opens the Meet the team tour over Today:

1. An intro card: "Meet the team. N people run Project Kitab."
2. For each group, a title card (name, one line on what the group does, a row of small photos),
   then one card per person: a large photo, name, role, "Ask me about", "Something about me" and
   "On the team since".
3. An end card that leads to the Meet the team page.

Back and Next buttons, the arrow keys and swiping move through the deck. Skip and Esc close it at
any time; a skipped tour still counts as seen. Reduced motion swaps every slide for a fade.

**The Meet the team page** (under Organisation in the rail). The groups as rows of photo tiles. Any
tile opens into the full card. The rail shows a "New" badge while there is a change the member has
not seen.

**When the team changes.** Each member's next visit after a change shows only what changed, not the
whole tour:

- **Someone added:** a short "New on the team" deck with their card(s), then the page, where their
  tile carries a "New" sticker until the member's next visit.
- **Someone replaced:** the previous holder's card dims into "Past team" while the new card rises
  beside it: "Asha takes over as Social Media lead from Rohan. Thank you, Rohan."
- **Several changes at once:** one deck with every change, in group order.

Members who join after a change just see the full tour with the current team.

## Who is on the team

The team is a **list of seats** (for example "Social Media lead"), each held by one member, kept by
the people who manage the team: the Executive Council, the Managing Trustee and Human Resources. Seats belong to a group: Executive Council,
Integrated Operations, the Campaigns team (added 16 Dec 2026, migration 9110) or Department leads. A seat list, rather than reading appointed roles
straight from the role records, means:

- "Replace a person" is one action: the seat keeps its place and gets a new holder.
- Managers choose the order cards appear in, and can leave a seat out without changing anyone's
  permissions.
- A change to someone's portal permissions never shows up in the tour by accident.

An **active** member can hold a seat, and so can someone who is **invited but has not signed in
yet** (owner, 27 Dec 2026), so a busy leader is not missing from the page. A seat gives no access:
their account stays invited until their own first sign-in. If a seat holder is deactivated or their
invitation is cancelled, their seat
shows "Seat open" on the page and is left out of the tour until a manager fills it.

## Managing the team

A "Manage the team" button on the page (for managers only) opens a sheet to:

- **Add a seat:** pick the group, write the role title, pick the member.
- **Replace the holder of a seat:** pick the new member.
- **Remove a seat**, or reorder seats within a group.
- **Edit the role title** of a seat.

Each add or replace has a tick box, on by default: **"Show this change to everyone on their next
visit."** Untick it for a correction (such as a typo in a role title) that shouldn't be announced.

Every change is logged in the audit log.

## What each card shows

| Field | Comes from | Who can change it |
|---|---|---|
| Photo | A team photo a manager uploads for the seat holder; initials on their colour when none | Managers |
| Name | Member records | HR, as now |
| Role | The seat's role title | Managers |
| Ask me about | Written by the member in Profile (max 80 characters) | The member; managers can clear it |
| Something about me | Written by the member in Profile (max 120 characters) | The member; managers can clear it |
| On the team since | The date the member took the seat | Nobody (set automatically) |

Until a member writes their two lines, those boxes are left out of their card rather than shown
empty. Nothing else from the member's record (email, phone, department membership, hours) appears.

## Faces (migration 20270107000200)

On the volunteer portal every photo is the same size, zoomed in a little with the face near the
middle (owner, 24 Dec 2026). `web/src/lib/faceFinder.ts` finds the face in a manager's own browser
when they add a photo; photos added earlier are done the next time a manager opens the page. It
saves only the face's centre and size (`team_photos.face_*`). It cannot tell who anyone is, and no
photo is sent to another service. If no face is found, the photo shows whole. The zoom is worked out in
`faceFrame.ts`. The detector and its model (`web/public/face`, 5.6 MB, MIT licence) are downloaded
only by managers with a new photo.

## How "shown again" works

- The team has a **version number**. Every announced add or replace raises it by one and records
  what changed.
- Each member stores the last version they saw. On sign-in, if the team is newer than that, the
  portal shows the changes between the two versions, then records the new version as seen.
- A member who has never seen the tour gets the full tour.
- Unannounced changes (the tick box off) update the page but don't raise the version.

## Build outline (after sign-off)

Migration range **9100–9199**.

- Tables:
  - `team_seats`: group, role title, holder, position, since;
  - `team_changes`: version, kind, seat, new holder, previous holder, when, by whom;
  - `team_seen`: member, last version seen;
  - the member's two lines, on `member_cards`.
- Reads through RLS for active members only. Writes through `api.team_add_seat`,
  `api.team_replace_holder`, `api.team_remove_seat`, `api.team_reorder`, `api.team_set_title`,
  `api.team_mark_seen` and `api.set_team_lines`, each SECURITY DEFINER with `search_path = ''`, with
  allowed and blocked tests.
- Photos: a new private Storage bucket `team-photos` (2 MB, JPEG/PNG/WebP, shrunk before upload).
  Every active member can read it; only managers can add or remove files. Free tier, no cost.
  A member's private card photo is never used.
- Frontend:
  - the tour (after the Lid off arrival);
  - the page;
  - the manager sheet;
  - the Profile fields for the two lines;
  - UI checks at laptop and phone widths.

## Decisions (owner, 16 Dec 2026)

1. **Photos:** managers upload a separate team photo for each seat holder, and every member sees it.
   The member's own card photo, and its "only me" setting, are untouched.
2. **Who manages the team:** the Executive Council, the Managing Trustee and Human Resources.
3. **Past team:** after a replacement, the previous holder stays on the page in a "Past team"
   section at the bottom, with the role they held and their dates. Managers can remove a Past team
   entry.
4. **Who sees it:** every signed-in member, including volunteers and interns.
5. **Volunteers and the public (24 Dec 2026):** the volunteer portal shows the team too. The public
   Coming Soon page shows the photo, first name and role of everyone in a seat with a team photo;
   approved volunteers also see full names and "Ask me about". A team photo is therefore a public
   photo. Rules: docs/VOLUNTEER-PORTAL.md, Meet the team.
6. **The public website (29 Dec 2026):** its Meet the team page (`/team`) shows the same people as the public Coming Soon page,
   by full name (migration 20270127000100, `api.team_for_website`). Coming Soon keeps first names. See site/README.md, Team.
