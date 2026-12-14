# Executive Council: proposed workflow

Status: **proposed by Claude on 2026-12-02 at the owner's request.** It needs the Council's own
sign-off. It assumes **"the board" in the Integrated Operations plan means the Executive Council**;
the owner is asked to confirm this.

## Purpose
Set direction, take the decisions only the Council can take, and hold directors to account, while
**staying out of the day-to-day**. The escalation ladder exists so the Council's time goes to the
work that is genuinely its business.

## What only the Council decides *(proposed)*
1. **Money** above the limit it sets (the limit itself is a Council decision). *No limit yet: there are no funds. A quarterly budget sheet with logged expenses comes once funds are raised (README D10).*
2. **Legal and registration matters**, including signing MoUs and agreements.
3. **Reputation and safety:** media crises, partner complaints that could go public, volunteer or child
   safety.
4. **Appointments** of directors, and removal from leadership roles.
5. **Policies:** the volunteer hours framework, the hiring process, the guidelines, and the
   department workflows (each reviewed every 6 months).
6. **Expansion gates:** go or no-go for a new city (Gate A) and sustain or pause after a pilot (Gate B).
7. **Press releases** and naming the official spokespeople.
8. **Each month's priorities** and the KPI set for each director.

Everything else belongs to management. When something else arrives, the Council **logs it,
tags it as unauthorised, and sends it back to the ladder**. It doesn't solve it. That's how the
unauthorised-escalation count stays honest.

## Decision workflow
| Step | Rule |
|---|---|
| 1. Proposal | Comes with a recommendation from whoever raised it: options, cost, risk |
| 2. Discussion | In the portal (asynchronous) or at the meeting |
| 3. Vote | Through the portal's existing council decisions and votes (small-council rule applies) |
| 4. Record | Decision, reasons, **owner and due date**. A decision without an owner isn't finished |
| 5. Follow-up | Open decisions are reviewed at every meeting until they're done |

**Speed:** decisions within **7 days** of a complete proposal *(proposed; matches HR's escalation
window)*. **Urgent safety or reputation issues** are handled within 24 hours by any two members, and
ratified at the next meeting.

## Rhythm
| When | What |
|---|---|
| **Friday by 6 pm** | Receive Integrated Operations' **one-page digest** (decisions needed, issues settled, issues open). Read it before the weekend |
| **Fortnightly** (45 min) *(proposed)* | Meeting: decisions needed, open decisions, any red KPIs, one strategic topic |
| **By the 5th** | Monthly reports in from every director and HR |
| **Month end** | **KPI review:** each director's KPIs Met or Missed, with fixes, owners and dates. The unauthorised-escalation count is reviewed |
| **Quarterly** | Strategy: the expansion map, partner health, the volunteer pipeline, and next quarter's priorities |
| **Every 6 months** | Policy and workflow review, from the departments' proposals |

## Appointments (from the Volunteer Management Director selection)
Nominations from directors → shortlist (≥3) → test task → scorecards → recommendation to the
Council → decision → **written handover** from the outgoing or acting holder (people, partners, open
work) → announced. Every step is dated.

## Council KPIs *(proposed)*
1. Every complete proposal decided within 7 days.
2. Every decision recorded with an owner and a date.
3. Friday digests acknowledged (4 of 4).
4. The month-end review is held, and every miss has an owner.
5. Unauthorised escalations logged and sent back the same day (count trending to zero).

## Portal features
Council decisions, votes, governance policies and trustee sign-off **already exist**. To add: a log of
incoming items tagged **allowed or unauthorised**, the Friday digest inbox (feature E), the monthly
KPI review across directors (feature F), and gate decisions linked to Expansions cities.

## Governance policy votes (14 Dec 2026)

Owner decision (README §5, D5 changed): a governance policy change needs a vote from every active Executive Council voter and every active Integrated Operations member, including the Integrated Operations Director.

- A Council voter proposes the change, and the proposal counts as their yes.
- The proposal stays open until everyone has voted. It passes if more than half of the votes are yes; otherwise it is rejected and the policy stays as it was.
- Each person votes once, with a written reason. Votes are final.
- Integrated Operations members see Council in the menu, but the page shows them only the governance policy and the vote. "Needs you" asks everyone who has not voted yet.
- If a voter leaves the organisation before voting, anyone who votes can settle the proposal once everyone still active has voted ("Settle the vote").
- Migration 8300: `governance_policy_votes`, `app.is_policy_voter`, `api.council_review_policy` (now one vote each), `api.settle_policy_proposal` and `api.policy_vote_board`.
