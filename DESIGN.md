---
name: Project Kitab · Member Portal
description: Darkroom Sheets. A dark working room where work sits on translucent sheets over a backlit navy tone ramp, and Kitab gold marks the one next action.
colors:
  gold: "#f5b800"
  gold-hi: "#ffcd3a"
  gold-ink: "#06101f"
  gold-edge: "#b88a00"
  z0: "#040b16"
  z1: "#06101f"
  z2: "#0a1830"
  z3: "#0d1d36"
  z4: "#122746"
  z5: "#16305a"
  z6: "#1e3b68"
  z7: "#2a4a78"
  z8: "#5f7aa0"
  z9: "#a9b9cf"
  z10: "#e9edf3"
  ink-subtle: "#8ea2bd"
  sheet: "rgba(30, 59, 104, 0.55)"
  sheet-2: "rgba(30, 59, 104, 0.66)"
  sheet-3: "rgba(42, 74, 120, 0.6)"
  rule: "rgba(169, 185, 207, 0.25)"
  rule-strong: "rgba(169, 185, 207, 0.42)"
  hatch-ink: "rgba(233, 237, 243, 0.16)"
  link: "#9fc3ec"
  success: "#7fd6ae"
  success-surface: "#0e2a2a"
  warning: "#f2cf6a"
  danger: "#ffb4a6"
  danger-surface: "#2c1620"
  danger-line: "#6e3a44"
  dept-1: "#b7a6f5"
  dept-2: "#ff8a6b"
  dept-3: "#8fd18a"
  dept-4: "#7cc4f2"
  dept-5: "#f59ac0"
  dept-6: "#cde86a"
  dept-7: "#f7b267"
  dept-8: "#e0a3f2"
  dept-ink: "#061a2b"
typography:
  display:
    fontFamily: "Oranienbaum, Bodoni 72, Didot, Georgia, serif"
    fontSize: "clamp(2.5rem, 1.6rem + 3.6vw, 4.5rem)"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "0.01em"
  headline:
    fontFamily: "Oranienbaum, Bodoni 72, Didot, Georgia, serif"
    fontSize: "clamp(2.25rem, 1.7rem + 2.2vw, 3.25rem)"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "0.01em"
  title:
    fontFamily: "Oranienbaum, Bodoni 72, Didot, Georgia, serif"
    fontSize: "1.5rem"
    fontWeight: 400
    lineHeight: 1.05
    letterSpacing: "0.03em"
  subtitle:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Courier Prime, Courier New, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0.08em"
  numeral:
    fontFamily: "Courier Prime, Courier New, ui-monospace, monospace"
    fontSize: "0.875rem"
    fontWeight: 600
    letterSpacing: "0em"
    fontFeature: "tnum"
  accent:
    fontFamily: "Playfair Display, Georgia, serif"
    fontStyle: "italic"
    fontSize: "0.82em"
    fontWeight: 500
  tagline:
    fontFamily: "Homemade Apple, Segoe Script, cursive"
    fontSize: "0.875rem to 1.125rem"
    fontWeight: 400
rounded:
  sm: "2px"
  md: "3px"
  lg: "4px"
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
    rounded: "{rounded.md}"
    padding: "0 24px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.gold-hi}"
    textColor: "{colors.gold-ink}"
  button-secondary:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.z10}"
    rounded: "{rounded.md}"
    padding: "0 24px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.z6}"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.danger}"
    rounded: "{rounded.md}"
    height: "44px"
  sheet-card:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.z10}"
    rounded: "{rounded.lg}"
    padding: "24px 32px 32px"
  desk-tile:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.z10}"
    rounded: "{rounded.lg}"
    padding: "16px 16px 24px"
  board-card:
    backgroundColor: "{colors.z3}"
    textColor: "{colors.z10}"
    rounded: "{rounded.sm}"
    padding: "8px 12px 12px"
  pill:
    backgroundColor: "transparent"
    textColor: "{colors.z9}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    height: "28px"
  status-pill-good:
    backgroundColor: "{colors.success-surface}"
    textColor: "{colors.success}"
    rounded: "{rounded.sm}"
    height: "26px"
  status-pill-bad:
    backgroundColor: "{colors.danger-surface}"
    textColor: "{colors.danger}"
    rounded: "{rounded.sm}"
    height: "26px"
  chip:
    backgroundColor: "{colors.z3}"
    textColor: "{colors.z10}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "44px"
  chip-selected:
    backgroundColor: "{colors.z5}"
    textColor: "#ffffff"
  input:
    backgroundColor: "{colors.z2}"
    textColor: "{colors.z10}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "44px"
  nav-link:
    backgroundColor: "transparent"
    textColor: "{colors.z9}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "44px"
  nav-link-active:
    backgroundColor: "{colors.z5}"
    textColor: "#ffffff"
  badge:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.gold-ink}"
    typography: "{typography.numeral}"
    rounded: "{rounded.sm}"
    height: "22px"
