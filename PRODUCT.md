# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two primary audiences, equally important:

- **Volunteers**, mostly on phones: checking their tasks, logging volunteering hours, finishing onboarding and tracking progress toward certificates, often between school or college and a drive.
- **Department members, heads and the Executive Council**, mostly on laptops: assigning tasks, moving them through their department's workflow stages, reviewing submissions, onboarding new members and making governed decisions (appointments, policies, sign-offs).

Everyone signs in with Google and sees only what their department membership and appointed roles allow.

## Product Purpose

The Project Kitab Member Portal is the internal operating system of Project Kitab, an organisation with the mission "Har Haath Mein Kitab". It replaces the Google Apps Script + Firebase build and the shared sheets around it.

Success has two equal halves:

1. **One trusted system.** Every task, volunteering hour, onboarding step and Council decision lives in one place, with permissions and an append-only audit trail, so nothing gets lost in chats and sheets.
2. **Members stay engaged.** Volunteers want to come back: clear next steps, visible progress, certificates and a sense of belonging to their department.

## Positioning

Each department works through its own workflow (stages, task fields and a submission rule) instead of a generic to-do list, and every change goes through a checked, audited server function. That combination of per-department workflow and governed, auditable records is what a shared sheet or a general task app cannot truthfully claim.

## Operating Context

- Divisions contain departments; members belong to departments, and leaders hold appointed, department-scoped roles. Department workflows and how work flows between them are in `docs/departments/`.
- Core flows: onboarding (templates, HR review), work (assign → stages → submit → review → approve), department workspaces, the Volunteering Hours Programme (credit catalogue, caps, certificates), campaigns, Integrated Operations snapshot, Executive Council governance, notifications.
- The old Apps Script build is the feature reference; the new build reaches parity first, then improves (`PARITY.md`).

## Capabilities and Constraints

- **Devices and network:** many members use low-end Android phones on patchy mobile data. Pages must stay light and work on slow connections.
- **Language:** English (Indian English) only for now. Hindi or other languages may come later; avoid choices that would block them.
- **Minors:** some volunteers are under 18. Personal data and contact features need extra care; show people only what their role needs.
- **Cost:** every tool and service must be free; nothing that needs billing or a payment card.
- **Data:** not live yet. Synthetic data only; never real member data.
- **Security model:** users read through Row Level Security; every write is an `api.*` function. The interface never offers an action the server would refuse without explaining why.
- **Undecided:** open decisions D1–D7 are listed in README §5 and must not be decided silently. The proposed department workflows in `docs/departments/` still need the owner's sign-off.

## Brand Commitments

- Name: **Project Kitab**; product title "Project Kitab · Member Portal"; mission line "Har Haath Mein Kitab".
- Brand assets: `web/public/brand/` (emblem, wordmark, favicon, apple-touch-icon).

## Evidence on Hand

- Department workflows, KPIs and volunteer guidelines, summarised in `docs/departments/` (people's names replaced by roles).
- No real members, testimonials, statistics or photos exist yet. Do not invent member counts, impact numbers, quotes or people.

## Product Principles

1. **One source of truth.** If it matters, it is recorded once, with who did it and when.
2. **Every member knows their next step.** Each screen answers "what do I do now?" for that person's role.
3. **Departments work their own way.** Respect each department's stages and rules rather than flattening them.
4. **Built for the slowest phone in the room.** Light pages, large touch targets, nothing that depends on fast data.
5. **Care with people's data.** Least privilege by default, with extra care for minors.

## Accessibility & Inclusion

- WCAG 2.2 AA is required.
- Low-end Android phones on slow data are a primary context, not an edge case.
- English only today, kept ready for Hindi and other languages.
