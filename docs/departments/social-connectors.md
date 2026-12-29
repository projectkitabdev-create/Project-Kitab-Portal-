# Social media connectors: Campaigns and Multimedia (proposal, 29 Dec 2026)

**Status: waiting for the owner's sign-off. Nothing is built.**

The owner asked for social media connections that serve two whole divisions: Campaigns, and
Multimedia and Visual Communications (Social Media Marketing, Graphic Design, Content Writing).

## The idea
The organisation's accounts are connected **once**. The content calendar (`/calendar`) becomes the one
place both divisions plan, approve and send posts from. Nobody shares an Instagram or LinkedIn password.

## How it connects
Checked on each provider's own pages on 29 Dec 2026.

| Route | Free? | Verdict |
|---|---|---|
| **Buffer, Free plan** | Yes: 3 channels, 10 waiting posts per channel, API included | **Use this.** Covers Instagram business accounts and LinkedIn pages with one key |
| Instagram's own API | No price stated. Our own account needs no app review | The fallback for Instagram. The access token must be renewed every 60 days |
| LinkedIn's own API | No price stated | Not now: it is for registered legal organisations, with a page and business email check |
| YouTube's own API | Within a daily quota | Not now: uploads stay private until Google audits the project |
| X's own API | No: charged per post | Ruled out |

Limits to know about:
- The Free plan has **one user**. An owner account in Buffer holds the connections; members use the portal.
- Ten posts can wait per channel. The portal keeps the rest and passes them on as places free up.
- Buffer calls its results (reach, reactions) experimental. The portal fills them in when they arrive and
  the member can correct them. They must not feed anyone's KPIs.
- Buffer's pages do not say whether a card is needed for the Free plan. If it asks for one, stop: use
  Instagram's own API instead.

## Who can do what
| Who | Can |
|---|---|
| Every member of both divisions | See the calendar, connected accounts and results |
| Social Media Marketing members | Plan and prepare any post |
| Campaigns members | Plan and prepare **campaign** posts, linked to a campaign (new) |
| Social Media Marketing heads, the board | Approve any post, which lets it go out |
| Campaigns leadership | Approve campaign posts (new; decision 1 below) |
| Organisation owner | Connect and disconnect accounts |

The consent rules stay as they are: a post that shows people cannot be sent until consent is confirmed,
and posts that show children need the Social Media lead or the board.

## What a member sees
1. On a post: the caption, the picture or video, the accounts to send it to, and the time.
2. After approval the portal sends it at that time. No copying into another app.
3. The post marks itself Published, with its link, and results appear over the next days.
4. If sending fails, the post says why, its owner gets an Inbox alert, and it can be tried again.

## How it is built
- `social_accounts` (name, platform, on or off) and send details on `content_posts`. Reads through RLS;
  every write is an `api.*` function with an audit entry.
- One Edge Function talks to Buffer. The key lives only in the function's secrets, never in the database,
  the website or chat.
- The existing every-minute job hands over approved posts that are due, and collects links and results.
- A post is sent once: each hand-over is recorded before the call, so a retry cannot post twice.
- Pictures go to Buffer only when a post is approved.

## Order of work
1. Campaigns joins the calendar, with campaign posts and approvals.
2. Connected accounts, and sending pictures and text to Instagram and LinkedIn.
3. Links and results return by themselves; then videos.

## Needed from the owner
- **Decision 1:** may Campaigns leadership approve campaign posts themselves, or does the Social Media lead
  approve everything?
- **Decision 2:** which three accounts to connect (Instagram, LinkedIn page and one more).
- A free Buffer account in the organisation's name with those accounts connected. Instagram must be a
  business account.
- The Buffer key, typed into Supabase by the owner. Never in chat.
