# Design prototype: "The Night Library"

A clickable prototype of the proposed portal experience, separate from the real portal.
Sample data only; nothing is sent anywhere (state lives in the browser's localStorage).

Colour system (from @project.kitab's own posts and profile; event brands such as Catalysts of
Change, NSIDS and The Kitab Cup are deliberately excluded):
- **Organisation palette, everywhere:** navy `#061a2b`, Kitab teal (`#0b2f3b` → `#17707f` → `#208398`
  → `#6cc6d4`), mist `#c9e0e0`, white, and Kitab gold `#f2c200` for the single next action only.
- **Department colours, only inside that department's work:** its workspace page (the whole room takes
  the colour), its task cards and task pages, and its books on a member's shelf. Sample departments:
  Design `#b7a6f5`, Outreach `#ff8a6b`, Content & Social `#f59ac0`, Book Drives `#8fd18a`,
  Research `#7cc4f2`, Partnerships `#cde86a`. All take navy text.
- **Bookmark:** a member's small personal accent (ribbon, avatar, stamps), Kitab teal by default.

What it shows:
- **Department workspace** (`#/dept/<id>`): open work, team goal, recently finished, in the
  department's colour. Reached from "Your departments" on Home or from any task page.
- **Your First Chapter**: onboarding as a five-page book with Kitab Passport stamps, a bookmark
  colour that re-themes the portal, department shelves, and a press-and-hold promise seal.
- **Home**: bookshelf tile grid. A hero scene that follows the time of day and the season in India,
  a single gold "next step", hours, passport, personal shelf, and a team goal (no rankings).
  The "Department head" view adds a review queue.
- **Task wheel**: scroll a drum of tasks; the centred one lights up in its department colour; tick
  sound and vibration (when sounds are on); tap Start and the card expands into the task page.
  A plain List view sits beside it for people who prefer it.
- **Task page**: steps with a pencil strike-through, a progress ring, "Send for review" that adds a
  book to your shelf.
- **Focus mode**: generative music made live with the Web Audio API (Library, Monsoon, Night Train),
  a timer dial that glows with the music, an animated scene per mood, a chime in key at the end.

Prototype-only switches (theme, role, time, season, sounds, replay, reset) are under the dashed
**Prototype** button.

Run locally from the repo root (uses the Vite already installed in `web/`):

```
node web/node_modules/vite/bin/vite.js prototype/public --port 4180
```

Deploy (from this folder, cf CLI, free assets-only Worker `kitab-prototype`):

```
cf deploy public
```

No build step and no dependencies: plain HTML, CSS and JavaScript modules. Fonts are the same
self-hosted OFL fonts as the portal (Literata, Atkinson Hyperlegible Next).
