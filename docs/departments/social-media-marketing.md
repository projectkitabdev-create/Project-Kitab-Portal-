# Social Media Marketing (Multimedia): proposed workflow

Status: **proposed by Claude on 2026-12-02 at the owner's request, not from a department document.**
It needs the department head's sign-off. Numbers marked *(proposed)* are starting points.

## Purpose
Social media is where people first meet Project Kitab, and it's the cheapest **volunteer recruitment
channel** the organisation has. The volunteer crisis in the Volunteer Management deck makes that the
top goal. The department plans what goes out, gets it made, publishes it, talks to the community and
measures what works.

## Principles
1. **Plan two weeks ahead.** A rolling two-week calendar is locked every Monday. Nothing is made
   in a panic.
2. **Every post has a job:** recruit, inform, show impact, thank, or announce. If it has none, it
   doesn't go out.
3. **Show the work, protect the children.** Real drive moments, only with consent; no identifiable
   child without consent; no names or exact locations of children.
4. **One voice.** Warm, clear, hopeful, never pitying. Content Writing owns the words, Graphic Design
   the look, Social Media the timing and the conversation.
5. **Reply like a person, within a day.** Comments and DMs are where volunteers are won.
6. **Measure, then change.** Monthly numbers decide next month's mix. Trends are tracked; nobody is
   blamed for an algorithm.

## Content pillars (the calendar's mix) *(proposed)*
| Pillar | Example | Partner department | Share |
|---|---|---|---|
| Impact | Drive recap, a child's learning moment (with consent) | Volunteer Management | ~30% |
| Learn with us | **Education map**, informative carousels, blogs | Content Writing, Curriculum | ~25% |
| Join us | Volunteer spotlight, "bring a friend", internship calls | Volunteer Management, HR | ~25% |
| Partners and news | Partner thank-yous, press, city launches | PR, Expansions | ~10% |
| Campaigns | Campaign milestones | Campaigns | ~10% |

**Posting schedule** (from Content Writing): LinkedIn twice a week; Instagram at least once a week
(the target is three, once the pipeline is steady); every new blog shared.

## Workflow (one post)
| Stage | Who | Rule |
|---|---|---|
| 1. Calendar slot | SMM Lead | Pillar, platform, date, goal. The calendar is locked **every Monday for the next two weeks** |
| 2. Brief out | SMM member | Same day: copy brief to Content Writing, design brief to Graphic Design (design gets **≥5 working days**) |
| 3. Assets in | CW + GD | Approved caption, final visuals, alt text |
| 4. Assemble | SMM member | Caption, hashtags, tags, alt text, link. **Consent check** on every photo |
| 5. Approve | SMM Lead | Brand, tone, facts, consent. Partner or press posts also need **PR**; campaign posts need the **Campaign Director**; anything sensitive goes up the escalation ladder |
| 6. Schedule | SMM member | With the platform's free native scheduler |
| 7. Publish and engage | Rota | First hour after posting: reply to comments. Comments and DMs answered within **24 h** |
| 8. Measure | SMM member | Reach, saves, shares, profile visits, **volunteer form clicks** at 7 days, recorded on the post |

**Drive recaps:** Volunteer Management's photo link arrives within 24 h of a drive. Social Media picks
photos within **48 h**, and the recap goes out within **7 days**, while volunteers still care.

## Community management
- A weekly rota. Every DM and comment is answered within 24 h.
- **Volunteer enquiry** → reply with the form link, then add to Volunteer Management's list.
- **Partner or school enquiry** → hand to PR the same day.
- **Media enquiry** → don't answer; send to PR within the hour.
- **Complaint or negative thread** → don't argue in public; a holding reply, then the escalation ladder.
  Anything that could become public is a reputation issue and may go to the board directly.
- **Safeguarding concern about a child** → straight to the Volunteer Management head and the
  Integrated Operations Director, immediately.

## Rhythm
- **Monday:** calendar locked for two weeks; briefs out.
- **Daily:** 15 minutes of community replies (rota).
- **Friday:** next week fully scheduled; a short numbers note.
- **Monthly:** the **analytics report by the 3rd working day** (already a 2 h credit rule). It covers
  what worked, what didn't, and the mix for next month. It feeds the management monthly report.

## KPIs *(proposed)*
1. The two-week calendar is locked every Monday (4 of 4 weeks).
2. The posting schedule is met (LinkedIn 2/week, Instagram ≥1/week).
3. 100% of posts pass the consent check.
4. 95% of comments and DMs answered within 24 h.
5. The monthly report is on time.
6. **Tracked, not scored:** follower growth, engagement rate, and volunteer form clicks from social.

## Hours (already in the portal)
Scheduling 1 h a week; monthly analytics 2 h; campaign planning and calendar 2–3 h, agreed first;
community management 0.5 h per session.

## Portal features needed
A **content calendar** (feature H), posts linked to their copy and design requests, a consent
checkbox, a per-post results field, a community rota, and an "enquiry hand-off" to PR or Volunteer
Management.

## Feature H: the content calendar (spec, 8 Dec 2026)
Built in migration 4600 (`supabase/migrations/20261208004600_content_calendar.sql`), the Calendar page
(`/calendar`). Written straight from this file and `content-writing.md` / `graphic-design.md` under the
owner's 8 Dec process (no separate sign-off). Nothing here touches the open decisions in README §5, and
no one new sees member data: the page shows posts and the planners' names, to the three departments
that already work together through requests.