---

# Design System: Project Kitab · Member Portal

## Overview

**Creative North Star: "The Darkroom Exposure Record"**

The portal is a working room read like a darkroom printer's exposure record. Work sits on translucent sheets of film laid over a backlit navy tone ramp; titles are narrow high-contrast serif caps, legends and quantities are typewriter caps, and the motto is handwritten, all taken from the organisation's own Instagram posts. Load and conflict are drawn rather than only counted: line density shows how much a person carries, and a ninety-degree cross-hatch marks a task that is late or in conflict. Kitab gold is the one "filtration" colour. It marks the next action and the current selection, and nothing else.

Density is that of a workspace, not a dashboard of flat grey cards. Sheets overlap and step down the light table (the Home desk and the Workspace board both do this), so a page reads as a stack of film with depth and order. Motion is short, physical and rare: pages and navigation appear at once (members open them many times a day), buttons and cards give a 0.97 to 0.98 squeeze on press, hovers change colour only, and nothing runs longer than 300ms. Movement is kept for moments that need it: the mobile drawer, toasts, the success stamp, error shakes and the onboarding book. The interface is dark only; the emblem, wordmark, navy and gold are fixed brand commitments.

The confirmed anti-references are generic corporate SaaS, anything childish or cartoonish, and screens too dense to scan.

**Key Characteristics:**
- An eleven-step navy zone ramp (z0 to z10) is the only tonal scale; surfaces climb it one zone per tier.
- Translucent sheets with a one-pixel light rule and near-square corners (2 to 4px).
- The organisation's post typography: Oranienbaum serif caps for titles, Courier Prime typewriter caps for legends and numbers, one gold Playfair italic word, and the Homemade Apple tagline; Atkinson Hyperlegible Next for reading.
- One gold action per page, at the right of the page title.
- Hatch density for load, cross-hatch for a clash or a late task.
- Department colours appear only as small square swatches.

## Colors

A cold, backlit navy room with a single warm gold filter; everything else is a step on the ramp or a tint of white film.

### Primary
- **Kitab Filtration Gold** (gold): the one primary action per page, the next-step sheet's outline, the user's own task on the board, the selected chip's rule, the unread badge and text selection. Hover lifts to **Struck Gold** (gold-hi); text on gold is **Darkroom Ink** (gold-ink). **Gold Edge** (gold-edge) is reserved for the action edge token.

### Neutral
- **The Zone Ramp** (z0 to z10): z0 is the sidebar and roster floor, z1 the canvas, z2 sunken fields, z3 surfaces and board cards, z4 raised surfaces and hairline dividers, z5 hover and the active navigation segment, z6 strong lines and secondary hover, z7 a mid step, z8 light hatch lines, z9 muted text and done markers, z10 primary text and the densest hatch.
- **Ink Subtle** (ink-subtle): legends, captions and empty-state text.
- **Film Sheets** (sheet, sheet-2, sheet-3): translucent navy film for cards, tiles and lanes. Later sheets in a stack take the denser film so the stack reads as layered.
- **Light Rules** (rule, rule-strong): the one-pixel rules on every sheet, header underline and divider; rule-strong for borders on interactive sheets and lane heads.
- **Hatch Ink** (hatch-ink): the line colour for the clash cross-hatch.
- **Link Blue** (link): text links, text buttons and disclosure chevrons.

### Status
- **Signal Green / Amber / Coral** (success, warning, danger) with their dark surfaces (success-surface, danger-surface, danger-line): status pills, notices and late or overdue flags. Tuned as text colours on dark surfaces, not as fills.

