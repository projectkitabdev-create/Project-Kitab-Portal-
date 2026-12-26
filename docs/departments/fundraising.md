# Fundraising: donor CRM and donation page

Status: **signed off** (owner, 23 December 2026): F1 to F9 as written in section 2. **Releases 1 and 2 are built**
(migration `20261231000100`), in practice mode: only made-up donors are accepted until gate A (section 3). Release
3 (money, in rehearsal) is built too. Releases 4 to 7 are not.

## 1. The plan in short

There are two parts, kept apart on purpose:

- **The donation page**, public, opened from a QR code. A donor sees who Project Kitab is, gives any amount, or
  asks a question. No account is needed.
- **The fundraising desk**, inside the member portal. The team sees donors, gifts, follow-ups, enquiries,
  receipts and reports. Volunteers never see it.

Three rules shape everything else:

1. **A gift counts only when the money is seen in the organisation's bank account.** A donor pressing "I have
   paid" is a claim, not a gift.
2. **No one person can record money and approve it.** The same goes for changing where donations are sent.
3. **We don't hold what we don't need.** The portal never stores card numbers, UPI PINs, donors' bank account
   numbers or Aadhaar numbers.

The desk works now, for practice. The donation page cannot take money until the organisation is registered and has a
bank account in its own name (section 3).

## 2. Decisions for the owner

| # | Decision | Recommendation, or what was decided |
|---|---|---|
| **F1** | **Who inside each area gets in?** You named the Executive Council, Integrated Operations, HR, PR and Outreach, and Fundraising. PR and HR also contain ordinary department members, many of them labelled volunteers. | **Decided 23 December: leaders and named people.** The Council, the Managing Trustee, Integrated Operations, Campaigns leadership (F2) and HR leads, the heads of PR and Fundraising, plus people those heads add by name. Membership of a department alone doesn't open it. |
| **F2** | **Campaigns leadership.** Since 23 December they hold the same powers as Integrated Operations everywhere. They weren't on the first fundraising list. | **Decided 23 December: let them in**, with the same access as Integrated Operations. |
| **F3** | **How do donors pay?** Compared in section 5. | **Decided 23 December: UPI and bank transfer**, straight to the organisation's account, with no portal or gateway fee. Add a payment gateway later if volume justifies its fee. |
| **F4** | **Who handles money until Fundraising has people?** | The Council names at least two **finance officers**. One records, a different one confirms. |
| **F5** | **An extra sign-in check for money.** Members now stay signed in, so an unlocked phone would open donor records. | Finance officers enter an authenticator-app code to confirm money, see a PAN, export, or change payment details. Nobody else is asked for it. |
| **F6** | **Who may give, and what do we ask for?** | At first, Indian citizens aged 18 or over. Name plus an email or phone number are required, with a "keep my name private" choice. Foreign donors can send an enquiry but cannot pay (section 3). |
| **F7** | **Address of the donation page.** | `give.projectkitab.org`, separate from the member portal. |
| **F8** | **Move the nightly backup to a private repository.** Today the encrypted backup sits in our public GitHub repository, where outsiders can download the locked file. | Yes, before the first real donor is entered. It stays free. |
| **F9** | **How long to keep donor data.** | Gifts and receipts: as long as the accountant says the law requires. People who asked a question but never gave: delete after 24 months. |

### Facts only you can supply

- **Registration (answered 23 December):** Project Kitab is registering as a **trust**. Registration and the PAN are in
  their final stages. The owner expects the registered status and a bank account by the start of 2027.
- **How money comes in today (answered 23 December):** almost none does. Lack of trust in how to pay is one reason, so
  the trust's own name at the payment step matters more than any other part of the page.
- **An accountant** who will check the receipt wording, the record-keeping and section 3.

## 3. What must be true before real money

This section is a planning summary from public sources, not legal advice. The accountant confirms it.

