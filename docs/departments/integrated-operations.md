# Integrated Operations: workflow and KPIs

Source: "Integrated Operations KPIs — November 2026", sent to the owner on 2026-12-02 and summarised
here, with names replaced by roles. Status: **covered by the workflow builder, Reports and Issues** (16 Dec
2026): the steps run as workflows, the KPIs run in Reports (feature F), and the escalation ladder is
the Issues page. The November targets are for
one month. The **escalation ladder** and the **Friday digest** are standing practice that the portal
should build in permanently.

## Job
"The board" here means the Executive Council, the trustees and the founders together (owner, 2026-12-02).

1. **Escalation control (core job):** settle department issues inside management, so the board gets
   only what is genuinely its business.
2. **Interim volunteer management**, until a Volunteer Management Director is in post.
3. **Hiring** that director, **people for campaigns** (with the Campaign Director), and **groundwork**
   for sector teams and college partnerships.

## The escalation ladder (standing rule)
**Department head → Integrated Operations Manager → Integrated Operations Director → Board.**
Each step tries to settle the issue first. Anything passed up goes **with a recommendation**.

Only three kinds of issue may go to the board directly:
- **Money:** any spend, donation or payment issue above an amount the board sets. *(Portal, 2026-12-03: no limit yet because there are no funds; a quarterly budget sheet comes later. See README D10.)*
- **Legal or registration:** anything affecting legal standing, registration or a signed agreement.
- **Reputation or safety:** a media issue, a partner complaint that could become public, or a
  volunteer's safety.

Anything else that reaches the board is an **unauthorised escalation**. That includes scheduling,
turnout, missed deadlines and disagreements between teams. The board logs every call or message and
tags each one as allowed or unauthorised.

## Director KPIs (November)
| # | KPI | Target |
|---|---|---|
| D1 | Unauthorised escalations | Week 1: ≤3. Weeks 2–3: ≤1 per week. Week 4: zero |
| D2 | Ladder adopted | Sent to all heads by 3 Nov; every head confirms in writing by 5 Nov |
| D3 | Friday digest | 4 of 4 sent by 6 pm Friday. One page: decisions needed, issues settled, issues open |
| D4 | Turnaround | 90% of issues settled, or sent up with a recommendation, within 48 h |
| D5 | Verified volunteer list | All ~400 contacted by 10 Nov; marked active or inactive by 15 Nov |
| D6 | Sector teams | Two Delhi sectors, each with a named Sector Lead by 20 Nov |
| D7 | Drives | ≥4 (2 per sector); turnout ≥60% of confirmed RSVPs; attendance logged |
| D8 | Collaborations | Zero cancellations; no new one accepted without **1.5×** the needed volunteers confirmed |
| D9 | Director selection | ≥3 shortlisted by 10 Nov; test task by 17 Nov; recommendation by 20 Nov |
| D10 | Handover | Acting director starts by 25 Nov; written handover (list, sectors, drives, partners) by 30 Nov |
| D11 | Campaign roles | Role descriptions by 9 Nov; ≥6 applicants; 2–3 on trial by 30 Nov |
| D12 | Colleges | 2–3 target colleges per sector with contacts by 15 Nov; MoU and pitch ready by 30 Nov |

## Manager KPIs (November)
| # | KPI | Target |
|---|---|---|
| M1 | One issue tracker | Live by 3 Nov; 100% of issues logged the day they arrive |
| M2 | Settled at Manager level | First response within 24 h on every issue; ≥80% settled without the Director |
| M3 | Digest draft | With the Director by 6 pm each Thursday |
| M4 | Unauthorised escalations | Within 24 h: speak to the head, send the issue back to the ladder, record the cause |
| M5 | Reactivation | Form sent by 5 Nov; two reminders by 10 Nov; ≥50% respond |
| M6 | One volunteer database | Name, phone, area, sector, availability, status, hours; updated within 24 h of every drive |
| M7 | Drive logistics | RSVP 7 days before; confirmations 48 h and 24 h before; attendance recorded the same day |
| M8 | No-show rule | Inactive list updated every Monday; **3 no-shows** moves a volunteer to it (portal, 2026-12-03: 3 no-shows *suggests* them; a person adds them by hand with a reason) |
| M9 | Sector groups | Group per sector live by 18 Nov, with every active volunteer in it |
| M10 | Selection logistics | Nominations by 7 Nov; test task to every shortlisted candidate by 12 Nov; scorecards by 18 Nov |
| M11 | Applicant pipeline | Role posts shared by 12 Nov; tracker current; trial tasks within 3 days of each application |
| M12 | College contacts | ≥6 colleges (3 per sector), each with a named coordinator, phone and email, by 15 Nov |

## Month-end review
Mark each KPI **Met** or **Missed**, with one line saying why. Every missed KPI gets a fix, an owner and
a December date. The board decides whether volunteer duties stay here or move to the new director. If
only two things go right, they should be **D1** and **M2**.

## Mapping to the current build
| Asked for | Exists today | Gap |
|---|---|---|
| Issue tracker with timestamps and outcomes | **Issues** page (feature E, migration 2200) | Built: the ladder with **IO Manager and IO Director as separate steps** (migration 2300; the Director holds the Integrated Operations role plus the Director rung role), first-response and settle timers, the allowed/unauthorised tag, and the Friday digest on the page and **emailed every Friday 5 to 6 pm** (migration 2400, `integrations/friday-digest`) |
| Friday digest | none | Generated draft from the tracker (decisions needed, settled, open), edited and sent in the portal |
| Volunteer database, RSVPs, attendance, no-shows | Volunteering entries (hours only) | **Drives**: sites, RSVPs, confirmations, attendance, no-show count (feature C) |
| Collaborations and colleges | none | **Partner register** (feature D), shared with PR and Expansions |
| Director hiring and campaign applicants | Appointments (internal roles) | Applicant tracker with scorecards (later) |
| KPIs marked Met or Missed each month | none | **KPI sets per role and period** with a month-end review (feature F) |