### Department Swatches
- **Eight department hues** (dept-1 to dept-8): one per department, always light enough to take navy text (dept-ink). Used as a 8 to 10px square swatch beside a department's name, task or drive.

### Named Rules
**The One Filter Rule.** Gold marks only the next action and the current selection. The only other gold is the brand voice: the Home accent word, and the tagline on sign-in and the onboarding book. If gold appears anywhere else, it is wrong.

**The Swatch Rule.** A department colour never fills a large area. It is a small square (8 to 10px) or a thin spine beside the department's own work, never a background, header band or button fill.

**The Two Signals Rule.** Colour is never the only signal. Every status pill carries its text and a square dot as well as its tone; a late task is cross-hatched and labelled "late"; load is a count beside the hatch.

## Typography

**Display Font:** Oranienbaum (with Bodoni 72, Didot, Georgia), one weight (400)
**Body Font:** Atkinson Hyperlegible Next Variable (with Segoe UI, system-ui)
**Label/Mono Font:** Courier Prime 700 for typewriter-caps legends and for every quantity
**Accent Font:** Playfair Display Italic 500, for one gold word in a headline
**Tagline Font:** Homemade Apple, for "har haath mein kitab" only

**Character:** The type is taken from Project Kitab's own Instagram posts (Catalysts of Change, The Kitab Cup and NSIDS posts excluded), so the portal speaks in the organisation's voice. Narrow, high-contrast serif caps carry the headlines, as on the posts. Typewriter caps carry the legends, like the text on the torn-paper posts. One gold italic word gives the warmth that "members" and "month" give the posts, and the handwritten motto signs off. A highly legible humanist sans still carries every sentence a volunteer has to read on a low-end phone. All five families are free and self-hosted through Fontsource.

