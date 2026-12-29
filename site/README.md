# The public website

The new projectkitab.org: 11 built pages, plus blogs written on the portal's Blog page and the team from its Meet the team page.
**It is not launched.** A locked test copy is at `kitab-website-test` on Cloudflare Pages, and builds tell search engines to stay away until `--live` is used.

It is separate from `web/` (the portals and the donation page) and shares no code with it.

## This repository is public
Photographs of children and the names of summit guests are **not** in it. They live in `site/private/`, which git ignores:
- `private/photos/<name>.webp`, one for each line of `photos.txt`
- `private/people.json`, with `stage` (a list of two lines) and `guests` (one line)

Without them the build still works and shows plain placeholders. Keep a copy somewhere other than one laptop.

## Commands (in `site/`)
| Command | What it does |
| --- | --- |
| `npm ci` | Installs esbuild, three.js and sharp (which makes the smaller photographs), the only three packages |
| `npm run dev` | Builds, then serves on http://localhost:4180 as Cloudflare would |
| `npm test` | Builds against a made-up database and checks what every address answers |
| `npm run build:release` | The real build. Stops if a photograph, a name or the database address is missing |
| `node build.mjs --release --private` | A test copy for phones. Every page and photograph is locked; it opens only from an address ending in `?key=` and the text in `private/test-key.txt`. Delete that file and deploy again to make old links stop working |
| `node scripts/check.mjs …` | Uses the site in Chrome like a visitor (see the top of the file) |

The database address and public key come from `web/.env.production.local`, which only the main checkout has. The build stops
if the key is not the public one.

## How it fits together
| File | What it is |
| --- | --- |
| `src/pages.js` | Every page's words and pictures, as plain functions that return HTML |
| `src/blog.js` | The blog list, the design for a portal blog, and the two older stories |
| `src/team.js` | Meet the team, from the member portal |
| `src/shell.js` | Head, header and footer around every page |
| `src/worker.js` | The only server part: `/blog`, portal blogs, `/team`, their photos and the sitemap |
| `src/client.js` | Moving between pages, sound, forms and the 3D |
| `src/scene.js` | The 15,000 books: how they look, move and are lit |
| `src/forms.js`, `src/shapes.js`, `src/shaper.js` | The shapes they build, worked out on a thread of their own |
| `build.mjs` | Puts it all in `dist/` |

**Blogs.** The server part calls `api.blog_list()` and `api.blog_page(address)` with the public key, which can see published
blogs only. Answers are kept for five minutes, so a new, corrected or taken-down blog changes within about six. If the database
can't be reached, answers up to a day old are used. Photos are passed through from the private bucket, which stops answering when
a blog is taken down; browsers may keep one for five minutes. Text is escaped: nothing a writer types can run as code.

**Team.** `/team` calls `api.team_for_website()`: people in a seat who have a team photo, by full name and role (owner, 29 Dec 2026).
The volunteer portal's public page shows the same people by first name. It is managed only in the member portal. A change shows within about six minutes; browsers may
keep a photo for five. Photos are asked for by seat, because the stored file's name contains a member ID.
People stand by department, read from their role: "Director of Content Writing" goes under Content Writing. A role that names no
department goes under Executive Council, Campaigns or "More of the team" (`belongs` in `team.js`). The last shelf always has a blank
book for a volunteer.

## Keeping it light
It has to run on old phones, so:
- **3D only where it is seen.** Pages without a scene never fetch it. Frames are drawn only while something moves, at half rate while
  idle, and not at all after 11 seconds alone (5 on phones). On phones the shadows are redrawn every second frame. A few seconds out of sight, the scene gives its memory back.
- **Sharpness is a budget** (`BUDGET` in `scene.js`), not a multiple of the screen, and it drops by itself if frames come late. How
  often the screen can draw is measured first, so a phone saving its battery is not mistaken for a weak one.
- **Still pages instead of 3D** when the visitor is saving data, on 2G, has 1 GB of memory or no graphics card, or when even the smallest
  3D stuttered on that device in the last week (`BOOT` in `build.mjs`, `giveUp` in `client.js`).
- **Photographs come in widths** of 400, 800 and 1200 beside the original. Give `img()` the right `FIT` for where it sits.
- **Fonts are cut down** to the characters and weights used. `deva.woff2` holds only the Hindi words on these pages: new Hindi or Marathi
  words need it made again, or they fall back to the device's own font.
- **Sound** is built on the first tap, with a shorter echo on phones.
- **No blend modes** in `site.css`: Safari may paint them slowly over large areas. The cloth is a see-through picture of its shadows instead (`build.mjs`).
- **Phone browser bars.** Pinned scenes are `--lv` tall (bars away) and `--bar` is how much the bars cover now. Never measure a scene by
  `innerHeight`: it jumps when the bars slide.
- **Slow on some device?** On a test copy, add `#meter` to the address there. It shows frames a second and the longest wait. It is not in
  the real build.

**Old addresses.** Pages keep the first site's addresses where they had one; the rest are in `_redirects` (see `build.mjs`).

## Before launch
1. The owner confirms parents' or guardians' permission for the children's photographs.
2. Decide where Donate leads (it opens an email) and when volunteer sign-up opens.
3. Try the test copy on real phones, then create the Cloudflare Pages project for the real address.
4. Build with `node build.mjs --release --live`, deploy, and move the domain from GitHub Pages. Moving back is the way to undo it.
5. Set `WEBSITE_HAS_BLOG` to true in `web/src/lib/blog.ts` and deploy the portal, so writers get the public link.
