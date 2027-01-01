---
name: Project Kitab · Member Portal
description: The Geometry Box. A calm organisation workspace built like a stamped-tin geometry box, in Kitab navy, gold and teal. Home is a bento of coloured lids (gold for the one thing to do, teal for the next seven days, navy for what you finished) over a pressed-in well of raised tiles. Four menu items per role, a reference and a status in words on every record, and Kitab gold only for "do this" and "you did this".
colors:
  rail: "#0b2234"
  ground: "#071721"
  surface: "#0f2635"
  surface-2: "#143246"
  surface-3: "#1a3d54"
  line: "#234055"
  line-strong: "#2f5670"
  ink: "#eaf2f6"
  ink-2: "#b9cad3"
  ink-3: "#87a0ad"
  gold: "#f5b800"
  gold-hi: "#ffcd3a"
  gold-ink: "#10202c"
  gold-soft: "rgba(245, 184, 0, 0.12)"
  teal: "#5fc0d4"
  teal-soft: "rgba(95, 192, 212, 0.12)"
  lid-gold: "#f5b800"
  lid-teal: "#5fc0d4"
  lid-navy: "#0b2234"
  lid-navy-night: "#05121b"
  lid-ink: "#0b2234"
  overdue: "#ff8a6b"
  st-todo: "#9fb3bf"
  st-doing: "#7cc4f2"
  st-review: "#b7a6f5"
  st-changes: "#f7b267"
  st-done: "#8fd18a"
  st-late: "#ff9c8a"
  dept-1: "#b7a6f5"
  dept-2: "#ff8a6b"
  dept-3: "#8fd18a"
  dept-4: "#7cc4f2"
  dept-5: "#f59ac0"
  dept-6: "#cde86a"
  dept-7: "#f7b267"
  dept-8: "#e0a3f2"
typography:
  display-home:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(56px, 7vw, 92px)"
    fontWeight: 800
    lineHeight: 0.92
    letterSpacing: "-0.04em"
  display-lid:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  page-title:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 500
    lineHeight: 1.15
  section-title:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 500
    lineHeight: 1.25
  item-title:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
  figure:
    fontFamily: "Archivo Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "tnum"
  reference:
    fontFamily: "Martian Mono Variable, Consolas, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 700
    letterSpacing: "0.02em"
  tagline:
    fontFamily: "Homemade Apple, Segoe Script, cursive"
    fontSize: "0.875rem"
    fontWeight: 400
rounded:
  sm: "8px"
  md: "12px"
  pill: "999px"
spacing:
  sp-1: "4px"
  sp-2: "8px"
  sp-3: "12px"
  sp-4: "16px"
  sp-5: "24px"
  sp-6: "32px"
  sp-7: "48px"
  sp-8: "64px"
components:
  button-primary:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.gold-ink}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.gold-hi}"
  button-secondary:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.surface-3}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.sm}"
    height: "40px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "20px"
  status-chip:
    backgroundColor: "rgba(255, 255, 255, 0.05)"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "0 9px"
    height: "24px"
  due-slip:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    width: "52px"
  input:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
    height: "44px"
  nav-link:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "40px"
  nav-link-active:
    backgroundColor: "{colors.teal-soft}"
    textColor: "{colors.ink}"
  badge:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.gold-ink}"
    rounded: "{rounded.pill}"
    height: "18px"
  lid:
    backgroundColor: "{colors.lid-gold}"
    textColor: "{colors.lid-ink}"
    rounded: "30px"
    padding: "24px 26px"
  well:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    rounded: "32px"
    padding: "18px"
  tile:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "20px"
    padding: "12px 14px"
    height: "76px"
  socket:
    backgroundColor: "#030c14"
    rounded: "{rounded.pill}"
    width: "48px"
  coin:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.lid-ink}"
    rounded: "{rounded.pill}"
    width: "42px"
---

# Design System: Project Kitab · Member Portal

## Overview

**The Geometry Box.** The portal is the organisation's office, built like the stamped-tin geometry box every Indian schoolchild carries: each kind of thing sits in its own compartment. A member sees what is theirs to do, does it, and sees it counted. It grew out of "The Kitab Desk" (Comp A, 3 December 2026), which kept the organisation's order but felt heavy: too many blocks, menus and counters. The old Apps Script build is still the reference for feel: plain, ordered, and clearly an organisation's tool.

Two jobs shape every screen:

1. **Track and audit.** Project Kitab is becoming a registered organisation. Every task, request, campaign, drive, issue and leave has a reference (`TSK-0142`), a status in words, an owner, a date and a history.
2. **Make volunteers want to work in it.** Home leads with the person's own work, the reviewer's notes and the credit they earned. Gold appears when there is something to do and when something was done well.

