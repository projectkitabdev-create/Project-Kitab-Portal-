---
name: Project Kitab · Member Portal
description: The Kitab Desk. A calm, dark organisation workspace: a top bar with the main links, search and the inbox (a bottom bar on phones), aligned cards, a reference and a status in words on every record, and Kitab gold only for "do this" and "you did this".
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
  page-title:
    fontFamily: "Newsreader Variable, Georgia, serif"
    fontSize: "1.875rem"
    fontWeight: 500
    lineHeight: 1.15
  section-title:
    fontFamily: "Newsreader Variable, Georgia, serif"
    fontSize: "1.25rem"
    fontWeight: 500
    lineHeight: 1.25
  item-title:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
  figure:
    fontFamily: "Newsreader Variable, Georgia, serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "tnum"
  reference:
    fontFamily: "Cascadia Mono, Consolas, ui-monospace, monospace"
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
---

# Design System: Project Kitab · Member Portal

## Overview

**The Kitab Desk.** The portal is the organisation's office: a calm, dark workspace where a member sees what is theirs to do, does it, and sees it counted. It replaces the "Darkroom Sheets" look (December 2026), which the owner found tasteless, cluttered and slow. The old Apps Script build is the reference for feel: plain, ordered, and clearly an organisation's tool.

Two jobs shape every screen:

1. **Track and audit.** Project Kitab is becoming a registered organisation. Every task, request, campaign, drive, issue and leave has a reference (`TSK-0142`), a status in words, an owner, a date and a history.
2. **Make volunteers want to work in it.** Home leads with the person's own work, the reviewer's notes and the credit they earned. Gold appears when there is something to do and when something was done well.

Mode: Operate. Restraint is the ambition: one sans for text, one serif for titles, aligned cards, no decoration that does not carry meaning. The one signature move is the **due slip**, a stamped library due date beside every task.

The approved comp lives in `plans/comps/a-home.html` and `plans/comps/a-board.html` (Comp A, "The Desk", chosen on 3 December 2026). Two parts of Comp B ("The Agenda") were adopted on the owner's request the same day: the top navigation on wide screens, and Home as an agenda. This file describes the build as finished in rework Phase 8 (4 December 2026).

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
- **One gold button per view.** Everything else is secondary or ghost.
- **Colour never stands alone.** Status, lateness and selection always carry a word or a shape too.

## Typography

- **Text:** Atkinson Hyperlegible Next, 15px/1.5, tabular figures. Chosen for readability on low-end Android phones.
- **Titles:** Newsreader 500, sentence case. Page titles 30px (25px on phones), section titles 20px. Item titles inside cards use the text face at 16px bold, not the serif.
- **Figures:** big numbers (counters, the due slip day) use Newsreader 600 with tabular numerals.
- **References:** `TSK-0142` is set in the system monospace (Cascadia Mono or Consolas), 12px bold, never wrapped.
- **Tagline:** the handwritten "har haath mein kitab" in Homemade Apple, only in the footer, on sign-in and on the face of the member card (owner approved, 4 December 2026).

### Hierarchy
1. Page title (serif 30px), with a one-line subline in `ink-2` underneath.
2. Section or card title (serif 20px).
3. Item title (sans 16px bold).
4. Body (sans 15px), small and metadata (sans 13px, `ink-3`).

### Named rules
- **Sentence case everywhere.** No tracked capitals, no typewriter legends.
- **Two families only** for interface text. The tagline is a signature, not a voice.

## Layout

- **Shell (wide, 1200px and up):** one 64px top bar in the rail colour, its ends lined up with the page content (max 1240px). Left to right: the wordmark; the main links (Home, My work, the department board named for the department, Requests, Drives, an Organisation menu, Records); the search field (Ctrl K); the inbox bell with its unread count; and the person's name and role, which open a menu with their own pages and Sign out. The links never shrink: the search field gives up width first, and below 1440px it becomes an icon button.
- **Shell (under 1200px):** a 56px top bar with the wordmark, bell and avatar, and a fixed bottom bar with Home, My work, Inbox (with its count) and More. More opens the grouped menu as a drawer.
- **Page:** content max 1240px, 32px side padding (16px on phones). The page header is an eyebrow, the title, a one-line lead, and the page's actions at the right.
- **Home:** a band with the date and departments, the greeting, a one-line summary ("You have 1 overdue task and 1 change request.") and four counters at the right. Then a two-column desk (`1fr 360px`): "Your agenda" on the left; This month, Recently credited and Onboarding on the right. The columns stack below 900px.
- **Organisation pages:** summary tiles head each page; lists and tables follow; creating or editing opens a drawer instead of an inline form.
- **Board:** a stage per column, each at least 216px wide, scrolling sideways when needed; team load and recently finished underneath.
- Spacing follows a 4/8 rhythm. Gaps between cards are 16px (grids) or 24px (sections).

