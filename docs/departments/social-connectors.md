# Social media connectors: Campaigns and Multimedia

**Status: steps 1 and 2 built 29 Dec 2026** (migration `20270130000100_social_connectors.sql`, Edge Function
`social-post`). The owner made the Buffer account and connected Instagram; LinkedIn follows. Not yet tried against
the real Buffer: that needs the key. Stats are built too (migration `20270130000200_social_stats.sql`), and videos (`20270130000400_social_videos.sql`).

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
- Ten posts can wait per channel in Buffer. That never matters here: the portal keeps every post and hands it over only
  when it is due, to go out at once.
- Buffer calls its results (reach, reactions) experimental, so they feed nobody's KPIs and members can correct a post's
  results.
- Buffer's pages do not say whether a card is needed for the Free plan. If it asks for one, stop: use
  Instagram's own API instead.

## Who can do what
| Who | Can |
|---|---|
| Every member of both divisions | See the calendar, connected accounts and results |
| Social Media Marketing members | Plan and prepare any post |
| Campaigns members | Plan and prepare **campaign** posts, linked to a campaign (new) |
| Social Media Marketing heads, the board | Approve any post, which lets it go out |
| Campaigns leadership | Approve campaign posts (new) |
| The board (Executive Council, Managing Trustees) | Switch connected accounts on and off |

The consent rules stay as they are: a post that shows people cannot be sent until consent is confirmed,
and posts that show children need the Social Media lead or the board.

## What a member sees
1. On a post: the caption, the picture or video, the accounts to send it to, and the time.
2. After approval the portal sends it at that time. No copying into another app.
3. The post marks itself Published, with its link, and results appear over the next days.
4. If sending fails, the post says why, its owner gets an Inbox alert, and it can be tried again.
5. If the portal cannot tell whether it went out, it says so and never tries again by itself. The member looks at the
   account first: Buffer cannot recognise a repeat, so a blind retry could post twice.

Pictures: up to 10 per post, each with a description. A new picture clears the consent check. An approved post cannot be
changed; it is sent back first, and that is possible only until sending starts.

## How it is built
- `social_accounts` (name, platform, on or off) and send details on `content_posts`. Reads through RLS;
  every write is an `api.*` function with an audit entry.
- One Edge Function talks to Buffer. The key lives only in the function's secrets, never in the database,
  the website or chat.
- A job every minute (`app.social_tick`) wakes the function when a post is due or a link is awaited. It shares the push
  function's address and secret, so only the Buffer key is new.
- A post is sent once: each hand-over is recorded before the call, so a retry cannot post twice.
- Pictures wait in the private bucket `post-media`, go to Buffer only when the post is due, and are deleted from the
  portal after it is out.
- A post more than six hours late is held back for a person to decide.
- Tests: `tests/99_social_connectors.sql`, and `npm run check:social` in `web/` runs the sender against a pretend Buffer.

## Videos and Reels
- A post carries either pictures or one video, uploaded in the portal. It goes out as a Reel on Instagram (shown on the
  page too) and as a video post on LinkedIn.
- MP4 or MOV, up to 50 MB: the most the free Supabase plan takes in one file. 3 seconds to 15 minutes. The form says when
  a video is not upright.
- The member can stop the video at a moment and use it as the Instagram cover.
- At most ten videos wait at once, because the free plan stores 1 GB in all. Each is deleted after its post is out.
- A new video clears the consent check, like a new picture.
- Buffer fetches the file itself from a private link that ends after 15 minutes. If Buffer is still fetching it after
  about a minute and a half, nothing has been posted and the portal tries again, three times at most.
- Not included: Instagram's own music, stickers and collaborators. Add music before uploading.

## Stats
- The numbers show on each published post, and all together on **Social insights** (below).
- Reach, reactions, comments, shares, saves, clicks and engagement, as each network reports them. Buffer reads the networks
  once a day; the portal reads Buffer once a day for each post, for 30 days, and keeps the last numbers for good.
- After 7 days the post's reach, saves and shares fill in by themselves unless a member already typed them. Profile visits
  and form clicks are still typed.
- Posts made outside the portal come from Meta, for Instagram only (below).
- Needs Buffer's insights permission on the key. Only a personal API key can have it. Without it, sending still works and
  the board is told on Connected accounts.

