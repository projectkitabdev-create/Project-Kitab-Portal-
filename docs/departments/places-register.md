# Feature G: Places register

Status: **signed off by the owner on 8 Dec 2026** (every proposal under Decisions accepted). Built from `expansions.md` (the map, the city
playbook and its gates), `volunteer-management.md` (location POCs, site coordinators, drive days) and
`integrated-operations.md` (sectors, Sector Leads, one volunteer group per sector). The old Apps Script
build had no places register; this is new.

## What it replaces
Today a drive's place is a line of free text, and who coordinates each site, which POC owns it and which
days it runs live in chats. New cities are tracked in conversations, so a Council "go" decision rests on
memory. Feature G keeps one map of where Project Kitab works, and one board for the cities it is opening.

## The map: state → city → sector → site
- **State:** just a name.
- **City:** a name, its state, a **City Lead** (a member) once past the pilot, and its **expansion stage**
  (below). Cities where we already work start at **Sustain**, with no gates to pass.
- **Sector:** an area inside a city with its own **Sector Lead** (a member) and a link to its volunteer
  group. A city may have no sectors; its sites then sit directly under the city.
- **Site:** one place where drives happen. It has:
  - a name and an area or landmark (no exact address of a child's home, ever);
  - its **partner** from the partner register (feature D) and the **site coordinator**, picked from that
    partner's contacts;
  - one **Project Kitab POC**, an active member of Volunteer Management;
  - **drive days**: weekdays and a usual time window, for example Saturday 10:00 to 12:00;
  - travel and safety notes, and the language of instruction;
  - a status: active, paused (with a reason) or closed.

## The expansion board (from `expansions.md`)
Each city not yet at Sustain is a card on the board, at one of these stages:
**0 Signal → 1 Scout → Gate A → 2 Set up → 3 Pilot → Gate B → 4 Sustain → 5 Grow**, or **Paused** (with a
written reason; the card stays for later and can restart at Signal or Scout).

Each stage shows its checklist. The portal fills in what it can from records, and the City Lead ticks the
rest with a link or note:

| Stage | Checklist (thresholds from `expansions.md`, proposed) | Filled in from |
|---|---|---|
| 1 Scout (≤30 days) | A City Lead candidate; **≥2 possible sites**, each with a coordinator; **≥1 anchor partner**; a volunteer interest list of **≥1.5× one drive's need**; language; travel and safety notes; any costs | Sites and partners in that city; the rest ticked |
| Gate A | A Council decision, go or no-go, with reasons. No-go returns the city to Signal with the notes | Council decision |
| 2 Set up (≤30 days) | City Lead appointed; a POC on every site; the anchor partner's agreement recorded (partner at stage 7 or later); briefing pack and Volunteer Guidelines in the local language; Curriculum confirms modules; Social Media announcement ready or "not announcing" | Sites, partners; the rest ticked |
| 3 Pilot | **4 drives held** at the city's sites, each with attendance logged | Drives (feature C) |
| Gate B | A Council decision, sustain or pause, shown against: all 4 pilot drives held; turnout **≥60% of confirmed RSVPs**; **≥40% of first-time volunteers came back**; coordinator happy (ticked); no open safety issue | Drives, RSVPs, attendance, issues |
| 4 Sustain | Check-ins at **3, 6 and 12 months**, shown as "check-in due" on the board | Page flag |

## Rules the portal enforces
1. **Gates go to the Council.** Sending a city to Gate A or Gate B creates a Council decision (category
   *strategic*) through the existing Council tools, with the checklist attached. The city moves on only
   when that decision is approved; a rejected Gate A returns it to Signal, a rejected Gate B pauses it.
2. **At most two cities in Set up or Pilot at once** (proposed): a third can't move into Set up until one
   moves on or pauses.
3. **A site can't host a drive without a POC.** A site coordinator is no longer needed to host (owner,
   23 Dec 2026), but the Scout checklist and the weekly standup still ask for one. Every new drive names
   its site (see "Drives at locations" below). An event may still type its place.
4. **Moving back** one stage is always allowed with a note. Every change is in the audit log.

## Who sees what
- **Every signed-in member** sees the map of **active sites**: city, sector, site name, area, drive days
  and the POC. It helps volunteers find a drive near them.
- **Members of Expansions, PR and Outreach, Volunteer Management and Integrated Operations, the board and
  HR** also see the expansion board, paused and closed places, and the checklists.
- **The coordinator's phone and email** follow the partner register's contact rules (feature D).
- **Who changes what:**
  - **Adding a state, city, sector or site** (owner, 23 Dec 2026): heads in Programs and Education
    (Volunteer Management included), Campaigns leadership, Integrated Operations and the Executive
    Council. They also edit sites: POC, drive days, notes and status.
  - **Expansions members** move cities through the board; the City Lead (or an Expansions head) ticks the
    checklist. They no longer add places.
  - **PR and Outreach** links a site's partner and coordinator (the partner's owner, or a PR head).
  - **Integrated Operations heads and the board** can do all of it, and set City Leads and Sector Leads.

## Links to the rest of the portal
- **Partners (D):** a partner's free-text city links to a city on the map; its page lists its sites.
- **Drives (C):** a drive names its site, and its address and map pin come from it. A site's page lists
  its drives and turnout.