### Hierarchy
- **Display** (Oranienbaum 400, clamp(2.5rem to 4.5rem), 1.05, uppercase): the Home greeting only. The member's first name in it is the accent word.
- **Headline** (Oranienbaum 400, clamp(2.25rem to 3.25rem), 1.05, uppercase, 0.01em): every page title (h1).
- **Title** (Oranienbaum 400, 24px, 1.05, uppercase, 0.03em): sheet and card headings (h2), with a one-pixel rule under them; 36px on the next-step sheet and the workspace hero.
- **Subtitle** (sans 700, 18px, 1.3, sentence case): h3/h4 and inbox item titles.
- **Body** (400, 16px, 1.55): all reading text; leads at 18px in muted ink with a 62ch measure; long text capped at 68ch.
- **Label** (Courier Prime 700, 12 to 14px, 0.08em, uppercase, ink-subtle): page-context legends, navigation group labels, lane heads, tile labels, fact terms.
- **Numeral** (Courier Prime 600 to 700, 14px, tabular): counts, days left, load counts and badges. Large counts on tiles and the workspace hero use Oranienbaum 400 at 36 to 48px.
- **Accent** (Playfair Display Italic 500, 0.82em, sentence case, gold): one word in a headline at most, only on Home (the member's first name).
- **Tagline** (Homemade Apple 400): "har haath mein kitab", in the footer (muted ink), on the sign-in panel and on the onboarding book (gold). Never for any other text.

### Named Rules
**The Legend-Below Rule.** The page-context legend sits under the page title, never above it. There is no kicker or eyebrow line over a heading.

**The Tabular Rule.** Every quantity is set with tabular figures, so columns of numbers align and counts do not jitter when they change.

## Layout

A fixed left rail (236px, z0, one-pixel right rule) holds the emblem, wordmark, an Up next card and navigation grouped by purpose, and can fold to a 76px icon rail; below 900px it becomes a drawer that slides from the left edge over a dimmed scrim. A sticky top bar carries the user chip and the signature strip: the eleven zone steps drawn as a 3px band along its bottom edge (also a 6px band across the top of sign-in and access screens). Content is centred to a 1240px maximum.

Every page opens with the page header: title, then the page-context legend, then the lead, with the one gold action aligned to the bottom right of the title block and a one-pixel rule under the whole header. Below 600px the action stretches full width.

Spacing follows a 4/8 rhythm (4, 8, 12, 16, 24, 32, 48, 64). Page sections are 24px apart; sheets in a grid 16px apart.

**The Home desk.** At 1100px and wider, the next-step sheet (1.5fr) and four count tiles overlap by 12px and step down 8px each, with the later tiles on denser film. Below 1100px the desk is a two-column grid with the next step spanning the full width.

**The Workspace board.** Stage lanes sit side by side (minimum 128px each). Each lane's sheet is drawn behind it and stepped down 8, 16, 24 then 32px, overlapping the lane before it; review and done lanes use the densest film. At 1280px and wider the team-load roster takes a 240px column on the right. Below 600px the lanes stack in one column and stage progress turns vertical.

Breakpoints in use: 600px (phone to tablet), 700px (two- and three-column grids), 900px (rail appears), 1100px (desk overlap), 1280px (roster column).

## Elevation & Depth

Depth comes from three things together: tone (each surface tier is one zone up the ramp), translucency (film sheets with light backdrop blur over the ramp), and soft neutral shadows that fall down the ramp. Every shadow carries a faint one-pixel inset highlight on the top edge. There are no hard offset edges. Overlapping sheets cast a sideways shadow onto the sheet beneath, which is what makes the desk and the board read as stacked film.

### Shadow Vocabulary
- **Sheet rest** (`box-shadow: 0 1px 0 rgba(233,237,243,0.05) inset, 0 2px 10px rgba(2,6,14,0.35)`): cards, drive cards, issue cards.
- **Raised** (`box-shadow: 0 1px 0 rgba(233,237,243,0.05) inset, 0 10px 30px rgba(2,6,14,0.45)`): the task hero and other lifted sheets.
- **Floating** (`box-shadow: 0 1px 0 rgba(233,237,243,0.05) inset, 0 24px 64px rgba(2,6,14,0.6)`): sign-in panel, mobile drawer, toasts, dialogs.
- **Stack edge** (`box-shadow: -10px 0 20px -8px rgba(2,6,14,0.55)` on desk tiles; `10px 0 20px -8px rgba(2,6,14,0.6)` on board lanes): the shadow one overlapping sheet casts on the next.
- **Gold lift** (`box-shadow: 0 4px 14px rgba(2,6,14,0.45)`, `0 6px 18px` on hover): the primary button only; removed on press.

### Named Rules
**The Down-The-Ramp Rule.** Shadows are dark navy (rgba(2,6,14,...)) and soft. A raised thing gets a larger, softer shadow, never a harder or offset one.

## Shapes

Near-square film corners throughout: 2px for small things (pills, chips, swatches, board cards, lanes, nav items), 3px for buttons, inputs and avatars, 4px for cards, tiles and panels. There is no pill-rounded shape; even the "pill" token is 2px. Swatches and status dots are true squares. Every sheet has a one-pixel light rule as its border, and headings inside sheets sit on a one-pixel rule. Dashed rules mark absence or a disabled action (empty lane slots, a disabled primary button).

## Components

### Buttons
Flat film tabs that give where you press.
- **Shape:** near-square (3px), minimum 44px tall; the primary is 48px.
- **Primary:** solid Kitab gold with darkroom-ink text, 0 24px padding, a soft gold lift shadow. One per page, at the right of the page title.
- **Hover / Focus:** primary brightens to struck gold; focus is a paper-white two-ring halo (2px canvas, then 2px z10), never gold. Press scales to 0.97 in 90ms and springs back.
- **Secondary:** translucent sheet with a strong light rule; hover moves to z6. A pressed toggle takes z5 with a gold rule.
- **Text:** link-blue text, transparent, sheet on hover.
- **Danger:** transparent with coral text and a dark coral rule.
- **Disabled primary:** loses its gold entirely: transparent, dashed rule, subtle ink.
- **Pending:** a light sweep crosses the button only after 400ms.

### Chips
- **Style:** z3 surface, strong line border, 44px tall, sans 600 14px; a department chip carries a 10px square swatch.
- **State:** selected chips go to z5 with white text and a gold rule (border plus 1px inset).

### Pills and Status Pills
- **Pill:** transparent, strong light rule, 28px, typewriter caps in muted ink. Used for roles and tags.
- **Status pill:** text first, tone second, a 6px square dot third. Good (green on dark green), warn (amber on dark amber), bad (coral on dark coral); unknown statuses stay neutral grey-blue.

### Cards / Containers (Sheets)
- **Corner Style:** 4px.
- **Background:** translucent film (sheet).
- **Shadow Strategy:** sheet rest (see Elevation).
- **Border:** one-pixel light rule.
- **Internal Padding:** 24px; 24px 32px 32px from 700px.
- The heading inside a sheet is a 24px condensed-caps title on a one-pixel rule.

### Inputs / Fields
- **Style:** sunken z2 well with a strong line border, 3px corners, a soft inner shadow, 44px tall; the label is bold 14px sans above the control.
- **Focus:** the well lifts to z3 and takes the paper-white focus halo.
- **Error:** errors appear as a coral notice on dark coral beside the work, and shake once.

### Navigation
- **Purpose:** the sidebar answers two questions at a glance, "what should I do next?" and "where am I?", so a member who loses track can find their place without reading every link.
- **Up next:** the first thing in the rail is a gold-outlined card (gold typewriter label, the next step in one line, its action and an arrow). It shares its logic with the Home desk, so the two never disagree, and it hides while the member is already on that page.
- **Groups by purpose:** Today (Home, Inbox, My work, Focus), Your department (Workspace, Requests, Drives, Volunteering) and You (Onboarding, Getting started, My profile) are always open. Organisation (leadership and admin pages) folds away behind a toggle with a count; it opens by itself on any of its pages and remembers its state.
- **Items:** 44px rows with a 20px square-capped line icon, sans 600 label and a gold mono badge for counts. The current page is a filled z5 segment with white text and a one-line hint under the label saying what the page is for.
- **Hide menu:** at 900px and wider a footer button folds the sidebar to a 76px rail of icons (links keep their names for screen readers and as tooltips); the choice is remembered. This lets members who find a permanent menu distracting keep it out of the way.
- **Mobile:** below 900px the rail is a drawer (up to 300px) that slides from the left in 300ms and can be dragged shut; the rail toggle is not shown there.

### Home Desk (signature)
The next step is the one gold-outlined sheet (2px gold outline, a gold label, a 36px caps title, and the step's action). Four count tiles overlap it as stepped film: a tracked-caps label and arrow on a rule at the top, then a 48px condensed numeral and a short sentence. Tiles brighten to z6 on hover and the arrow nudges up-right.

### Workspace Board (signature)
Stage lanes are sheets drawn behind each lane and stepped down the light table. Each lane head is a tracked-caps stage name with a mono count on a strong rule. Board cards are z3 with a z5 border; the user's own task is outlined in gold with a gold title; a late task is cross-hatched and its days-left numeral turns coral. Each card ends with a day bar sized to the time left and a mono "12 d" count. Empty lanes show a dashed "Nothing here" slot.

### Team Load Roster (signature)
A z0 panel at the right of the board: one row per person with the name, an 18px hatch bar whose line density rises with open tasks (four steps), and the mono count beside it. A "Needs attention" legend below summarises late work and idle people in words.

## Do's and Don'ts

### Do:
- **Do** take every colour, size, radius and duration from `tokens.css`; components never hard-code a colour.
- **Do** give each page exactly one gold primary button, placed at the right of the page title.
- **Do** put the page-context legend under the title, then the lead.
- **Do** lay work out as translucent sheets with a one-pixel light rule and 2 to 4px corners.
- **Do** draw load as hatch density with the count beside it, and mark a late or clashing item with the 90° cross-hatch plus a text label.
- **Do** set every quantity in tabular figures (Courier Prime for small counts, Oranienbaum for large ones).
- **Do** show status as text plus tone plus a square dot.
- **Do** keep touch targets at least 44px (48px for the primary action) and stack lanes into one column below 600px.
- **Do** keep motion under 300ms and remove it under prefers-reduced-motion.

### Don't:
- **Don't** use a light theme or light page backgrounds; the interface is dark only.
- **Don't** use gold for anything except the next action and the current selection, and don't use gold as the focus ring.
- **Don't** fill a large area with a department colour; it stays a small square swatch.
- **Don't** let colour be the only signal for status, lateness or load.
- **Don't** place a kicker or eyebrow line above a heading.
- **Don't** use hard offset shadows, pill-rounded shapes or flat grey cards with coloured pills.
- **Don't** add a second gold button to a page; secondary actions are film-sheet buttons.
