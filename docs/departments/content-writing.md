# Content Writing (Multimedia): workflow requirements

Source: the department's workflow document, sent to the owner on 2026-12-02 (summarised here; the
original stays with the owner). Status: **covered by the workflow builder** (16 Dec 2026): the department's steps run as a workflow
set up on the Workflows page, its KPIs run in Reports, and press-release editing runs on the Press page.

## Principles the portal must respect
- **Quality over quantity**, with **originality** and **factual accuracy**. Every statistic or claim
  needs a credible source. **AI may be used as a skeleton, never to write the piece.** The submission
  form says so and asks for sources.
- **Accountability:** every assignment has one owner, a deadline and an expected outcome. Delays are
  flagged in advance, not after.
- **Fair delegation:** work goes by availability, experience and interest. Don't lean on the same
  few people.
- **Specific feedback:** reviewers give actionable notes, never just "rewrite this".
- **Consistency:** one Project Kitab voice, adapted to each platform.

## What the department writes
| Format | Platform | What "done" means |
|---|---|---|
| LinkedIn article | LinkedIn | Researched argument, strong opening hook, clear conclusion, professional tone |
| Carousel copy | Instagram | Hook slide, one idea per slide, short enough for the design, takeaway or call to action |
| Website blog | Website | Long-form, original, structured, checked for grammar and facts |
| Captions | Instagram | Purpose-fit opening, context without repeating the visual, call to action |

## Targets
- **Per member, per month:** one blog, one LinkedIn article and one Instagram post.
- **Posting schedule:** LinkedIn twice a week, a website blog once a week, Instagram once a week.
  The **Education map** series starts alongside the informative Instagram posts.

## Workflow (stages)
Brainstorm → Assign (owner, deadline, format, purpose) → Research → Draft → Review (accuracy,
readability, voice) → Revise (loops) → Approved → **Hand-off**. A carousel goes to Graphic Design, a
caption to Social Media, a blog to whoever runs the website. Published (link recorded).
Heads publish blogs from the portal's Blog page (built 28 Dec 2026); see `website-blog.md`.

## Hand-offs
- **To Graphic Design:** approved carousel or post copy, plus the alt text for each slide. Copy is final
  before design starts (see `graphic-design.md`).
- **To Social Media:** the approved caption, ready to schedule (see `social-media-marketing.md`).
- **From Social Media:** content briefs taken from the two-week calendar.
- **From PR:** press-release drafts for fact-checking and editing.

## Hours (already in the portal)
The existing credit rules cover captions (batch of 5+), editing (per 1,000 words) and scripts or
campaign copy (pre-agreed). Articles and blogs use the word-range rules. No change is needed.

## Mapping to the current build
| Asked for | Exists today | Gap |
|---|---|---|
| Owner, deadline, outcome per piece | `work_assignments` | Format, platform and target publish date fields; the stage pipeline |
| Review with specific feedback | `work_submissions` review notes | Inline comments per paragraph (later) |
| Monthly 1 + 1 + 1 target per member | none | A per-member monthly progress view for the department head |
| Hand-off to Design and Social | none | Cross-department requests (see `README.md`, shared feature B) |
| Sources and the AI rule on submission | none | A "Sources" field and a "written by me" confirmation on submit |