Mode: Operate. Restraint is still the ambition: one sans for text, a display face for big titles only, no decoration that does not carry meaning. The material is the one indulgence, and it carries meaning: **raised** things can be pressed, **pressed-in** things hold other things. Two signature moves: the **due slip**, a stamped library due date beside every task, and the **coin**, which drops into this week's tray when you hand work in.

The approved comp is `plans/comps/ux-d.html` (Comp D, "The Geometry Box", chosen by the owner on 5 December 2026, in Project Kitab's own colours). The build plan is `plans/comps/ux-build-plan.md`; its eight decisions were settled by the owner the same day and are written into this file. The build lands in steps: the shell (rail and floating tab bar) is in place, and pages not yet restyled keep the flat Desk look until their batch lands.

## Principles

These seven come from the UX critique of 5 December 2026 (`plans/comps/ux-critique.md`). Every screen is checked against them.

1. **"What do I do now?" first.** The first block under the title answers it for this person's role, by name, with one button. If the answer is "nothing", say so and say what comes next ("You're clear. Next: Reading circle, Sat 6 Dec").
2. **At most 3 primary actions per screen.** One is the primary button. The other two are secondary. Everything else goes in a ⋯ menu, a drawer or the record page.
3. **Details live in drawers.** A list line holds a reference, a title, a status word, a date and one action. History, notes, fields, team load and settings open in a drawer (laptop) or a sheet (phone). The page never grows to show detail.
4. **Counts only where you act on them.** A number appears only when clicking it leads to the thing to do: "3 to review", not "0 with reviewer". Zero is never shown as a counter; it becomes a sentence or disappears. Badges are for unread and waiting-on-you only.
5. **Four primary menu items per persona.** Today and My work for everyone, then two role items. Everything else goes under More (phone) or the menu under your name (laptop), and is reachable from Ctrl K, which lists every page the person may open. (The critique allowed five; the owner chose four with comp D.)
6. **Motion and sound only at moments that matter.** Allowed: finishing a task; an approval or a credit arriving; a milestone; opening and closing a drawer or sheet. Never on page load, on counters or on keyboard actions, and on lists only in the one exception under Motion. Every such moment has a reduced-motion form: a fade or a still state of the same meaning, with the sound off. Sound plays only after a deliberate action. The sounds are recordings from SND01 "sine" by Dentsu Lab Tokyo (snd.dev), free for commercial use; the files ship inside the portal (web/public/sounds) but are never offered for download on their own.
7. **One memorable moment, earned.** The portal's "woah" is tied to the person's own progress, never to arrival. The same screen visited twice looks the same unless something was done. On Home that moment is the coin.

## Colors

### Ground and surfaces
A navy ramp. The top bar (`rail #0b2234`) and page ground (`ground #071721`) are the deepest; cards (`surface #0f2635`) lift one step; raised controls and hover (`surface-2 #143246`, `surface-3 #1a3d54`) lift again. Lines are `line #234055` and `line-strong #2f5670`. Nothing is translucent, except the iPhone navigation chrome (see Navigation).

### Day and night
The portal follows the clock in India: the day theme from 06:00 to 18:30, the night (navy) theme otherwise. A member can pin Light or Dark on their own device from the theme picker; the choice is kept in that browser only. The day theme keeps every role and name: a mist ground `#f3f6f8`, white rail and cards, navy ink `#0b2234`, teal `#0a6b80`. Gold used as text or a border becomes `gold-text #855f00` / `gold-edge #a37600` so it meets AA on white. `theme-boot.js` sets the theme before the first paint, so there is no flash; a theme change cross-fades. Focus mode is always night.

### Ink
`ink #eaf2f6` for text, `ink-2 #b9cad3` for secondary text, `ink-3 #87a0ad` for metadata and labels. All meet WCAG AA on every surface.

### Gold and teal
- **Gold `#f5b800`** means only "do this" or "you did this": the page's one primary button, unread counts, the current user's own card on a board, and credit (approved work, milestones). It is never decoration, with one exception the owner approved on 4 December 2026: the gold foil sun and rays on the Sun halo member card, which is a printed object rather than interface.
- **Teal `#5fc0d4`** is the system colour: links, the active navigation item, focus-adjacent selection and neutral progress bars.

### Lids: the one named exception (owner decision 2, 5 December 2026)
A **lid** is a large tinted container that groups one kind of thing. Lids are the only place a big area of colour is allowed, and each colour has exactly one meaning:

| Lid | Colour | Means | Where |
|---|---|---|---|
| Gold lid | `lid-gold #f5b800` (gradient `#ffcd3a` to `#e8a900`) | the one thing to do now | Home's focus lid |
| Teal lid | `lid-teal #5fc0d4` (gradient `#84d3e2` to `#42abc2`) | time: the next seven days | Home's days lid |
| Navy lid (the tray) | `lid-navy #0b2234` by day, `#05121b` by night | what you have done | Home's week tray |

- **Coral `#ff8a6b` (`--overdue`) is for overdue only**: the "Late" dimple, and nothing else. It is the same colour as the `dept-2` swatch, but as a fill it only ever means late.
- Lids keep their colours in both themes: they are printed tin. Inside a gold or teal lid the ink is always daylight navy (`lid-ink #0b2234`, class `.daylit`); inside the navy tray it is always night ink (`.nightlit`).
- Gold as a fill for buttons and coins keeps its meaning. The gold lid does not make gold decoration elsewhere acceptable.
- A page gets a lid only when it has a clear "one thing". Lists go in wells, as tiles. Lids must not spread to every card.

### Status set
Every status is shown as a dot plus a word, never colour alone:

| Status | Colour | Used for |
|---|---|---|
| To do | `#9fb3bf` | not started, draft, invited |
| In progress | `#7cc4f2` | in progress, open |
| With reviewer | `#b7a6f5` | submitted, pending review or approval |
| Changes requested | `#f7b267` | changes requested, warnings |
| Done | `#8fd18a` | approved, completed, active |
| Late or blocked | `#ff9c8a` | overdue, rejected, cancelled, errors |

### Department swatches
`dept-1` to `dept-8` appear only as an 8px rounded square beside a department's name. They never fill a card or a button.

### Named rules
- **One primary button per view.** Everything else is secondary or ghost. On a restyled page the primary button is navy by day and gold by night, so it never sinks into the gold lid.
- **Colour never stands alone.** Status, lateness and selection always carry a word or a shape too.
- **Lids are the only big colour.** Gold, teal and navy lids mean what the table above says, and coral means overdue. Nothing else is tinted.

## Typography

Prototype D (owner picked D for every page, December 2026) replaces the earlier faces. Both are self-hosted through Fontsource (OFL), so no font is fetched from Google and the Content-Security-Policy is unchanged.

- **Text and titles:** Archivo (variable). Body 15px/1.5 with tabular figures. Page titles and lid titles use Archivo 800 condensed (`font-stretch` about 80-85%), sentence case, tight leading.
- **Labels and references:** Martian Mono, small, for rail group labels, references such as `TSK-0142` and stat labels. Never wrapped, never under 12px.
- **Figures:** big numbers (count boxes, due slips, the Focus clock) use Archivo 800 with tabular numerals.
- **Tagline:** the handwritten "har haath mein kitab" in Homemade Apple, only in the footer, on sign-in and on the face of the member card (owner approved, 4 December 2026).
- Atkinson Hyperlegible, Bricolage Grotesque and Newsreader are retired. Older token names (`--font-serif`, `--font-accent`) now point at Archivo so pages not yet touched still render in the D faces.

### Hierarchy
1. Page title (Archivo 800 condensed, about 52px on laptops), with a one-line subline in `ink-2` underneath.
2. Section or card title (Archivo 800, 20-26px).
3. Item title (Archivo 700, 16px).
4. Body (15px), small and metadata (13px, `ink-3`); labels in Martian Mono.

### Named rules
- **Sentence case everywhere.** No tracked capitals.
- **Two families only** for interface text: Archivo for everything you read, Martian Mono for labels and references. The tagline is a signature, not a voice.
- **Nothing under 12px.**

## Layout

- **Shell, Geometry Box:** on laptops (700px and wider) a 240px dark-tin **rail** on the left: the wordmark, the Ctrl K finder (a pressed-in field), the 4 links for the person's role (see Navigation), then the bell and you at the foot. The current link is a raised white pill. On phones a **floating tab bar**: a navy capsule 10px off the edges and above the safe-area inset, with Today, My work, Inbox and More; the current tab is a raised gold pill. The page is padded by the bar's height so it never covers the last tile. Under 700px a 56px top bar carries the wordmark, the bell and the avatar.
- **Page:** content max 1240px, 32px side padding (16px on phones). The page header is an eyebrow, the title, a one-line lead, and the page's actions at the right.
- **Home: the bento box.** Max 1180px wide on the tin ground.
  - **Head:** "Good evening, <first name>", then "Your work (n)" in the display face (the count in weight 300, `ink-2`), then one summary sentence that carries the counts, overdue in bold. At the right, the round **date coin** shows today in India (day in Bricolage 800, weekday and month at 13px; 112px, 76px on phones), with the full date in visually hidden text. There is no counter strip and no sky. (The sign-in sky was retired on 15 Dec 2026 for the signed-out landing; see "Signed-out landing".)
  - **Bento:** a grid of `minmax(0, 7fr) minmax(0, 5fr)` with areas `"focus tray" "days tray" "rest rest"` and an 18px gap. On phones (under 700px) it is one column in the order **focus, days, rest, tray**, with a 14px gap.
  - **focus:** the gold lid with the one thing to do now (the existing ranking: late, then sent back, then due date). It holds the page's only primary button. With nothing to do it says so ("Nothing in your box.") and what comes next.
  - **days:** the teal lid with the next seven days as dimples, plus a coral "Late" dimple when anything is overdue, and a pip per item due. Tapping a dimple filters the well to that day (owner decision 6).
  - **tray:** the navy tray with this week's finished work as gold coins in at least 5 sockets, then up to 3 lines naming the work and, once approved, the reviewer, so credit by name is kept.
  - **rest:** the well with everything else as tiles under Due now, This week and Later, a link to "All my work", and "With your reviewer (n)" as one folded line at the foot, opened in place.
  - "This month" is not on Home; it lives on `/contribution` only (owner decision 8). A fresh milestone is a tile at the top of the well; onboarding is a Due now tile until HR signs it off.
  - Tiles and the focus button open the task in the drawer in place.
- **Organisation pages:** summary tiles head each page; lists and tables follow; creating or editing opens a drawer instead of an inline form.
- **Board:** a stage per column, each at least 216px wide, scrolling sideways when needed; team load and recently finished underneath.
- Spacing follows a 4/8 rhythm. Gaps between cards are 16px (grids) or 24px (sections).

### Folding phones and tablets (owner, 26 December 2026)

Between a phone and a laptop (`web/src/styles/tablet.css`):

- **700 to 1199px:** the rail is a slim 88px column of icons with their names. Counts sit on the icon; "Needs you" and "Pinned" become dividers.
- **820px and up:** My work shows the wheel with the task beside it. Messages has two panes from 700px.
- **1100px and up:** the laptop layout, so a tablet on its side gets it, with the slim rail.
- **Half folded:** where the browser reports the fold, the two panes meet at it.
- **Folding while in use:** the layout follows without a reload, and unsent text stays. JavaScript must read sizes through `useIosPhone`, `useTwoPanes` or `useWide`, never once at load. The on-screen keyboard must not change the layout.
- **Check it:** `UI_SIZES=890x626,744x1133,1180x820 npm run check:ui`, and the `fold` screen.

### Laptop layout (owner, 25 December 2026)

From 1100px (`web/src/styles/laptop.css`; phones and the iPhone look are unchanged):

- **Full width.** Pages have no maximum width. Pages made of sections use `two-up`: two across while each stays readable, and an odd one fills its row.
- **Related pages in one bar above the page.** The shell draws it (`lib/sections.ts`), so it sits in the same place on every page and stays while pages load, with every page of the section in it. The title comes under it, with the page's own action at the right.
- **Glide: the marker moves, the links do not** (owner, 1 Jan 2027). The marker of the related-pages bar, the laptop menu and the phone tab bar can be tapped, dragged and flicked (`lib/glide.ts`). Every page of a section is in its bar; there is no More. The links stay real links; the marker is a hidden copy cut to shape. Keyboard moves are instant, and nothing travels for people who ask for less motion.
- **Moving icons.** Shapes and movements from lucide-animated (MIT) are kept as data in `lib/movingIcons.ts` and played by the browser, about 5 KB instead of 70 KB for the library. They play on hover and when the marker lands, once. Drives is our own: a book settling into an open hand.
- **Loading shapes match the page.** `components/Skeleton.tsx` holds one line per page, built from the page's own cards; change it when the page's layout changes. A page opened earlier in the visit shows what it had and refreshes. The `steady-pages` screen check walks every page and fails if the bar or a title moves.
- **Records open beside the page.** `<Drawer beside>` docks a record on the right and the page stays usable. One at a time; Escape or Close dismisses it. Forms stay modal, so a stray click cannot lose typing.
- **My work** keeps the wheel; the centred task opens beside it and follows it. **Today** adds the week written out by day and the latest messages. **Messages** shows who is in the chat.


## Elevation & Depth

Two materials, and depth always says what a thing does. Pages not yet restyled stay flat (a 1px line and one step of the navy ramp).

- **Raised** things can be pressed or opened: lids, tiles, buttons, chips, the date coin, the current navigation item. They carry `--raise` (lids, the coin) or `--raise-sm` (tiles, buttons, chips): a 1px highlight on the top edge and a soft drop shadow.
- **Pressed-in** things hold other things: wells, fields, segmented controls, sockets, empty dimples, quotes. They carry `--well`: an inner shadow from the top and a 1px highlight on the bottom edge.
- **Pressables go down.** On `:active` a raised thing moves down 1px and swaps its raise for the well shadow, in 120ms. Under reduced motion it swaps the shadow only and does not move. A checked choice stays pressed in.
- **No glow.** Shadows are tinted navy (`rgba(7, 23, 33, …)`) or black only, never gold, teal or coral. A ring (the selected wheel card, today's dimple) is a solid 2–3px line, not a blur.
- **The tin.** The page ground and drawers carry `--tin`, a faint fractal-noise texture (an inline SVG data URI, no file to download), so the box reads as stamped metal. It never sits behind text inside a tile.
- Lids keep their own ink in both themes (`.daylit`, `.nightlit`), and set every surface variable they use, so nothing from the page theme leaks in.

### Shadow vocabulary
| Token | Day | Night | For |
|---|---|---|---|
| `--raise` | highlight + `0 12px 24px -12px rgba(7,23,33,.42)` | highlight + `0 16px 28px -14px rgba(0,0,0,.85)` | lids, the date coin |
| `--raise-sm` | highlight + `0 4px 8px -4px rgba(7,23,33,.32)` | highlight + `0 4px 8px -4px rgba(0,0,0,.7)` | tiles, buttons, chips |
| `--well` | `inset 0 2px 6px rgba(7,23,33,.16)` + bottom highlight | `inset 0 2px 7px rgba(0,0,0,.55)` + bottom highlight | wells, fields, sockets |
| `--shadow-float` | `0 12px 32px rgba(11,34,52,.16)` | `0 12px 32px rgba(0,0,0,.35)` | drawers, menus, toasts |

## Shapes (Geometry Box)

Restyled surfaces are rounder: lids 30px (26px on phones), the well 32px (26px), tiles 20px, drawers 28px on their open side, fields and choices 14px, buttons and chips fully round, sockets, coins and dimples circles.

## Shapes (pages not yet restyled)

Radius 8px for controls (buttons, inputs, nav items, the due slip) and 12px for cards. Chips and badges are fully round. Avatars are circles.

## Components

### Buttons
40px high (44px touch target on phones), 8px radius, sans 14px bold. Primary is gold with navy ink; secondary is `surface-2` with a `line-strong` border; ghost is transparent with `ink-2` text. A button may carry a leading or trailing 18px icon.

### Status chips
24px round chip: a 7px dot in the status colour, the word in the status colour, a faint border mixed from the same colour.

### Cards
`surface` with a 1px `line` border and 12px radius. A card head (title left, a link or count right) sits above a card body; lists inside a card are separated by 1px lines that run edge to edge.

### Due slip (signature)
A 52px box with a 1px border: the day in Newsreader 20px, the month below in small capitals. Late slips turn red (`st-late`), the next one due has a gold border. It appears beside every task in a list.

### Inputs / Fields
44px, `ground` background, `line-strong` border, 8px radius. The label sits above in sans 14px bold; hints below in `ink-3`. Focus shows the standard focus ring.

### Navigation
**Draft C, "Needs you"** (owner's pick, 9 Dec 2026). Nothing a person may open is hidden, and the rail stays short because it shows what needs them rather than every page.

**Laptop rail**, top to bottom:
1. **All pages** (Ctrl K): every page the person may open, grouped (Me, Your department, Organisation, Help and profile), each with an icon, a label and a one-line hint. Typing narrows the list and also finds records by reference. Each page has a pin beside it.
2. **The four links everyone has:** Today, My work, Messages (unread count) and Inbox (unread count). The first item is called **Today**, not Home (owner decision 5).
3. **Needs you**, from `api.my_needs`: one gold-tinted link per kind of thing waiting on the person (reviews, requests, leave, issues, Council votes and so on), with a count and a short reason. The heading carries the total. The section is absent when nothing waits; the person's own items never count.
4. **Pinned:** pages the person pinned in All pages, at most 5, kept in this browser (localStorage, per member). Each persona starts with a set until the person changes it:

| Persona | How the shell knows | Starting pins |
|---|---|---|
| Council | `useCanSeeCouncil()` | Council, Dashboard |
| Integrated Operations | `useCanSeeOperations()` | Operations, Requests |
| Department head (Division Directors count) | `useManagedDepartments().length > 0` | Board, Reviews (`/management`), Drives |
| Volunteer | default | Board, Drives |

   A pinned page already shown under Needs you is not repeated. "Pin a page" opens All pages.
5. **Your menu** at the foot, opening upward from your name: Help and profile, the theme picker and Sign out. Escape or a click elsewhere closes it and returns focus to its button.

The links scroll inside the rail, so your name stays at its foot.

**Phone:** the floating tab bar keeps four tabs for everyone: Today (carrying the Needs you total), My work, Messages and All pages. All pages rises as a sheet with the same groups and search, then the theme picker and Sign out. There is no drawer. Today shows Needs you as the first group of tiles in its well, and its summary sentence names the first two.

- Visibility is a convenience only: the database enforces every permission.
- The rail and floating tab bar landed with the shell step (owner decision 7).

Phone chrome follows the phone's platform (`data-platform`, set by `theme-boot.js`) for the top bar and the bottom sheets (All pages among them); the tab bar is the Geometry Box capsule on every phone, and laptops are unchanged. **iPhone (Liquid Glass):** the top bar is a translucent material (blur 20px, saturate 180%) the page scrolls under; bottom sheets are thicker glass with 28–32px corners. **Android (Material 3):** a solid top app bar with no divider; sheets with 28px corners and a 32×4 handle. Without backdrop-filter, with Reduce Transparency or with Increase Contrast, every bar is solid with a clear edge.

### Counters
**Summary tiles** head the organisation pages: a card with the label (13px `ink-2`), the figure (Newsreader 30px) and a hint (13px `ink-3`). The whole tile links to what it counts, and an overdue tile takes the late colour on its figure and border. **Home has no counter strip**: its summary sentence carries the counts, and a zero is never shown as a counter (principle 4).

### Lid
A raised, tinted container for one kind of thing (`.lid` with `.lid--gold`, `.lid--teal` or `.lid--navy`). 30px corners (26px on phones), 24px × 26px padding (20px on phones), `--raise`, a gradient of its colour, and a title in the display face at 22px. Gold and teal lids are `.daylit`; the navy tray is `.nightlit`. Lid colours mean only what the Colours table says.
- **Focus lid (gold):** a navy knob with the task's icon, the due slip, a status chip and when it is due; the task title in display 700 up to 44px; reference, department and priority; the reviewer's note on a white paper tag tilted −0.6°, clamped to 3 lines; then the page's primary button (at least 52px high) at the foot.
- **Days lid (teal):** eight columns: Late (only when something is overdue) and the next seven days. Each is a weekday label (12px bold) over a **dimple**: pressed-in when nothing is due, raised white when something is, ringed in navy for today, raised coral for Late. Pips under a dimple, one per item due, show how many. A dimple with work is a button that filters the well to that day.
- **Week tray (navy):** the title and "n this week", a pressed-in strip of at least 5 **sockets**, each holding a gold **disc** once something is finished, then up to 3 raised lines naming the work and the reviewer. With nothing yet it says "What you finish lands here as a coin."

### Well
A pressed-in compartment that holds a list (`.well`): `surface-2`, `--well`, 32px corners (26px on phones), 18px padding. Group headings inside are 13px bold `ink-3` (Due now, This week, Later). With nothing in it, one sentence says why ("Nothing else. The gold lid has all of it."). Fields, segmented controls and the wheel are wells too.

### Tile
One record in a well (`.tile`): a single button, at least 44px high (76px on Home), 20px corners, `--raise-sm`, presses in on `:active`. Left to right: the due slip; the title (15.5px bold) over a line with the reference, department and one detail; one status chip; a chevron. On phones the chip moves under the title. A tile opens the record in the drawer. It replaces Home's agenda line; the list never grows to show detail (principle 3).

### Box pages
An ordinary page joins the Geometry Box with `.page.box` (every signed-in page has it since batch 3; Focus keeps its own dark room inside the page). The same materials as Home, without lids:
- **Title** in the display face, 800 at `clamp(36px, 4.4vw, 56px)`; section headings in display 700 at 22px. Record titles inside slabs stay in the text face (16px bold).
- **Sections** (`.card`) are wells: `surface-2`, `--well`, 28px corners (24px on phones), no border.
- **Records** (request cards, inbox updates, issues) are raised slabs: 20px corners, `--raise-sm`, no border. An unread update carries a 3px gold edge on its left.
- **Summary tiles** are raised; a tile that links presses down.
- **Buttons and chips** are fully round and raised and press down; a pressed or chosen one sits in the well shadow with a teal edge. The primary button is navy by day and gold by night.
- **Fields and quotes** are pressed in, with 14px corners; fields keep their 1px border so their edge meets 3:1.
- **My work's wheel** (kept by the owner): the wheel is a well, its cards raised slabs, the chosen card a step lighter with a solid 2px gold ring.
- **Page-specific pieces** follow the same rule: drive desk steps and department board lanes are wells; register rows, board task cards and Guide stops are raised slabs (a task card keeps its gold or late border); Onboarding's book is a raised slab. Guide stops and board cards press down like buttons.

### Places globe

The one full-page surface: the map is the page (owner, design B, 14 December 2026). A globe in the
portal's own colours floats on the tin, drawn by `lib/mapStyle.ts` in a night and a day palette. The
title, views and primary button float top-left and top-right; a strip of raised state and city chips runs
along the bottom; the chosen place opens as a panel on the right (a bottom sheet under 900px). Teal marks
places: a filled coin for a running city, a dashed one for a city being opened.

### Coin
The signature moment for finished work (principles 6 and 7). When you **hand work in** (the submit succeeds) or confirm "I'm coming" to a drive, the tile presses in, a gold coin arcs from it into the next empty socket of the week tray, and the rows below close the gap. `coinToTray()` in `lib/motion.ts` plays it; it returns a Promise, and the page reloads its data only after it resolves, so the grid does not jump under the animation. The ghost tile and the coin live in a layer outside React. A reviewer's approval arrives later and is not a live moment: it shows as the reviewer's name on the tray line.

| Element | Starts | Duration and curve | Motion |
|---|---|---|---|
| Source press | 0 | 110ms | translateY 1px, well shadow |
| Tile ghost | 110ms | 200ms, `cubic-bezier(0.23,1,0.32,1)` | fades and drops 8px |
| Coin | 110ms | 480ms | X on `cubic-bezier(0.33,0,0.3,1)`; Y lifts, then falls; spins to −220° |
| Drop sound, disc, ring | 590ms (lands) | disc 220ms squash, ring 360ms | disc scale 1.25→0.92→1; ring 1→1.5, fading |
| Rows below | 110ms | 280ms, `cubic-bezier(0.77,0,0.175,1)` | FLIP into the gap |
| Reduced motion, or socket off screen | — | about 240ms | the disc fades in; no flight, no sound |

- The `drop` sound is SND's soft "select" sound. It plays only when sounds are on, and never under reduced motion.
- A second hand-in within 8 seconds gets the coin without the sound.
- Home plays the coin instead of the date-stamp slip, never both (`Notice` is told the page celebrates itself). Pages without a tray keep the slip.
- The live region still says "Handed in: <title>".

### Signed-out landing
Anyone who is signed out (a first sign-in, or after signing out) sees the landing (`pages/Landing.tsx`, `styles/landing.css`; owner pick: prototype A, 15 December 2026). It replaced the sign-in sky. Signed-in members never see it or download it.

- **The way straight in.** A gold "Sign in with Google" button sits in the fixed top bar the whole way down, beside "Here to get on with it?". The same button ends the page in the finish tin. The farewell note and any sign-in error show above the headline.
- **One authored moment.** The Geometry Box tin tilts toward the cursor. Scrolling slides its lid down and off (ease-out cubic), and four compartments (Today, My work, Drives, Messages) settle in with a 60ms stagger. Each one links to the section that explains it, and takes focus only once the lid is off. Each example settles down into place once, the first time it scrolls into view.
- **The field.** Behind everything is a halftone contour map (`components/landing/dotField.ts`), drawn by a WebGL shader with a 2D canvas fallback. The cursor raises a hill on a critically damped spring and lights the nearby dots teal-hi (never gold). A press sends a ring out, and scrolling drifts the map. It redraws only while something moves.
- **Reduced motion.** The lid fades instead of sliding, the box does not tilt, the field is still, and the examples fade without moving.
- Everything is scoped under `.lp` with `lp-` class names, so portal styles do not reach in.

### Arrival after sign-in
When a member comes back from Google sign-in, the portal opens with the Lid off arrival (`components/Arrival.tsx`, `styles/arrival.css`; owner pick, 15 December 2026). It plays once per sign-in, never on an ordinary open or a reload: `signIn()` leaves a flag in session storage (`lib/arrival.ts`), and the first signed-in load within ten minutes takes it. It does not play after the first-time intro or a joint lobby, which are their own welcome.

- **The beats (about 1.9s).** The landing's tin drops in with the member's first name on its sticker, overshoots and settles; a sheen crosses the lid; the lid pops its catch, swings down and away, and the box kicks up; the four coloured compartments pop in, 55ms apart; a ring of teal-hi halftone dots runs out across the screen; the labels fade and the open tray grows to the screen's edges, opening a window onto Today underneath.
- **Skippable.** A click, tap or key press finishes it at once.
- **Reduced motion.** No tin: the ground fades off the portal in about a third of a second.
- **No loading panel before it.** While the session and the intro checks run straight after a Google sign-in, the loading stages show the arrival's plain ground (`.ar-hold`, #071721) instead of "Connecting your workspace", so the screen goes from Google to the tin with nothing in between. Screen readers still hear the loading status.

### Loading
While the portal connects, the loading panel shows its title, then a small navy tray in which three gold coins drop one by one, sit and lift out again (`BoxLoader`, 2.1s a round): the same coins finished work becomes on Home. It is a status, not a page-load flourish, so it may move; it uses transform and opacity only, and no glow. Under reduced motion the coins only fade in and out. Before the app's code has arrived, `index.html` shows the wordmark and the same tray ("Opening the portal…") so a slow phone never sees a blank page; React replaces it on its first render. The boot screen has no title, so the 4-second budget still measures the real title.

### Agenda (retired on Home)
Home's agenda lines become tiles in the well (see Tile and Layout › Home). Pages not yet restyled keep their list lines.

### Drawer
Creating, editing and reading a record's history happen in a right-hand drawer (`min(680px, 92vw)`, full height) over a dimmed page. It opens with a Close button and the form's heading, keeps focus inside, and returns focus to what opened it. A form in a drawer closes it when it succeeds and the page shows the result.

### Filter sheet (phones)
Below 600px a page's filters move into a **bottom sheet** (`FilterSheet`, built on Base UI's Drawer from `@base-ui/react`, which handles the swipe, snap points, focus trap and Escape). It opens at **half** the screen and snaps to **full** height; dragging down from half, or a quick flick, closes it. The header strip (grip and title) starts a drag; the content scrolls on its own; filter chips and the search box carry `data-base-ui-swipe-ignore`, so tapping them never moves the sheet. The page stays dimmed at either snap point. The footer shows Clear and a gold "Show N tasks" button at the bottom of whatever is showing. Base UI loads only on phones, the first time the Filters button appears. Records is the first user: one Filters button shows how many filters are on, and Status becomes chips inside the sheet.

### Share to a story
Under the member card, "Share to a story" opens a dialog with a 9:16 preview of a 1080×1920 image: the card front on the night sky, "Proud member of Project Kitab" and "Every hand, a book." below. It never shows the member ID or the verification code. "Include my photo" is ticked only when the photo is visible to members. On phones, Share opens the phone's share sheet (choose Instagram, then Story); elsewhere, Save image downloads the PNG. The image is made when the dialog opens, so Share runs straight from the tap.

### References
Every record shows its reference beside its status, as a four-digit sequence per type: `TSK` tasks, `REQ` requests, `CMP` campaigns, `ISS` issues, `LVE` leaves and `CPL` complaints. Drives have no reference; they are named by title and date. A reference is a button where it can open the record's history. Complaints stay out of Records, search and the audit log.

## Motion

Snappy and quiet. Hover changes colour only, in 120ms. On restyled surfaces a press moves the thing down 1px and swaps its raise for the well shadow (see Elevation), also in 120ms. The phone menu drawer slides in 200ms and the filter sheet moves in 450ms (Base UI's timing for a full-width sheet), both on the drawer curve `cubic-bezier(0.32, 0.72, 0, 1)`; a quick flick closes either one, and the sheet has no transition while the finger is down. Nothing animates on page load, on keyboard actions, or on data; the loading tray (see Components › Loading) is a status, not decoration. Reduced motion removes the slide and keeps a short fade.

**Don't animate lists, with one exception (owner decision 3).** After a coin, the rows below the tile that left close the gap with FLIP (280ms, `cubic-bezier(0.77,0,0.175,1)`), at most once per hand-in. Nothing else in a list moves: not on load, not on filter, not on sort. Under reduced motion the rows simply take their new places.

## Performance & Accessibility

- **Pages load on demand.** Only the shell and Home ship on the first visit; every other page is a separate file, fetched as soon as the pointer or keyboard focus reaches a link to it, and My work and Inbox are fetched when the browser is idle. React and Supabase sit in their own files, which change rarely.
- **Caching.** Files under `/assets` carry a content hash and are cached for a year (`web/public/_headers`).
- **Budget.** On a low-end Android profile (360px, CPU slowed 4x, Slow 4G) every screen must show its title within 4 seconds of a cold load; `UI_PHONE=1` in the UI check enforces it.
- **Accessibility.** WCAG 2.2 AA. The UI check runs axe-core on every screen at 1440px and 390px, with drawers and menus open, and fails on any serious or critical finding. Accessible names start from the visible words (Label in Name); extra context goes in visually hidden text, not in an `aria-label` that replaces them. Links inside running text are underlined. Text is never under 12px, touch targets are at least 44px on phones, and the first Tab stop is "Skip to main content".

## Do's and Don'ts

### Do:
- Lead every page with the person's own work and the one next action.
- Show a reference, a status word and a date on every record.
- Give credit back: show approved work and the reviewer's note to the person who did it.
- Keep cards aligned to one grid; let tables be tables.
- Use synthetic data only in demos and screenshots.

### Don't:
- Don't use gold for decoration, headings or borders that mean nothing.
- Don't use capitals, typewriter legends, hatching, overlapping or stepped sheets.
- Don't add leaderboards or rankings between volunteers.
- Don't animate page entrances, counters or lists (the one exception: rows closing the gap after a coin).
- Don't put more than one primary button in a view.
- Don't add glow: no coloured or blurred light around anything.
- Don't tint a card that is not a lid, and don't use coral for anything but overdue.
- Don't set body text, labels or buttons in the display face.

## One surface (29 Dec 2026)
No card sits inside another card. (A picture of something else, such as the post preview, is not a card.) What is inside a card is set apart by space and a hairline (`web/src/styles/flat.css`). Where the inner things are the cards (tasks on the board and on the wheel), the box around them goes. Chat bubbles, controls, fields and the member card are not cards. `nestedCards` in `web/scripts/ui-check.mjs` fails a member portal screen that breaks this.
