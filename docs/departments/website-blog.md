# Website blog: write and publish from the portal

Status: **signed off by the owner on 28 Dec 2026, with B1 to B4 as proposed.** The portal side is built
(migration 20270125000100, the Blog page). The website's list and blog pages come with the new website.
Builds on `content-writing.md` (the writing rules and targets) and the consent rule in
`social-media-marketing.md`.

**Decided (owner, 28 Dec 2026):** members of Content Writing draft; a Content Writing head publishes.

## What it replaces
Today an approved blog is handed "to whoever runs the website". With this, the department puts its own
blogs on projectkitab.org, and nobody edits the website's code.

It lives in the **management portal**, where Content Writing members already have accounts and a
department. Volunteer accounts have no departments, so they cannot write here.

## A blog
- **Title** (4 to 120 characters) and a **short summary** (up to 200), used in the blog list, on Google
  and in the WhatsApp preview.
- **Text:** headings, bold, italics, lists, quotes, links and photos. No pasted web code, so a blog cannot
  break the website or carry anything harmful. The page counts words, because hours go by word range.
- **Cover photo** and up to 6 photos in the text. The browser shrinks each to about 200 KB (decision D11).
  Every photo needs a description for people who cannot see it.
- **Who the photos show:** nobody, adults only, or children.
- **Sources:** at least one link, or "this is from my own experience". The writer chooses whether the
  sources appear on the website.
- **"I wrote this myself":** a required tick when sending for review. AI may help with an outline, never the writing.
- **Name on the website:** full name, first name only, or "Project Kitab". The writer chooses; the
  starting choice is "Project Kitab".
- **Web address:** made from the title, for example `/blog/why-play-is-not-a-waste-of-time`. It can be
  changed until the first publish and is then fixed, so shared links keep working.

## Stages
Draft → In review → Scheduled or Published. Also: Sent back, Taken down, Dropped.

1. **Draft.** Only the writer and the heads see it. It saves as they type.
2. **Send for review.** Needs the title, summary, text, cover photo, photo descriptions, sources and the
   tick. The heads are notified. The writer cannot edit while it is in review, but can take it back.
3. **Review.** A head sees it as it will look on the website, then either:
   - **sends it back** with a note that says what to change (required), or
   - **publishes** it now, or picks a date and time.
4. **Published.** The writer is notified and gets the link to share.
5. **Correct it.** The writer or a head edits a copy. The live blog stays as it is until a head publishes
   the new version. Earlier versions are kept in the portal.
6. **Take it down.** A head or the board, with a reason. The page stops showing within about 5 minutes;
   Google can take longer to forget it. It can be published again.

Nothing is deleted. Every step is recorded with who and when.

## Checks before publishing
- **Children in photos.** Only a head confirms that a parent or guardian gave permission, and notes where
  that is held. They also confirm that the blog gives no child's full name, school or exact location. The
  portal will not publish without this. Changing a photo clears the confirmation.
- **Adults in photos.** The writer or a head confirms they agreed.
- **A head's own blog** is published by another Content Writing head. If there is no other, a board member
  publishes it. The portal enforces this. The same holds for any blog while the department has no head.

## Who can do what
| Who | Can |
| --- | --- |
| Content Writing members | Write; send for review; correct their own; read the department's published blogs |
| Content Writing heads | All of that for any blog; send back, publish, schedule, take down |
| The board | Read everything; publish a head's own blog; take down |
| Social Media members | Read published and scheduled blogs, so each new one can be shared |
| Everyone else in the portal | Nothing extra; they read the website like anyone |
| The public | Published blogs only |

A "head" is whoever holds a department head role for Content Writing in the portal.

## On the website
- A **blog list** page, newest first, and **one page per blog**, both in the new website's design.
- Each blog is a real page with its own title, summary and cover, so Google can find it and WhatsApp
  shows a proper preview.
- The website asks the portal's database only for published blogs. A new blog appears within about 5
  minutes, with no website release. If the database is briefly down, recently opened blogs still show.
- The two existing stories move in as the first two blogs, with their current wording.
- No comments, likes or visitor tracking.

## How it is built
1. **Migration:** tables for blogs, versions and events; a private photo bucket whose files become public
   only while a published blog uses them; read rules; `api.*` functions for each step; and two public
   ones, `api.blog_list()` and `api.blog_page(address)`, that can return only published blogs.
2. **Tests:** allowed and blocked cases for every function. In particular: a draft, its photos and its
   writer's name are never public; a member cannot publish; a head cannot publish their own; a blog
   showing children cannot go out unconfirmed; a taken-down blog and its photos stop answering.
3. **Portal:** a **Blog** page with the writing screen, live preview, review list and published list.
4. **Website:** the list and blog pages, drawn on the server by a free Cloudflare function and kept for 5
   minutes. No secret keys are needed.
5. A row in `PARITY.md`; the old build had nothing like this.

Everything stays within free plans. Steps 1 to 3 can be built and used before the new website launches;
blogs then wait as published in the portal. Step 4 is part of building the new website.

## Not in the first version
Volunteers or partners sending in drafts, comments on single paragraphs, Hindi and other translations,
categories, email newsletters, posting to LinkedIn or Instagram, and automatic volunteering hours. Hours
are still claimed the usual way, with the blog's link as proof.

## As built
- The text is stored as plain blocks (headings, lists, quotes, links, photos), never as web code. The
  database checks it again, whatever the browser sends.
- Photos keep their shape; nothing is cropped. They are in the private bucket `blog-photos`. The public can
  open a photo only while a published version uses it.
- The writer can change how their name shows at any time, and it changes on the website at once.
- Permission for photos of children is asked for at every publish, because the words may have changed.
- The website's list and blog pages are built in `site/` (28 Dec 2026) and wait for the launch. The two older stories are built
  into the website with their own designs, so they don't need to be added in the portal.
- When the website's blog pages open, set `WEBSITE_HAS_BLOG` in `web/src/lib/blog.ts` to true.

## Settled by the owner (28 Dec 2026)
| # | Question | Decision |
| --- | --- | --- |
| B1 | Who publishes a head's own blog? | Another Content Writing head, or a board member if there is none |
| B2 | Whose name shows? | The writer chooses each time; it starts as "Project Kitab" |
| B3 | Which website? | The new one only, so nothing is built for the current site and then thrown away |
| B4 | Can the board take a blog down without the department? | Yes, with a reason; the writer and heads are told |