| Gate | Needed | Unlocks |
|---|---|---|
| **A. Real donor data** | Backup moved (F8); privacy notice approved; access tests passing | Entering real donors in the desk |
| **B. Public contact page** | Gate A; approved legal name, address and contact person; someone assigned to answer | The donation page with enquiries only |
| **C. Taking money** | Trust registration; PAN; **a bank account in the trust's name** (expected by the start of 2027); two finance officers; accountant's approval of the receipt; a small real payment tested from each main UPI app | Donations by QR, UPI and bank transfer |
| **D. Tax-deduction receipts** | The tax approval for donations (formerly 80G) | Asking for a PAN; tax wording on the page |

### Opening the desk to real donors (gate A)

Until this is done the desk refuses any email that isn't `@example.org`, `.com` or `.net` and any phone number that doesn't
start with 00000. When the backup has moved, the privacy notice is approved and the tests pass, the owner runs this once
in the Supabase SQL editor. **It deletes every practice donor and enquiry, and that can't be undone.**

```sql
select app.fundraising_go_live();
```

**Never use a personal UPI ID or bank account, even temporarily.** It mixes the organisation's money with a
person's, puts that person at tax and legal risk, and shows donors a private name when they pay.

**Gifts from before the trust's account opens.** Keep a private list outside the portal: date, amount, donor, bank
reference and what it was spent on. The accountant decides how any balance moves to the trust and how it is recorded.
Until then these gifts are not entered as the trust's gifts and get no trust receipt.

**Tax receipts.** Since 1 April 2026 the donation deduction sits in section 133 of the Income-tax Act, 2025. An
approved organisation files Form 113 each year by 31 May, and the tax portal then produces each donor's Form 114
certificate. Our own receipt does not replace Form 114. Form 113 asks for each donor's name, ID type and number,
donation type, payment mode and amount. Accepted IDs include PAN, passport and voter ID. Until approval, our
receipt says plainly that it does not give a tax deduction. Secondary sources say cash gifts above ₹2,000 and gifts
in kind don't qualify.

**Foreign donors.** Money from foreign citizens, including OCI cardholders and people paying in rupees, is
treated as a foreign contribution. It needs separate government registration (FCRA). Government guidance says
gifts from non-resident Indians who still hold an Indian passport are not foreign contributions, but asks for proof
of citizenship. The rules were tightened in 2026, so the accountant confirms the current position. The page asks
donors to confirm citizenship before it shows any payment details. A bank transfer can still arrive without the
form, so finance officers can mark a gift "held for review", and it is not counted or spent.

**Gifts with no name.** These can carry tax consequences for the organisation. "Keep my name private" hides the
name from publicity and from most of the team, but the finance record still has it.

**Privacy law.** Most duties under India's data protection rules start in May 2027. We build to them now: a clear
notice, consent for updates kept separate from the gift, a way to correct or remove details, and a breach plan.

## 4. The donor's side

### The QR code

- It holds a **web address on our own domain**, for example `give.projectkitab.org/q/K7M2`. It does not hold the
  UPI ID. If the bank account changes, printed codes keep working.
- Each poster, event or person can have its own code, so we learn which one brought gifts. A code can be
  switched off if a poster is lost or tampered with. It then opens a plain page, never an error.
- The desk makes print-ready codes. Each one carries the web address in words, so people can check for a fake
  sticker placed over the real code.
- The payment step shows a second, UPI code or an "Open UPI app" button. It is made fresh for that gift.

### Giving, step by step

1. **Who we are.** Registered name, what the money does, and one clear button. Real photographs only with
   consent. No invented numbers or testimonials.
2. **Amount.** Any amount from ₹1. Nothing is pre-selected and small gifts are never discouraged.
3. **Details.** Name, email or phone, citizenship and age confirmation, and "keep my name private". Updates are
   a separate, unticked box.
4. **Pay.** On a phone, a button opens the donor's UPI app. On a computer, a QR code appears. Bank transfer
   details sit below. The page says: "Your app should show **[registered name]**. If it shows anything else, stop
   and contact us."
5. **Thank you.** The page shows a reference such as `GFT-0142` and says: "We'll confirm once the money reaches our
   account." It never claims a payment has succeeded when we cannot know that.
6. **Receipt.** Sent after a finance officer confirms the money, usually by email, with a private link.

