# Organisation calendar, Today and the backdrop

Asked for by the owner on 29 December 2026.

## Calendar (`/schedule`)
One month, with the chosen day beside it (below it on a phone). It gathers:

| Kind | Who sees it |
| --- | --- |
| Dates for everyone: holidays, campaigns, deadlines, milestones | Every active member |
| Reading days (World Book Day and similar) | Every active member; a fixed list in `web/src/lib/orgCalendar.ts` |
| Drives and events | Every active member, as on the Drives page |
| Meetings | Invited people and those who run them, as on the Meetings page |
| Events from chats | Members of that chat |
| Work due | The member's own work only |
| Planned posts | People who can open the content calendar, and the post's owner |
| Approved leave | The member's own; HR and others who can already see leave get a name and dates, never the reason |

Nobody sees anything here that they could not already open elsewhere.

**Who adds dates for everyone:** organisation leads (`app.is_org_lead`: Executive Council, Integrated
Operations, Campaigns leadership, HR). Adding, changing and removing are in the audit log. Removing
keeps the row.

The content calendar for posts stays at `/calendar`.

## Today
- The week card counts meetings, drives and dates as well as tasks, and lists the next three with a
  Join link from 15 minutes before a meeting that has one.
- Shortcuts to log hours and ask for leave (laptops and tablets).
- "Handed in" sits above Messages, so a coin lands in view.

## Backdrop
`web/src/styles/backdrop.css`: a pressed board of dimples, edge to edge and tone on tone, lit from above.
It is still, sits behind everything, and is off
for people who ask for more contrast.