## Social insights
Asked for by the owner, 29 Dec 2026: one page to see and track all social numbers.

- **Who:** Social Media Marketing, Content Writing, Graphic Design (the whole Multimedia division), Campaigns, Integrated
  Operations, HR leads and the board. The same rule as the content calendar (`app.content_reader`), so nobody gained access;
  Integrated Operations now also finds it in the menu.
- **What:** posts sent, reach, interactions and followers against the period before; what each day (or week) added; average
  reach by theme, campaign or account; every post's numbers. For 30 days, 90 days or a year. It replaces the calendar's Stats tab.
- **Each day's numbers are kept** from 30 Dec 2026, when the first post is read. If a network lowers a number, the rise back is
  not counted twice.
- **Followers** are typed in by Social Media Marketing, Campaigns or the board, because Buffer does not give them. Once
  Instagram is connected to Meta, its count fills in by itself.
- Tests: `tests/99_social_insights.sql`, and `insights` in the screen check.

## Instagram from Meta
Asked for by the owner, 30 Dec 2026 ("maybe we could connect it to the meta business suite"). Business Suite has no way in for
other programs; Meta's Instagram API reads the same account. It is free, and needs no Facebook Page and no app review for an
account the organisation owns.

- **Once a day, about 3 pm:** the follower total, what the whole account reached each day (reach, views, profile visits, taps on
  the website link), and every post, those made outside the portal included. Stories count in the account's days but are not
  listed. The first run reads the past 30 days and up to 200 posts, 60 an hour.
- **It only reads.** The portal's code has nothing that can post, reply or change the account through Meta. Sending stays with Buffer.
- A post the portal sent is listed once, with Buffer's numbers. An outside post shows its caption and "Made outside the portal";
  it has no theme or campaign.
- Days are Instagram's own, which start at midnight in California.
- **The token.** The owner types the first one into the function's secrets as `INSTAGRAM_TOKEN`. Meta ends a token after 60 days,
  so the function renews it every week and keeps the renewed one encrypted in Supabase Vault, which only the service role can
  read. The website never sees it. A token typed anew always wins. If Meta refuses it, the page says so.
- **Two kinds of token work.** Meta gives new apps "Unified Login" (the owner's app, 31 Dec 2026); the code tells it from the older
  Instagram Login by its first letters. A Unified token is not renewed by the portal: its life is chosen in the Meta app, so choose
  "never" where offered. Meta makes the messages permission compulsory on it, so the token could read Instagram messages; the
  portal's code never asks for them. Treat it like a password.
- Who sees it: the readers of Social insights. Only the board can connect it or ask again.
- Tests: `tests/99_instagram_insights.sql`, `web/scripts/instagram-check.mjs` (a pretend Meta) and `insights-instagram` in the
  screen check.

**Going live:** merge, apply the migration, deploy the portal; the owner makes the Meta app and token, adds the secret, deploys
the function (`npx.cmd supabase functions deploy social-post --no-verify-jwt`); a board member opens Social insights and presses
**Connect Instagram insights**. **To stop it:** delete the secret, and remove the app under Instagram's Apps and websites.

## Order of work
1. Campaigns joins the calendar, with campaign posts and approvals. **Built.**
2. Connected accounts, and sending pictures and text to Instagram and LinkedIn. Links come back by themselves. **Built.**
3. Stats, and results that fill in by themselves. **Built.**
4. Videos and Reels. **Built.**
5. Social insights page. **Built.**
6. Instagram insights directly from Meta. **Built.** Not yet tried against the real Meta.

## Going live
1. Merge, apply the migration, deploy the portal.
2. The owner adds the key: Supabase dashboard, Edge Functions, Secrets, name `BUFFER_API_KEY`. It is made in Buffer under
   Settings, API, and must be allowed to read the account and channels, create and read posts, read and write assets
   (`assets:read`, `assets:write`), and read insights (stats). Never in chat.
3. The owner deploys the function: `npx.cmd supabase functions deploy social-post --no-verify-jwt`.
4. A board member opens Content calendar, Connected accounts, checks Buffer and switches the accounts on.
5. One real test post, looked at on Instagram and LinkedIn.

To stop all sending at once: switch the accounts off on that page, or delete the key.