### Contacting us

A short form covers a question, a company gift, donating books, a missing receipt, or changing personal details. The
sender gets a reference. The desk assigns an owner, with a reply target of two working days.

### What makes it trustworthy

Registered name, registration number, address and named office bearers. A refund and mistakes policy. A plain
privacy notice. How the money was used, once there is something true to say. No countdowns, guilt wording or
pre-ticked monthly gifts. It must work on a slow phone, by keyboard and with a screen reader.

### Spec: the public page (release 4)

**Status: signed off by the owner, 26 December 2026, with G1 to G3 as recommended. Part 4a is built.** Where it differs from the text
above, this spec wins. The approved look is the clickable prototype (bookplate and Kipo, for iPhone, Android and desktop),
kept in `plans/comps/give/` on the owner's computer.

#### What it is

- `give.projectkitab.org`, the same site and database, opened by address as the volunteer app is. No sign-in, no account.
  The public sees no list, no total and no other person's details.
- **Screens:** choose an amount → your details → pay → your bookplate. Also "Who we are", "Contact us" and the refusal for
  foreign citizens.
- **Look:** a cloth-bound book with a pasted bookplate that carries the amount and name. The sunburst logo in navy, with no
  box. Kipo reacts at each step, the same way for every amount. Reduced motion holds him still.
- **Words:** "contribution" and "Contribute", never "gift". The portal's fundraising screens change to match.
- **Phones and computers:** iPhone and Android follow their own habits. A computer shows the bookplate beside the steps and a
  QR code to scan.

#### Three states, switched in the database

| State | What the public sees | Opens when |
|---|---|---|
| **Closed** | "Not open yet" and nothing to fill in | From the first release |
| **Contact only** | Who we are and Contact us | Gate B |
| **Open** | Everything | Gate C |