- **Issues (E):** an issue can name a site; an open safety issue blocks Gate B's checklist line.
- **KPIs (F):** new counted numbers for Expansions: *cities in Scout that reached Gate A within 30 days*
  and the headline *launched cities still running at 3 months*; tracked: *days per stage* and
  *volunteers per city*.

## Drives at locations (owner, 23 Dec 2026, migration 20270105000400)
- A new drive is planned at an active site; nothing is typed. Its address and pin come from the site, and
  coming drives follow when the site's name, area or pin changes. An event may still type its place.
- The site's POC can plan drives at that site, from the Drives page. They own the drive, and it belongs to
  Volunteer Management. They can't plan elsewhere, plan an event or name someone else as POC.
- A new drive shows on the volunteer portal at once, with the sector and city only. The site's name and
  address come with a place. The drive lead can close it to volunteers until someone has joined.
- A drive planned before this keeps its typed address. It needs its site before it can open to volunteers.
- The Managing Trustee can add places too, through the board group.

## Build plan (after sign-off)
1. One migration: states, cities, sectors, sites, the expansion stage history and checklist ticks; the
   site link on drives, partners and issues; role groups for who changes what.
2. `api.*` functions to add and edit each kind of place, set leads, move a city's stage, send a gate to
   the Council, tick a checklist line, pause and restart. Tests for each, allowed and blocked.
3. A **Places** page in the Geometry Box style: the map as a list (state → city → sector → site), the
   expansion board with each city's checklist, and each site's record with its drives.
4. The site picker on Plan a drive, the city picker on partners, the KPI numbers, and a PARITY row.

Not in the first version: a drawn map, the weekly standup view, and the monthly city pipeline summary in
reports. All three were built on 14 Dec 2026 (next section).

## The map, the standup and the monthly summary (14 Dec 2026, migration 8800)
Google's interactive map needs a billing card, so the owner chose **OpenStreetMap, with links to Google
Maps**. MapLibre draws it from OpenFreeMap's vector tiles (OpenStreetMap data): no key, no card, no
cookies, and the credit stays on the map.

- **Pins:** a site can have an exact latitude and longitude, inside India. It is set by tapping the map,
  typing or pasting the numbers, or **Use my location** on a phone. Whoever keeps the site's details can
  set it, and so can the site's own POC. A pin is seen by exactly those who see the site.
- **Map view (owner chose design B, 14 Dec 2026):** the whole page is a **globe** in the portal's colours,
  India in front, with the title, views and button floating on it. Drag spins it, a pinch or the wheel
  zooms it (the same on phone and laptop; north stays up); close up it is a flat street map.
  - Far out, each city is one coin with its number of sites; cities close together share a coin. Close up,
    each site is a pin.
  - A strip along the bottom lists states and cities. Choosing one flies there and opens its card (stage,
    sites, active partners for the expansion board, City Lead, next drive, check-in due), with a button for
    each site. A card is a panel on a laptop and a bottom sheet on a phone.
  - Everything on the globe is also reachable from the strip and the cards, so a device that cannot draw
    the map still works.
  - The board's four counts now show on the other views, not over the globe.
- **Each pinned site** has **Open in Google Maps** and **Directions** links.
- **Weekly standup** (expansion board only): each city that is not paused, with its stage, what is still
  needed and its next date (Council vote, else the earliest of next drive, check-in or 30-day target).
- **Monthly city pipeline summary** (expansion board only): in Reports, for this month and last: each
  city's stage at the start and end of the month, moves, new sites, drives held and volunteers. It is
  worked out from the dated history, so a past month reads the same whenever it is opened.

Limits:
- OpenFreeMap is free with no request limit, but gives no guarantee of service. Its server sees the
  member's IP address and the area viewed, as any map provider does.
- The map library is large (about 450 KB compressed). Only people who open a map download it.

**India's border** (owner: add the official outline, 14 Dec 2026) is drawn from
`web/src/assets/india-outline.json`, never from the map tiles. It is DataMeet's
[`india-composite.geojson`](https://github.com/datameet/maps/blob/master/Country/india-composite.geojson)
(CC0, community-built to match the Survey of India's official boundary), simplified to about 1 km, so it
fades out before street level. It is **not a Survey of India publication**: look at it before release.
To keep it the only Indian border shown (`lib/mapStyle.ts`), the tiles' lines that touch India, lines
marked disputed, province lines and names of the territory Pakistan holds are left out, and no other
borders are drawn when zoomed out past zoom 5.

## Decisions (owner, 8 Dec 2026: every proposal accepted)
1. **Who runs the expansion board:** Expansions members, with IO heads and the board (proposed), or the
   Expansions Director only?
2. **The map of active sites:** visible to every member (proposed), or only to the departments above?
3. **The two-city limit:** block a third city (proposed), or only warn?
4. **Gate decisions:** a Council vote through the existing decision tools (proposed), or recorded by the
   Expansions Director with the Council told?
5. **Gate B thresholds** (60% turnout, 40% return, 4 drives): shown to the Council as evidence, not
   blocking the vote (proposed), or required before the vote can open?
6. **Sites on drives:** required only in cities at Set up or Pilot (proposed), or required on every new
   drive once current sites are entered?
7. **Existing places:** the owner or a VM head enters current cities and sites by hand once G is live,
   starting at Sustain (proposed), or a one-off import?
