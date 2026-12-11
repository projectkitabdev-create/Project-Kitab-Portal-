---
version: 1
slug: "web-src"
primary_target: "web/src"
related_targets: []
---

# Surface brief: the member portal (all pages)

Scope: every page of the Project Kitab Member Portal (web/src). Mode: Operate.
Audience: department heads, HR, Integrated Operations and the board on laptops; volunteers on low-end Android phones.
Job: see what is mine to do, do it, see it counted; for heads, see what my department owes and who is loaded, and keep an auditable record.
Pinned by the owner: the emblem and wordmark, navy and gold, a dark interface; it must feel like an organisation's portal, polished and quick; never generic SaaS, cartoonish, cluttered or slow. The old Apps Script build is the reference for feel.
Unresolved: leaves and complaints wait for the old build's description (R6). All demo content is synthetic.

## Direction contract
THESIS: The Kitab Desk. The portal is the organisation's office: a calm dark workspace where every record has a reference, a status in words and a history, and where the person's own work and the credit they earned come first.
OWN-WORLD: A navy ramp (rail #0b2234, ground #071721, surface #0f2635, surface-2 #143246); gold #f5b800 only for "do this" and "you did this"; teal #5fc0d4 for links and the active item; a fixed six-colour status set shown as dot plus word. Atkinson Hyperlegible Next for text, Newsreader for titles and big figures, sentence case. Radius 8 for controls, 12 for cards. Flat: lines, not shadows.
STORY: A volunteer opens Home, sees the overdue and due tasks with their due slips and the reviewer's note, presses the one gold button and continues the work; later they see it approved and credited. A head opens the board, sees each stage's cards aligned, who is loaded and what waits on review, and reviews it.
FIRST VIEWPORT: Sidebar (wordmark, "Member portal", grouped navigation, secure-workspace footer); top bar (where you are, search Ctrl K, inbox bell with count, avatar with name and role). Home: greeting with date and departments, the one gold "continue" action, four counter cards, then Up next (due slip, title, status chip, reference, department, note, one button) beside This month, Recently credited and Onboarding. Phone: wordmark top bar, counters two by two, a fixed bottom bar (Home, My work, Inbox, More).
FORM: Comp A, "The Desk" (plans/comps/a-home.html, a-board.html), chosen by the owner on 3 December 2026. Signature: the due slip, a stamped library due date beside every task.
FINISH: unreviewed and undocumented is unfinished; each phase ends with the UI checks, screenshots at 1440 and 390, the detector, and DESIGN.md kept in step with what shipped.
