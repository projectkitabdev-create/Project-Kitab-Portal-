# Today, tailored to each department, role and tier

Approved by the owner on 1 January 2027 from a clickable prototype. It replaces the single Today that everyone shared.

## What a person sees

1. **One gold card:** the one thing to do now. For someone who leads, other people's waiting comes before their own next task, unless theirs is late or sent back. With neither, the first alert from their department's tool takes the card. "Do this later" puts it behind the rest until tomorrow, on that device only.
2. **After that:** what needs them, the department's alerts, then their own work by date.
3. **Four numbers:** the department's first, then their own. A number with no data is left out, never guessed.
4. **The department's own block,** then work between departments, the week and the coins.
5. **Four folders:** up to four Google Drive links chosen by the department's head, then the portal's own shelves.

| Level | What the page is for |
| --- | --- |
| Tier 1 | Their own work, how the department works, who to ask |
| Tier 2, Tier 3, members | Their own work and hand-offs |
| Managers, acting managers, IO, Campaigns Leadership | What waits on them and where the work stands |
| Directors | The same, plus whether results are improving (from monthly reports) |
| Division Directors | Their departments side by side |
| Department HR, HR Lead | The people: joining, reports, reminders. Never the work itself |
| Executive Council, Managing Trustees | Votes, sign-offs, issues at the board, the whole organisation |

| Department | Its own block |
| --- | --- |
| Content Writing | Who is writing what; for members, their pieces |
| Graphic Design, and any department whose own tool has nothing to show yet | Every piece by stage |
| Social Media Marketing | The next two weeks of posts |
| Curriculum Development | The module shelf by age |
| Volunteer Management | The next drive, step by step |
| PR and Outreach | Partners by stage |
| Campaigns (leadership) | Each team against the date |
| Mumbai, Bangalore | The city's gate checks |
| Human Resources | How each department is doing |
| Integrated Operations | Where each issue stands |
| Executive Council | Decisions on the table |

A person with several roles gets the page of the most senior one (`web/src/today/who.ts`).

## Access

Nobody sees anything new. Each block reads through the same rules as its page, and shows only when that page is in the person's menu. The one new thing stored is `department_folders` (migration 20270204000100): read by the department, its heads, organisation leads and the Managing Trustee; changed only through `api.save_department_folders` by the department's heads, or by the people who lead HR, Integrated Operations, Campaigns and the Council for those teams. They are links only: Google Drive still decides who can open a folder.

## Adding a department tool

Write one entry in `web/src/today/tools.tsx` and add it to `TOOLS`: who it is for, the page it belongs to, what it reads, and any numbers, alerts, shortcut, big day and block. Today lays itself out again. Mark it `own` to make it that department's main block. A tool that fails to load or draw leaves only itself out. Add a case to `todayScenarios` in `web/scripts/ui-check.mjs`.

## Left out, because the portal holds no such data

Mentors and the people a Tier 3 member helps, how fast a department replies, rounds of changes on a design, and ratings of modules.