## Elevation & Depth

Flat. Cards are separated by a 1px line and one step of the navy ramp, not by shadow. A shadow appears only on things that float over the page: the phone drawer, menus and the toast.

### Shadow vocabulary
- `shadow-float`: `0 12px 32px rgba(0, 0, 0, 0.35)` for drawers, menus and toasts.

## Shapes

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
Top-bar links are sans 14px bold in `ink-2`, the full bar height tall; the current page turns `ink` with a 2px gold underline. Menus (Organisation, your own pages) drop from the bar as a `surface` panel with `shadow-float`; each entry has an icon, a bold label and a one-line hint. Escape or a click elsewhere closes a menu and returns focus to its button. On phones, the bottom bar's tabs are icon over label, and the Inbox tab carries a gold count badge.

Phone chrome follows the phone's platform (`data-platform`, set by `theme-boot.js`); page content keeps the Desk look everywhere, and laptops are unchanged. **iPhone (Liquid Glass):** the top bar is a translucent material (blur 20px, saturate 180%) the page scrolls under; the tab bar floats as a capsule 10px above the home indicator with the selected tab in a glass lens; the More menu and bottom sheets are thicker glass with 28–32px corners. **Android (Material 3):** a solid top app bar with no divider; an 80px navigation bar on a tonal container with a 64×32 pill behind the selected icon and a pressed state layer; a 16px-cornered drawer; sheets with 28px corners and a 32×4 handle. Without backdrop-filter, with Reduce Transparency or with Increase Contrast, every bar is solid with a clear edge.

### Counters
Two forms. **Summary tiles** head the organisation pages: a card with the label (13px `ink-2`), the figure (Newsreader 30px) and a hint (13px `ink-3`). **The Home strip** joins four counters in one bordered row (two by two on phones): the figure above a short label. Either way the whole counter links to what it counts, and an overdue counter takes the late colour on its figure (and border, on a tile).

### Agenda
Home's list of everything assigned to the person, plus the drives they said they are going to, in date order. Groups: Overdue, Next two weeks (including change requests), Later, and Waiting on others. Each line holds the due slip, the title with its reference, department and priority, any reviewer note, a status chip ("5 days late", "Confirm you're coming") and one button. Only the first thing to do gets the gold button and a gold border; on phones the chip drops under the text and the button runs full width.

### Drawer
Creating, editing and reading a record's history happen in a right-hand drawer (`min(680px, 92vw)`, full height) over a dimmed page. It opens with a Close button and the form's heading, keeps focus inside, and returns focus to what opened it. A form in a drawer closes it when it succeeds and the page shows the result.

### Filter sheet (phones)
Below 600px a page's filters move into a **bottom sheet** (`FilterSheet`, built on Base UI's Drawer from `@base-ui/react`, which handles the swipe, snap points, focus trap and Escape). It opens at **half** the screen and snaps to **full** height; dragging down from half, or a quick flick, closes it. The header strip (grip and title) starts a drag; the content scrolls on its own; filter chips and the search box carry `data-base-ui-swipe-ignore`, so tapping them never moves the sheet. The page stays dimmed at either snap point. The footer shows Clear and a gold "Show N tasks" button at the bottom of whatever is showing. Base UI loads only on phones, the first time the Filters button appears. Records is the first user: one Filters button shows how many filters are on, and Status becomes chips inside the sheet.

### Share to a story
Under the member card, "Share to a story" opens a dialog with a 9:16 preview of a 1080×1920 image: the card front on the night sky, "Proud member of Project Kitab" and "Every hand, a book." below. It never shows the member ID or the verification code. "Include my photo" is ticked only when the photo is visible to members. On phones, Share opens the phone's share sheet (choose Instagram, then Story); elsewhere, Save image downloads the PNG. The image is made when the dialog opens, so Share runs straight from the tap.

### References
Every record shows its reference beside its status, as a four-digit sequence per type: `TSK` tasks, `REQ` requests, `CMP` campaigns, `ISS` issues, `LVE` leaves and `CPL` complaints. Drives have no reference; they are named by title and date. A reference is a button where it can open the record's history. Complaints stay out of Records, search and the audit log.

## Motion

Snappy and quiet. Hover and press change colour only, in 120ms. The phone menu drawer slides in 200ms and the filter sheet moves in 450ms (Base UI's timing for a full-width sheet), both on the drawer curve `cubic-bezier(0.32, 0.72, 0, 1)`; a quick flick closes either one, and the sheet has no transition while the finger is down. Nothing animates on page load, on keyboard actions, or on data. Reduced motion removes the slide and keeps a short fade.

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
- Don't animate page entrances, counters or lists.
- Don't put more than one primary button in a view.