Only a Council member or Managing Trustee changes the state. The database refuses **Contact only** before the desk is open
to real donors (gate A), and **Open** unless payment details are approved and two finance officers exist. The other parts of
gates B and C (trust facts, registration, accountant's approval, test payments) are yours to check before you switch.
Signed-in Fundraising people can preview every screen with made-up data while it is closed. A preview saves nothing.

#### What is collected

| Field | Why | Rule |
|---|---|---|
| Name | Bookplate and receipt | Required. "Keep my name private" hides it from most of the team |
| Email or phone | Receipt and reply | Required |
| Indian citizen, 18 or older | F6 | Both required, saved with the date and the privacy notice version |
| News | Updates | Separate box, unticked |
| Amount | The contribution | ₹1 to ₹1,00,00,000 |

No PAN, date of birth, address, card or bank details.

#### How a submission is handled

- The page never writes to the database itself. It calls one small server function (a Supabase Edge Function, free), which
  checks the bot test and then calls a database function that only the server can call. No new table access for visitors.
- Limits: a few submissions per device and contact each hour, and a daily ceiling. Over the ceiling, the page says so and
  shows how to contact us.
- What a visitor types is kept as a **new request**. It never edits or merges into an existing donor, and the page never says
  whether someone has contributed before. A finance officer links it to a donor when the money is matched.
- A contribution gets a reference (`PLG-…`), a question gets `ENQ-…`. The desk and finance officers are notified, without
  names or amounts in the notification.

#### Paying

- Payment details appear only after the confirmations, and only the ones the Council approved. They are never written into
  the page's code.
- Android offers the phone's UPI apps. A computer shows a QR code made in the browser with the amount and reference.
  iPhone gets an open button, "Copy UPI ID" and "Save QR code". **Which iPhone apps open from the button is unverified** and is
  tested with small real payments before opening.
- The page never says a payment succeeded. A contribution counts only after two officers confirm it against the bank.
- **Receipts:** until sending is built (release 5), a finance officer emails the receipt by hand.

#### QR codes for posters

The desk makes codes such as `give.projectkitab.org/q/K7M2`, one per poster or event, as print-ready pictures with the
address written underneath. A code can be switched off; it then opens a plain page.

#### Deleting

Unpaid contribution requests expire after 14 days, without chasing anyone. Their name and contact are deleted after 90 days.
Questions from people who never contributed are deleted after 24 months (F9).

#### Build order

1. **4a:** the page, its three states, Contact us, and the preview.
2. **4b:** contributions, payment details and linking to the desk. Stays closed until gate C.
3. **4c:** poster QR codes.

Each part has allowed and blocked tests, including that a visitor cannot read anything, call the database directly, or
learn whether a person has contributed before.

#### To sign off

| | Question | Recommendation |
|---|---|---|
| G1 | Add Cloudflare Turnstile, a free bot check? You create it and paste its secret into Supabase. It loads a script from Cloudflare on this page only. | Yes |
| G2 | Delete unpaid requesters' name and contact after 90 days? | Yes |
| G3 | May the public page be found by search engines? | No, for now |

**Needed from you before it opens:** the backup moved to a private repository, an approved privacy notice and refunds
wording, the trust's registered name, address, contact person and office bearers, and for payments the items in gate C.

#### How 4a works

- **Where:** `web/src/give/` (its own small page; the portal's code and styles are not loaded). It opens on any
  `give.` address, and as a preview at `/give-preview` on the portal for signed-in Fundraising people.
- **States:** closed or contact only, set on Fundraising, **Public page**, by a Council member or Managing Trustee.
  Contact only needs the desk open to real donors, the trust's name, address, contact email and a Turnstile site key.
- **A question:** page, then the `give` Edge Function (Turnstile check), then `api.give_enquiry`, which only the
  server role may call. It lands on **Enquiries**, unassigned, and leads are notified without the name.
- **Limits:** 5 an hour from one address, 3 an hour from one email or phone, 200 a day. The address is kept only
  as a scrambled value that changes daily, and for one day. Finished questions from non-donors older than 24
  months are deleted when a new question arrives.
- **Preview:** shows every screen, including contributing, and sends and saves nothing.

**To open it** (owner): create a free Turnstile widget in Cloudflare for `give.projectkitab.org`; put its secret in
Supabase, Edge Functions, Secrets, as `TURNSTILE_SECRET`; add `give.projectkitab.org` as a custom domain of the
`kitab-portal` Pages project; then fill in the Public page tab, with the site key, and press **Open for contact**.
The closed page needs only the domain.

## 5. How donors pay (F3)

| | **UPI and bank transfer (chosen)** | **Payment gateway, such as Razorpay (later)** |
|---|---|---|
| Fee | No gateway fee. Any charge from our own bank is to be confirmed. | Listed at 2% plus 18% GST on the fee, with no set-up or yearly fee. From ₹1,000 about **₹23.60** goes and **₹976.40** arrives. |
| Knowing who paid | A finance officer matches bank entries to gifts | Automatic within moments |
| Cards and net banking | Bank transfer only | Yes |
| Monthly gifts | No | Possible |
| Needs | Bank account and a UPI merchant code from the bank | The same, plus the gateway's identity checks |
| Fits "all tools must be free" | Yes | No, because every gift is charged. Needs your exception. |

Gifts are stored the same way for both, so adding a gateway later does not change donor records.

### Matching money to donors

1. The page creates a **pledge** with a reference. The reference travels in the UPI payment note.
2. A finance officer loads the bank statement file. The portal reads it on their computer and keeps only the
   date, amount, bank reference (UTR) and payment note. The file itself is not stored.
3. The portal suggests matches by reference first, then by amount and date. It never confirms by itself.
4. A second finance officer confirms. Only then is it a gift with a receipt.
5. Money with no match goes to an **Unidentified** list. Pledges with no money expire after 14 days without
   chasing the donor.

One bank reference can be used once, so a gift cannot be counted twice. Cash and cheques follow the same two-person
rule. A cheque counts only after it clears.

## 6. The fundraising desk

Bloomerang is the reference for how it works, not for how it looks. The desk uses the portal's own design.

| Screen | What it does | From Bloomerang? |
|---|---|---|
| **Today** | Gifts to match, thank-yous owed, enquiries waiting, follow-ups due | Partly |
| **Donors** | Search, filter, add. Checks for duplicates before adding | Yes |
| **Donor record** | One timeline of gifts, calls, emails, meetings and notes, with one owner and the next step | Yes, its timeline |
| **Gifts** | Pledged, waiting, confirmed, reversed. By purpose and by QR code | Yes |
| **Match money** | The bank statement screen from section 5. Finance officers only | No |
| **Enquiries** | Messages from the page, with an owner and a due date | Partly |
| **Appeals and codes** | Fundraising drives, targets, print-ready QR codes | Yes |
| **Receipts** | Issue, resend, cancel and replace. Later, the Form 113 file | Yes |
| **Reports** | Totals by month, purpose and source; new and returning donors | Yes, its retention view |
| **Settings** | Access, purposes, published payment details, page wording | No |

- **Donor types:** person, household, or organisation. A company can link to its record in the partner register.
  Partner register users do not see its gifts.
- **Merging duplicates** keeps both histories and is logged.
- **Left out:** Bloomerang's engagement score. With few donors it would be a guess that looks like a fact.
  Wealth research on donors is left out for good.
- **Spending** is not part of this. It stays in the one budget sheet (README D10). The desk reports money in, by
  purpose, so a gift for books is not reported as general money.

### Who can do what

| | See donors and log contact | Contact details | Gift amounts | Record money | Confirm money, receipts, PAN | Export | Change settings |
|---|---|---|---|---|---|---|---|
| Executive Council, Managing Trustee | Yes | Yes | Yes | No | No | Totals only | Approve |
| Fundraising head | Yes | Yes | Yes | Yes | No | Without PAN | Propose |
| Fundraising members added by name | Yes | Their donors | Their donors | No | No | No | No |
| PR and Outreach (head and people added) | Yes | Their donors | Bands, not exact | No | No | No | No |
| Integrated Operations, Campaigns leadership | Yes | On request, logged | Yes | No | No | Totals only | No |
| HR leads | Yes | On request, logged | Totals only | No | No | No | No |
| **Finance officers** (named by the Council) | Yes | Yes | Yes | Yes | Yes, never their own entry | Yes, logged | Propose |
| Everyone else, all volunteers | No | No | No | No | No | No | No |

Finance officer is an extra appointment on top of someone's role. A Council member can hold it.

A member who donates is a donor like any other. Their giving never appears on their member profile, KPIs or
leaderboard.

### How releases 1 and 2 work

- **Leads** are the Council, the Managing Trustee and the head of Fundraising. They also merge, separate and remove donors,
  give enquiries to people, and see who opened contact details.
- **Integrated Operations, Campaigns leadership and HR** see donors, log contact and write down enquiries. They don't look after
  donors themselves.
- **Added by name:** the head of PR adds people from PR, the head of Fundraising adds people from Fundraising, and the Council
  or Managing Trustee can do both, because Fundraising has no head yet. Leaving the department ends the access.
- **Contact details** stay hidden until someone presses "Show contact details". Each opening is logged, with a limit of 60 a
  day for each person.
- **A private donor** shows as "Private donor" to everyone except the person who looks after them and the leads.
- **The duplicate check** compares email, phone and the words of the name, so an initial, a middle name or a changed word order
  is still caught. A private donor is never matched by name.
- **Enquiries** are written down by a member for now, and are due in two working days. The public form comes in release 4.
- **Removing a donor** needs their name typed in and can't be undone. An empty record and the access log stay.
- **Not built yet:** the wording a donor agreed to (it comes with the page's own form) and deleting old enquiries after 24
  months (needed before release 4).

### How release 3 works (money, in rehearsal)

- **Nothing is real.** Money can only be written down for practice donors. Bank references must start with 0000, and payment
  details must use a UPI ID ending `@example` and an account number starting 0000. Going live (gate A) deletes all of it.
- **Finance officers** are named by the Council or a Managing Trustee from people who already use Fundraising. Nobody names
  themselves.
- **The extra code (F5):** an officer enters an authenticator code to load a statement, match, confirm, reject or reverse.
  The database checks it, not only the screen. The Council member who approves payment details is not asked for it.
- **Two people:** whoever records or matches a gift cannot confirm it. A confirmed gift can only be reversed, with a reason,
  and its receipt is then marked cancelled.
- **Receipts** are numbered without gaps as `PRACTICE-0001`, and say that no money was received. The accountant approves the
  real wording before gate C.
- **Statements** are read on the officer's own computer (CSV: date, amount, reference, note). The file is not uploaded.
- **Not built:** sending receipts, replacing a receipt, exports, pledges expiring after 14 days (they come with the public page),
  appeals and QR codes.

## 7. Keeping data and money safe

### Main risks

| Risk | Protection |
|---|---|
| Someone swaps our UPI ID for theirs | One person proposes, a different Council member or the Trustee approves. The whole Council is told at once. Old details are kept in the history. |
| A fake "I paid" screenshot | Screenshots are never proof. Only a bank entry confirms a gift. |
| An insider invents or hides a gift | Two people per gift. Confirmed gifts cannot be edited or deleted, only reversed with a reason. Receipt numbers have no gaps. |
| A donor list is copied out | Exports are limited, logged and reported to the Council. Opening hidden details is logged with who and when. |
| A signed-in phone is lost | The authenticator check (F5). Sensitive details are hidden until opened and are never saved for offline use. |
| Robots flood the public page | Cloudflare Turnstile (free), limits per visitor and per day, and a switch that closes the form at once. |
| A fake donation page | One published address, printed on every code, and the payee-name check at the payment step. |
| The bank statement is loaded twice | Each bank reference is accepted once. |

### How it is built

- **A separate public site.** `give.projectkitab.org` is its own small site with none of the portal's code. The
  portal stays hidden from search engines and closed to visitors.
- **One narrow way in.** The page sends forms to a Supabase Edge Function, which checks Turnstile and limits. It can
  only create a pledge or an enquiry. It cannot read donors. The database function behind it is closed to the public
  key, so the check cannot be skipped.
- **Donor tables are closed to direct reading**, even for signed-in members. The desk reads through `api.*`
  functions that return only what that person may see. This is stricter than the partner register.
- **PANs are encrypted** with a key kept outside the data tables, and shown as the last four characters. The
  owner keeps a copy of the key in a password manager, because a restored backup is unreadable without it. No
  PAN is collected before gate D.
- **Money is stored as whole paise**, never as decimals, so totals cannot drift.
- **The audit log records what happened, not donor details.** Entries use donor IDs, with no names, amounts or PANs.
- **Own access rule.** Fundraising has its own list of roles. A later change to another role's powers cannot open donor
  records by accident.
- **Everywhere else stays silent.** Donors do not appear in portal search, notifications on locked screens or link
  previews. Alerts say "A gift needs matching", with no name or amount.
- **No real donor data** in tests, migrations, commits or chat.

### Main records

| Record | Holds |
|---|---|
| `donors` | Type, display name, owner, next step, privacy choice, merged-into |
| `donor_private` | Email, phone, address, encrypted ID, citizenship confirmation |
| `donor_consents` | What they agreed to, the wording, when, and when withdrawn |
| `donor_interactions` | The timeline: date, kind, who, short note |
| `donor_enquiries` | Messages from the page, owner, due date, outcome |
| `appeals`, `give_codes`, `gift_purposes` | Fundraising drives, QR codes, what a gift is for |
| `gift_pledges` | What a donor said they would give, before any money is seen |
| `bank_entries` | Date, amount, bank reference and note from the statement |
| `gifts` | Confirmed money only. Never edited. Reversals are new rows |
| `gift_receipts` | Number, the exact wording issued, cancelled or replaced |
| `payment_details` | Published UPI and bank details, proposer, approver, history |
| `fundraising_people`, `donor_access_log` | Who was added by whom; who opened which private detail |

**If a donor asks to be removed:** contact details and notes go. Gifts and receipts stay for as long as the law
requires, then are made anonymous.

**If data leaks:** close the page with its switch, remove access, save the logs, tell the Council the same day,
then inform donors and the Data Protection Board as the law requires. The Council names one person to lead this.

## 8. Build order

Each release is useful alone and passes its tests before the next one starts.

| Release | What | Visible to | Waits for |
|---|---|---|---|
| **1. Groundwork** ✅ | The Fundraising department, created as inactive; access rule; donor records; logs; tests that every other role is refused | Nobody new | Your sign-off |
| **2. The desk** ✅ | Today, Donors, timeline, follow-ups, enquiries, duplicate check. Made-up donors only | People in F1 | Release 1 |
| **3. Money, in rehearsal** ✅ | Pledges, matching, two-person confirmation, receipts, payment-details approval. Made-up money only | Finance officers | F4, F5 |
| **4. The page, contact only** | `give.projectkitab.org`, QR codes, contact form. No payment | The public | Gate B, your choice of design |
| **5. Donations open** | UPI and bank transfer. A small pilot with people we know, then posters | The public | Gate C |
| **6. Tax receipts** | PAN, the Form 113 file, Form 114 tracking | Finance officers, donors | Gate D |
| **7. Growth** | Returning-donor reports, household giving, donor's own giving history. Gateway and monthly gifts only if approved | As above | Real use, and a new decision on the fee |

Before release 4 you choose from three phone designs of the donation page, as with the Volunteer Portal.

**For the builder.** Releases 1 and 2 are migration `20261231000100`; later releases use `20270115000100` to `20270115009900`.
The Volunteer Portal holds `20270105…`; whichever lands second must check the order before the live push. Every `api.*` function gets an allowed
test and a refused test, including one with a volunteer account and one with an ordinary PR member who was not added by name. The official
structure test counts divisions, so it changes with release 1. The new tables stay in the `public` schema, which the
nightly backup already covers.

**Undoing it.** Until release 4, turning off the access rule hides everything. From release 4, the page has its own
off switch. Once real gifts exist, their tables are never dropped.

### Donations open only when all of these are true

- [ ] Two different people were needed for a rehearsal gift, and one person alone was refused.
- [ ] A small real payment from GPay, PhonePe, Paytm and BHIM arrived and showed the registered name.
- [ ] The same statement loaded twice created nothing new.
- [ ] A reversed gift kept its history, and its receipt was cancelled.
- [ ] Every role outside section 6 was refused by every function.
- [ ] A backup was restored and a test PAN read with the saved key.
- [ ] An independent security review found nothing serious left open.
- [ ] The accountant approved the receipt, page wording and foreign-donor question.

## 9. Sources and what is still unconfirmed

- Form 113 and 114: [official FAQ](https://www.incometax.gov.in/iec/foportal/newformpage/forms/form113-114) and
  [user manual](https://www.incometax.gov.in/iec/foportal/newformpage/forms/form113-114-UM)
- Section 133 and the cash limit: [SocioStory](https://sociostory.org/knowledge/tax-deductions-for-donors) (secondary)
- Foreign contributions: [Home Ministry FAQ copy](https://fvms.icar.gov.in/Circulars/FCRA%20GUIDELINES%20FAQ.pdf);
  2026 changes: [Anantam IAS](https://anantamias.com/current-affairs/fcra-rules-amended-2026-ngo-foreign-funding/) (secondary)
- Gifts without donor details: [Conventus Law, 2021](https://conventuslaw.com/report/india-receiving-charitable-donations-what-you/)
- Data protection dates: [Mondaq](https://www.mondaq.com/india/data-protection/1708164/digital-personal-data-protection-rules-2025-notified)
- Gateway fees and documents: [Razorpay pricing](https://razorpay.com/pricing/) and
  [documents](https://razorpay.com/docs/payments/business-types-kyc-documents.md), read 23 December 2026
- Bloomerang: [CRM overview](https://bloomerang.com/crm?region=united-states)

**Not confirmed:** how long records must be kept, the bank's own UPI merchant charges, whether each UPI app passes the
gift reference through to our bank statement, and whether Form 113 needs a donor's address. The accountant answers the
first and last, the bank the second, and the pilot payment the third.
