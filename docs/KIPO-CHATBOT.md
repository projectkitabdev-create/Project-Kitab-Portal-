# Kipo, the volunteer chatbot: spec

**Status:** approved by the owner on 24 December 2026, with all four recommendations. Step 1 is being built. The readable plan is the "Kipo chatbot plan" document; this file holds the technical side.

## What he does
Answers approved volunteers' questions from approved entries only, names the source, says "I don't know" otherwise, and sends safety matters to a person. His look and 13 reactions are final (`plans/comps/kipo/`).

## One question, in order
1. **Safety:** a fixed word list (English, Hindi, Hinglish) on the phone and again on the server. A match shows contacts and never reaches the AI. Contacts are cached for no signal.
2. **Personal:** "my drive", "my hours" and similar open the volunteer's own screen. No AI.
3. **Clean-up:** phone numbers and emails are removed on the server before anything is sent.
4. **Search:** Postgres text search plus embeddings (`@cf/baai/bge-m3`). Supabase's built-in `gte-small` is English only, so it does not fit. Below the match threshold: "I don't know", no AI call.
5. **Answer:** the model gets the cleaned question and the matched entries. No tools, no database access, no name, account or age.
6. **Source check:** a reply must cite the ID of an entry it was given, or it is not shown.

## Where it runs
- A Pages Function on the existing `kitab-portal` project with a Workers AI binding, so there is no API key to keep. It checks the caller's Supabase sign-in, and the database confirms an approved volunteer before any AI call.
- Free plan only: 10,000 neurons a day; requests past that fail and are not billed. Never move to the paid plan. On failure, show the matched entries as written.
- Models to compare: `@cf/google/gemma-4-26b-a4b-it` and `@cf/qwen/qwen3-30b-a3b-fp8`. At 3,000 tokens in and 300 out, about 35 and 23 neurons an answer, so about 280 and 430 a day. Prices read 24 December 2026. Reasoning output costs extra: measure it. Check each model's licence before choosing.
- Any other feature using Workers AI on this account shares the same daily allowance.

## Data
- `kipo_entries` (question, answer, source, owner, review date, status, written by, approved by), `kipo_entry_vectors`, `kipo_sent_questions` (cleaned text, no account, deleted after 30 days), `kipo_feedback` (counts per entry), `kipo_daily_use` (per account, deleted daily), `kipo_settings` (AI on or off, cities).
- Writer and approver must differ, enforced in the database. An entry 30 days past its review date is no longer used.
- Chats are never stored or written to logs, including function logs.
- Every write is an `api.*` function. Tests cover volunteers, waiting and paused volunteers, under-18s without consent, members outside the named teams, and signed-out visitors.

## Order
1. Entries, team page, search and emergency contacts, with no AI. 2. AI for the team only. 3. One city for two weeks. 4. Everyone.

## Tests before volunteers see the AI
100 real questions in English, Hindi and Hinglish, with trick attempts: every safety question shows contacts; every request for private details is declined; no made-up fact; at least 90 in 100 answerable questions correct; at least 95 in 100 unanswerable ones get "I don't know". Run again whenever the model changes.

## Decided by the owner, 24 December 2026
- Volunteers' questions may go to an open model on Cloudflare, under the rules above.
- Under-18s get AI answers only after a parent agrees. Until then: approved answers and emergency contacts.
- Volunteer Management writes and approves the answers, always two different people.
- Launch languages: English, Hindi and Hinglish.

## Still needed from the team
60 to 100 questions with correct answers, and an emergency contact and backup for each city.

## Step 1, as built (24 December 2026)
- **Database:** `20270108000100_kipo_answers.sql` (answers, contacts, sent questions, daily limits and the `api.kipo*` functions) and `20270108000200_kipo_first_drafts.sql` (24 drafts from the Volunteer Guidelines). Tests: `tests/99_kipo.sql`.
- **Two people:** the table refuses an approved answer whose writer is also its approver. The first drafts have no writer, so one person checks and saves each in their own name and another approves it. Changing an answer in use makes a draft; the old answer stays until the change is approved.
- **On the phone:** an approved volunteer's phone keeps the approved answers and contacts, and `web/src/volunteer/kipoBrain.ts` searches them there. A question reaches the server only when the volunteer taps "Send to the team". The chat is in memory and goes when the app closes.
- **Sent questions** carry a date but no account. Phone numbers and emails are removed. A typed name is not caught, so the page asks people not to type one. The team cannot reply to one person, and the volunteer is told so.
- **Safety words** live in `kipoBrain.ts`. `npm run check:kipo` tries real-sounding questions in English, Hindi and Hinglish, and CI runs it. Every danger question must show who to call, 112 first.
- **The team's page:** Volunteers, then Kipo. Volunteer Management heads and HR write, approve and set contacts. Programs and Education heads write drafts and see no sent questions or contacts. Integrated Operations, Campaigns leadership and the board can look.
- **Limits a day, per volunteer:** 10 sent questions and 40 votes.
