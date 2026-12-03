---
name: Project Kitab · Member Portal
description: The Kitab Desk. A calm, dark organisation workspace: grouped sidebar, a top bar with search and the inbox, aligned cards, a reference and a status in words on every record, and Kitab gold only for "do this" and "you did this".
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

The approved comp lives in `plans/comps/a-home.html` and `plans/comps/a-board.html` (Comp A, "The Desk", chosen on 3 December 2026).

## Colors

### Ground and surfaces
A navy ramp. The sidebar (`rail #0b2234`) and page ground (`ground #071721`) are the deepest; cards (`surface #0f2635`) lift one step; raised controls and hover (`surface-2 #143246`, `surface-3 #1a3d54`) lift again. Lines are `line #234055` and `line-strong #2f5670`. Nothing is translucent.

### Ink
`ink #eaf2f6` for text, `ink-2 #b9cad3` for secondary text, `ink-3 #87a0ad` for metadata and labels. All meet WCAG AA on every surface.

### Gold and teal
- **Gold `#f5b800`** means only "do this" or "you did this": the page's one primary button, unread counts, the current user's own card on a board, and credit (approved work, milestones). It is never decoration.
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
- **Tagline:** the handwritten "har haath mein kitab" in Homemade Apple, only in the footer and on sign-in.

### Hierarchy
1. Page title (serif 30px), with a one-line subline in `ink-2` underneath.
2. Section or card title (serif 20px).
3. Item title (sans 16px bold).
4. Body (sans 15px), small and metadata (sans 13px, `ink-3`).

### Named rules
- **Sentence case everywhere.** No tracked capitals, no typewriter legends.
- **Two families only** for interface text. The tagline is a signature, not a voice.

## Layout

- **Shell (laptop):** a 248px sidebar in the rail colour, then a 64px top bar and the page. The sidebar holds the wordmark with "IT AM portal" beneath, then grouped navigation (Me; Your department, or its name when the person has one; Organisation, folded; Help and profile), then the footer. The top bar holds where you are, the search field (Ctrl K), the inbox bell with its unread count, and the person's avatar with name and role.
- **Shell (phone, under 900px):** the sidebar becomes a drawer. A fixed bottom bar holds Home, My work, Inbox (with its count) and More (which opens the drawer).
- **Page:** content max 1240px, 32px side padding (16px on phones). The page header is the title, its subline, and the page's actions at the right.
- **Home:** greeting and the next action; four counter cards; then a two-column desk (`1fr 360px`): Up next and department activity on the left, this month, credit and onboarding on the right.
- **Board:** a stage per column, equal widths, cards aligned to a single grid; team load and recently finished underneath.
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
Sidebar items are 40px, icon plus label, `ink-2`. The current page has a `teal-soft` background, `ink` text and a teal icon; no side bar. Unread counts are gold badges at the right. Group labels are sans 12px bold `ink-3`, sentence case.

### Counters
A card with the label (13px `ink-2`), the figure (Newsreader 30px) and a hint (12.5px `ink-3`). The whole card links to what it counts. An overdue counter takes the late colour on its figure and border.

### References
Every record shows its reference beside its status. References are typed with their prefix: `TSK` tasks, `REQ` requests, `CMP` campaigns, `DRV` drives, `ISS` issues and complaints, `LV` leaves.

## Motion

Snappy and quiet. Hover and press change colour only, in 120ms. The phone drawer slides in 200ms with `cubic-bezier(0.22, 1, 0.36, 1)`. Nothing animates on page load, on keyboard actions, or on data. Reduced motion removes the slide and keeps a short fade.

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