**Who.** The three departments are listed in `app.content_departments()` (Social Media Marketing,
Content Writing, Graphic Design); heads come from the `department_head` role group scoped to the
department, the board from the `board` group.
| Who | Sees | Does |
|---|---|---|
| Members of SMM, CW, GD and their heads | Every post in the calendar | CW and GD read only: their work arrives as requests |
| SMM members | — | Plan posts (own them), brief CW and GD, assemble, schedule, publish, record results |
| SMM heads (the "SMM Lead") and the board | — | Everything a member does on any post, plus approve, send back, lock weeks, confirm consent for posts showing children |

**A post.** Date, platform (Instagram, LinkedIn, website, other), pillar (impact, learn, join, partners,
campaigns), goal (recruit, inform, show impact, thank, announce: "every post has a job"), title, notes,
owner, and **who it shows**: no one, adults only, or children. The choice is required when planning.

**Stages.** Planned → Approved → Scheduled → Published, or Dropped (with a reason).
1. **Plan.** An SMM member adds a post for a date from today up to 8 weeks out.
2. **Brief.** From the post, send a copy request to CW and/or a design request to GD (the existing
   requests, feature B), or link one already sent. The page warns when design gets fewer than 5 working
   days before the post date (guidance, as in feature B). Or mark "no copy needed" / "no design needed".
3. **Approve.** The SMM Lead approves when each linked request is delivered (or marked not needed).
   Sending back returns it to Planned with a note. Edits happen only while Planned.
4. **Consent check.** A post that shows people can't be scheduled until consent is confirmed, with where
   the consent is held (a note, optionally a link). Adults only: the owner or the Lead confirms. **Children:
   only the SMM Lead or the board confirms**, and must also confirm the post shows no child's name, school
   name or exact location. Changing who the post shows clears the check.
5. **Schedule.** Approved and consent-clear posts are marked scheduled (in the platform's own scheduler).
6. **Publish.** The post link (https) is recorded; the post is Published.
7. **Results.** Reach, saves, shares, profile visits and volunteer form clicks, recorded on the post (the
   page asks for them at 7 days; they can be updated).

**The two-week lock.** The Lead locks the calendar for a week (Monday) and the week after. In a locked
week only the Lead adds, moves or drops posts; members still brief, assemble and publish.

**The page.** The next 14 days as a rolling plan, day by day, plus posts that slipped (date passed, not
published) and published posts still waiting for results.

**Not in this version:** PR and Campaign Director sign-off on partner or campaign posts (the Lead approves;
they can be asked through a request), the community rota and enquiry hand-off, KPI numbers for feature F
(the consent KPI holds by construction: an unconfirmed post can't be scheduled), and an asset library.

## Post preview (spec, 2 Jan 2027)
Asked for by the owner, 2 Jan 2027. **Problem:** bad crops and cut-off captions are only seen once a post is out.

- **Where:** "What goes out" on a post in the content calendar, behind **Preview the post**. It follows the form as it is
  typed, and the approver sees the same preview before approving. Nobody sees a post they could not see before.
- **Instagram:** the feed (every slide in the first picture's shape), the profile grid (3:4) or the Reel (9:16), and the
  caption as far as "more".
- **LinkedIn:** the caption as far as "more" on a phone, and the pictures.
- **Notes under it:** "Fix this" for what Instagram refuses (a shape outside 4:5 to 1.91:1, over 30 hashtags, over 20 @ tags,
  no picture), and plain advice for slides that get cropped, a Reel that is not 9:16, links nobody can tap, and more than five
  hashtags. Notes never block saving or approving.
- **Sources:** shapes, hashtags and @ tags are from Meta's reference for publishing (read 2 Jan 2027). Meta still says 30
  hashtags; news reports since December 2025 say the app allows five, so more than five is advice, not a refusal. Neither
  network publishes where it cuts a caption: 125 characters (Instagram) and 140 (LinkedIn on a phone) are what most guides
  report. How LinkedIn arranges several pictures is our guess. The preview says it is a close guess.
- **Not included:** Stories, desktop views, and Reel subtitles (later).
- No database change. Code: `web/src/lib/postPreview.ts`, `web/src/components/PostPreview.tsx`. Test: `calendar-preview` and
  `calendar-preview-form` in the screen check.

## Tracked links (spec, 2 Jan 2027)
Asked for by the owner, 2 Jan 2027. **Problem:** nobody knows which posts bring volunteers.

- **A post's links:** "Links that count" on a post in the content calendar. Whoever may edit the post makes a link to volunteer
  sign-up (`volunteer.projectkitab.org/p/<code>`), to joining a team (`portal.projectkitab.org/apply?from=<code>`), or both.
- **Profile links:** `/p/instagram` and `/p/linkedin` always exist, for each account's bio, because nobody can tap a link in an
  Instagram caption. They count for the account, not for one post.
- **What counts:** a visit, once a day for each device, and a sign-up or application sent from that device within 30 days of
  the last link opened. Sign-ups are counted when sent, not when approved, and not taken back if someone withdraws.
- **Privacy:** daily totals only. Nothing says who visited or signed up, and nothing is written on a volunteer or an application,
  because people under 18 sign up too. The device keeps the link's code until sign-up.
- **Who sees the totals:** the readers of the content calendar, on the post and in Social insights ("What brings volunteers").
- **Limits:** a sign-up on another device is not counted. Anyone can open a link many times from different browsers, so visits are
  a guide. While sign-up is closed, visitors see Coming soon and only visits count.
- **Not included:** links to one drive, counting who turned up, filling in the "Volunteer form clicks" result.
- Migration `20270208000100_post_links.sql`, tests `tests/99_post_links.sql`, `web/src/components/PostLinks.tsx`,
  `web/src/lib/postLink.ts`.
