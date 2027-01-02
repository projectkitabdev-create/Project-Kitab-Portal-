/**
 * The Portal Manual (owner's outline and format, 11 Dec 2026): what each task is for, who can do it,
 * the steps with the button names the portal shows, the rules, and who is told next.
 * The in-portal page (/manual) and the shareable document are both made from this file.
 * Write it from the shipped code, in plain short sentences, and name roles, never people.
 * In steps and rules, **double stars** mark a button or label exactly as the portal shows it.
 */

import { CERTIFICATES_ON } from './certificate';

/** Who a section is written for. Everyone sees "everyone"; the rest follow the member's roles. */
export type Audience = 'everyone' | 'head' | 'hr' | 'io' | 'board';

export type Topic = {
  id: string;
  title: string;
  /** The page it happens on, linked when the member can open it. */
  page?: { to: string; label: string };
  what: string;
  who?: string;
  steps?: string[];
  rules?: string[];
  next?: string[];
};

export type ManualSection = { id: string; title: string; audience: Audience; lead: string; topics: Topic[] };

export const AUDIENCE_LABELS: Record<Audience, string> = {
  everyone: 'Every member',
  head: 'Department heads and managers',
  hr: 'Human Resources',
  io: 'Integrated Operations',
  board: 'Executive Council and Managing Trustees'
};

export const MANUAL: ManualSection[] = [
  {
    id: 'start', title: 'Start here', audience: 'everyone',
    lead: 'How to get in, find your way and keep up with what is new.',
    topics: [
      {
        id: 'sign-in', title: 'Sign in',
        what: 'The portal is for invited members only. You sign in with the Google account HR invited.',
        who: 'Anyone HR has invited.',
        steps: [
          'Open the portal and choose to sign in with Google.',
          'Pick the Google account your invitation was sent to.',
          'The first time, you land on your induction. Finish it before anything else.'
        ],
        rules: [
          'An invitation works only for the exact Google email HR typed. Another account will not get in.',
          'If you cannot get in, ask HR to check your invitation. It may have lapsed; HR can send it again.'
        ]
      },
      {
        id: 'find-your-way', title: 'Find your way: Today, All pages, Needs you and Pinned',
        page: { to: '/', label: 'Today' },
        what: 'Today is your home page. It shows your next step, what is due this week and drives you are going to.',
        steps: [
          'On a laptop, the rail on the left starts with **All pages**. It lists every page you may open. Press Ctrl K (Cmd K on a Mac) to open it from anywhere.',
          'Type in **All pages** to narrow the list. You can also type a record reference, such as TSK-0142, to open that record.',
          'Under the four links everyone has (Today, My work, Messages, Inbox), **Needs you** lists what is waiting on you, with a count. It disappears when nothing is waiting.',
          '**Pinned** holds the pages you use most. Use the pin beside a page in **All pages** to add or remove it.',
          'On a phone, the tab bar at the bottom has Today, your work, Messages and **All pages**. The number on Today is what needs you.'
        ],
        rules: [
          'You only see pages your roles allow. The database checks every action again, so a hidden page is not a missing feature.',
          '**Needs you** updates when you change page, save something, or come back to the window.'
        ]
      },
      {
        id: 'inbox-messages', title: 'Inbox or Messages?',
        page: { to: '/inbox', label: 'Inbox' },
        what: 'The Inbox holds updates addressed to you: new tasks, replies, approvals, reminders. Messages are conversations with your teams, campaigns and drive days.',
        steps: [
          'Open **Inbox** to read updates. Open each one to go to the item it is about.',
          'Use **Unread** to see only new ones, and **Mark all as read** when you are done.',
          'Open **Messages** to talk with a team. Your conversations appear when you join a department, a campaign or a drive.',
          'In a conversation, type @ to mention someone, or @all for everyone in it. Enter sends; Shift+Enter adds a line.',
          'Right-click or press and hold a message to **Reply in thread**, **Copy text**, **Mark unread** or edit your own.',
          'Under **Notify me about**, choose **Every message** or **Mentions only** for each conversation.',
          'Tap **Got it** on an announcement once you have read it. Whoever posted it sees who has not yet. Leads post one with **Announce**.',
          'From Tier 2, use **+** to add a picture. It is shrunk before it is sent.',
          'To share a PDF, Doc or Sheet, paste its Google Drive link. **Show preview** opens it under your own Google sign-in.'
        ],
        rules: [
          'Announcements always reach you, whatever you choose.',
          'Messages are kept for one year. HR downloads the full chat log before old messages are deleted.',
          'A manager can hide a message, with a reason. HR can open a conversation for audit, with a recorded reason that the Executive Council sees in HR’s report.',
          'Some conversations are read-only, or only leadership posts there.'
        ]
      },
      {
        id: 'phone-alerts', title: 'Get alerts on your phone or laptop',
        page: { to: '/profile', label: 'My profile' },
        what: 'Get a notification on a device when something new reaches your Inbox.',
        steps: [
          'Open **My profile**, then the **Notifications** card.',
          'Press **Turn on for this device** and allow notifications when the browser asks.',
          'Press **Send a test** to check it works.',
          'On iPhone or iPad: in Safari, tap Share, choose **Add to Home Screen**, open the portal from the new icon, then turn notifications on.'
        ],
        rules: [
          'A notification shows the title and the first line. For a message, it shows who sent it and the start of the message, so others may see it on your lock screen.',
          'It is set per device. Turn it on again on each phone or laptop.',
          'If notifications are blocked, allow them in your browser’s site settings first.'
        ]
      },
      {
        id: 'message-popups', title: 'New-message pop-ups and the chime',
        page: { to: '/profile', label: 'My profile' },
        what: 'While the portal is open, a new announcement, a mention or a reply to your thread pops up in the bottom corner with a short chime.',
        steps: [
          'Press **Open** on the pop-up to go to the conversation, or **Dismiss** to close it. It also closes by itself after a few seconds.',
          'To turn the chime off, open **My profile**, then the **Sounds** card, and untick the message chime.',
          'Choose which conversations pop up under **Notify me about** in each conversation.'
        ],
        rules: [
          'Nothing pops up for the conversation you are reading.',
          'When the portal is open you get the pop-up, not a phone or laptop notification as well. iPhone and Safari still show both.',
          'Browsers only allow sound after you tap or click somewhere in the portal.'
        ]
      },
      {
        id: 'profile-card', title: 'Your profile and member card',
        page: { to: '/profile', label: 'My profile' },
        what: 'Your profile shows how Project Kitab records your membership: Member ID, tier, departments and roles.',
        steps: [
          'Open **My profile**.',
          'Open the member card to turn it over. A coordinator can scan the code on the back to check your membership is current.',
          'Use **Add a photo** or **Change photo** (JPG, PNG or WebP). Choose who can see it: other members, or only you.',
          'Under **Sounds**, switch button sounds on or off. To switch between light, dark or automatic, open your menu (your name at the foot of the rail on a laptop, or the foot of **All pages** on a phone) and use **Appearance**.'
        ],
        rules: [
          'Only HR can change your departments, tier or status. Only the Executive Council makes appointments.',
          'Your Member ID starts with PK-. Volunteer Management uses it to record who brought a friend.',
          'Appearance and sounds are saved on this device only.'
        ]
      }
    ]
  },
  {
    id: 'members', title: 'Every member', audience: 'everyone',
    lead: 'What every member does: the induction, your work, drives, hours, leave and getting help.',
    topics: [
      {
        id: 'induction', title: 'Finish your induction',
        page: { to: '/onboarding', label: 'Onboarding' },
        what: 'Every member starts with an induction book. Each required step earns a stamp.',
        who: 'Every member.',
        steps: [
          'Open **Onboarding** and press **Open the book**.',
          'Read each page and do what it asks.',
          'Stamp the step as done. You can **Remove stamp** if you stamped it by mistake.',
          'When the last required stamp is in, your induction goes to HR on its own.',
          'Then answer the five questions under **Quick check**. You can try again. HR sees whether you passed, not your answers.'
        ],
        next: [
          'HR is told your induction is ready for review.',
          'HR approves it, or asks for changes with a note. If they ask for changes, the book reopens for you.'
        ]
      },
      {
        id: 'my-work', title: 'Do your tasks: My work and the Board',
        page: { to: '/work', label: 'My work' },
        what: 'Your tasks from your department leaders. Each one moves through your department’s stages, then to a reviewer.',
        who: 'Every member in a department.',
        steps: [
          'Open **My work**. Turn the wheel (or use the list) to pick a task, then open it.',
          'Press **Start** (or **Start this task**). If the department has stages, press **Next:** and the stage name to move on, or **Back to** a stage if needed.',
          'At the last stage, fill in **What did you do?** and, if you have one, an **Evidence link** (it must start with https://).',
          'Press **Submit for review**.',
          'If your reviewer asks for changes, open the task and press **Start the changes**, then submit again.',
          'The **Board** shows the whole department’s tasks by stage. You see your own; leaders see everyone’s.'
        ],
        next: [
          'The person who assigned the task is told it is waiting for review.',
          'You hear back in your Inbox: approved, or changes requested with a note.',
          'Approved work appears in **Volunteering**, under **My record**.'
        ]
      },
      {
        id: 'blog', title: 'Write a blog for the website',
        page: { to: '/blog', label: 'Blog' },
        what: 'Content Writing members write blogs for the website here. A Content Writing head reads each one before it is published.',
        who: 'Members and heads of Content Writing. Social Media sees what is scheduled and published. The board can read everything.',
        steps: [
          'Open **Blog**, press **Write a blog** and give it a title. It saves as you type.',
          'Write in the box, or paste from Google Docs. Add photos with **Photo**, and describe each one.',
          'Add a summary, a cover photo, your sources and who the photos show. Press **Preview** to read it as a visitor would.',
          'Press **Send for review**. If something is missing, it tells you what.',
          'Heads: open it, then press **Publish** (now, or at a set time) or **Send back** with a note.',
          'To fix a published blog, press **Correct it**. The published version stays until a head publishes the new one.'
        ],
        rules: [
          'AI may help with an outline, never the writing.',
          'Nobody publishes their own blog.',
          'A blog that shows children needs a head to confirm the parents’ or guardians’ permission.'
        ],
        next: [
          'The heads get an Inbox alert when you send it.',
          'You are told when it is published, scheduled, sent back or taken down.'
        ]
      },
      {
        id: 'requests', title: 'Ask another department for help',
        page: { to: '/requests', label: 'Requests' },
        what: 'Ask another department for copy, design, volunteers or a partner introduction here, not in a private message. Every request then has an owner, a date and a record.',
        who: 'Any member of a department.',
        steps: [
          'Open **Requests** and press **New request**.',
          'Choose what you need: Copy, Design, Volunteers, Partner introduction or Something else.',
          'Choose the department it goes to, a title (5 to 120 characters), the date it is **Needed by**, and a brief (20+ characters). Add a link to a folder if you have one.',
          'Press **Send request**.',
          'If it comes back to you, read what is missing, then press **Fix and send again**.',
          'Changed your mind? Press **Withdraw** and give a reason.'
        ],
        rules: [
          'The receiving department replies within 1 working day.',
          'Graphic Design asks for 5 working days before the publish date.'
        ],
        next: [
          'The heads of the receiving department are told.',
          'You are told when it is accepted, sent back or delivered.'
        ]
      },
      {
        id: 'drive-going', title: 'Go on a drive: sign up, confirm, or pull out',
        page: { to: '/drives', label: 'Drives' },
        what: 'Drives and events appear on the Drives page for everyone. Saying you are going puts you on the list.',
        who: 'Every member.',
        steps: [
          'Open **Drives**. Under **Coming up**, find the drive or event.',
          'Press **I’m going**. If it says **Full**, there are no places left.',
          'In the last 48 hours before it starts, press **Still coming** to confirm.',
          'If you cannot come, press **Can’t come**, then **Yes, I can’t come**.',
          'If you are running late on the day, press **Running late** as early as you can.'
        ],
        rules: [
          'Confirm in the last 48 hours. The POC can send a reminder to anyone who has not confirmed.',
          'Pulling out with under 24 hours’ notice is recorded as a late cancellation, and the POC is told.',
          'If an event’s list is locked, the button says **Join on standby**. Standby does not take a place; the POC moves you onto the list when one opens, and you are told.',
          'You can join again later if there is space.'
        ],
        next: [
          'When the POC marks the briefing done, you get **Your briefing** on the drive card and a notice in your Inbox.',
          'If you are given a shift, the card shows **Your shift** (or **Backup for**) with the role and times.',
          'In the week before, a drive with a map pin shows the forecast for its hours, with a warning for rain, storms or heat.'
        ]
      },
      {
        id: 'drive-day', title: 'On the day: arrive on time, then give feedback',
        page: { to: '/drives', label: 'Drives' },
        what: 'Your hours come from the register the POC keeps on the day: when you arrived and when you left.',
        who: 'Everyone going to a drive.',
        steps: [
          'Read **Your briefing** on the drive card: where to report, what to wear and bring, and who to call.',
          'Tell the POC when you arrive and when you leave, so they can mark you in the register.',
          'After the drive, the card shows a feedback form. Choose a rating from 1 (poor) to 5 (great), say what went well and what should change, then press **Send feedback**.'
        ],
        rules: [
          'The 15-minute rule: arriving more than 15 minutes after the start, without pressing **Running late** before then, means the drive does not count for you.',
          'Hours are counted in quarter-hours from arrival to leaving, up to the length of the drive plus 30 minutes.',
          'If you said you were going and were not marked as arriving, you are recorded as a no-show.',
          'Your feedback is seen only by you and the drive’s managers.',
          'Photos stay in the NGO’s shared folder. Never post children or beneficiaries on personal social media.'
        ],
        next: [
          'When the POC closes the drive, your hours are added to your volunteering total and you are told.',
          'If you have not sent feedback, the POC may send one reminder a day, for up to 14 days.'
        ]
      },
      {
        id: 'log-hours', title: 'Log volunteering hours and ask for certificates',
        page: { to: '/volunteering', label: 'Volunteering' },
        what: 'Log volunteering that did not come from a drive register, see your verified hours, and ask for your certificates.',
        who: 'Every member in the Volunteering Hours Programme.',
        steps: [
          'Open **Volunteering** and press **Log volunteering**.',
          'Choose the department and activity, the manager-approved scope, when you finished, and what you produced or did (10+ characters).',
          'Add an evidence link if you have one, and the estimated hours.',
          'Press **Submit for review**.',
          'When you reach a milestone, press **Request certificate** under **Milestones and certificates**.'
        ],
        rules: [
          'Log within 48 hours of finishing. Entries more than 7 days late can earn at most 80% of the credit.',
          'Reviewers have 5 working days to approve, adjust or reject.',
          'The first two levels are 10 hours (certificate) and 20 hours (letter of recommendation). Levels 1–3 count live and legacy hours; levels 4–5 need live hours. Milestones never expire.',
          'Drive hours are added for you when the POC closes the drive. Do not log them again.'
        ],
        next: [
          'Your reviewer is told. You hear back in your Inbox.',
          'HR has 7 working days to send a requested certificate.'
        ]
      },
      {
        id: 'contribution', title: 'See your record',
        page: { to: '/volunteering?view=record', label: 'My record' },
        what: 'Everything of yours that has been approved: tasks, hours, drives, milestones and certificates.',
        who: 'Every member.',
        steps: [
          'Open **Volunteering** and choose **My record**.',
          'Press **Download as CSV** for a CV, a reference or a certificate request.'
        ]
      },
      {
        id: 'leave', title: 'Ask for leave',
        page: { to: '/leaves', label: 'Leave' },
        what: 'Tell the organisation when you will be away.',
        who: 'Every member.',
        steps: [
          'Open **Leave** and press **Ask for leave**.',
          'Choose the kind of leave (Exams, Family, Medical, Personal or Other), the dates, and a reason (10+ characters).',
          'Press **Ask for leave**.',
          'To cancel before it starts, open it and press **Withdraw**.'
        ],
        rules: [
          'One request covers up to 90 days.',
          'Managers and above can read the reason, so keep private details short.'
        ],
        next: [
          'HR is told. HR approves or declines it, and you are told here and in your Inbox.'
        ]
      },
      {
        id: 'complaint', title: 'Tell HR something in confidence',
        page: { to: '/complaints', label: 'Complaints' },
        what: 'Report behaviour, harassment, discrimination, a safety risk, misuse or anything else HR should know.',
        who: 'Every member.',
        steps: [
          'Open **Complaints** and press **File a complaint**.',
          'Choose what it is about, who it is about (optional), a title, and what happened (20+ characters): when, where, and who saw it.',
          'Press **File complaint**.'
        ],
        rules: [
          'Only HR reads a complaint. If it is about someone in HR, the Executive Council and the other HR members handle it instead.',
          'The person named is never told and never sees it.'
        ],
        next: [
          'HR is told. You see when HR starts a review, any notes meant for you, and the outcome.'
        ]
      },
      {
        id: 'focus', title: 'Focus timer',
        page: { to: '/focus', label: 'Focus' },
        what: 'A timer with music, for working on one task without distractions.',
        steps: [
          'Open **Focus**, or start it from a task.',
          'Choose the session length and music, then start.',
          'When it ends, go back to the task or start another session.'
        ]
      }
    ]
  },
  {
    id: 'heads', title: 'Department heads and managers', audience: 'head',
    lead: 'Running your department: work, requests, drives, events, issues and reports.',
    topics: [
      {
        id: 'assign-review', title: 'Assign and review work',
        page: { to: '/workspace?view=review', label: 'Review' },
        what: 'Give tasks to your members and review what they send back.',
        who: 'Department directors and managers, for the departments they lead.',
        steps: [
          'On the **Board**, press **Assign a task**. Give a title, a description, an optional due date and a priority.',
          'Pick one member, or two or more to share it (each keeps their own progress). Press **Assign** (or **Assign to** the number of people).',
          'On the **Board**, choose **Review** to see submissions waiting for you.',
          'Read the work and the evidence link. Press **Approve**, or **Request changes** with a note (5+ characters).',
          'To stop a task, choose **Team**, press **Cancel** beside it, and give a reason (10+ characters).'
        ],
        rules: [
          'You cannot review your own work.',
          'New tasks follow the department’s current workflow. Tasks already assigned keep their stages.'
        ],
        next: [
          'The member is told about a new task, the review result, or a cancellation.'
        ]
      },
      {
        id: 'accept-requests', title: 'Answer requests from other departments',
        page: { to: '/requests', label: 'Requests' },
        what: 'Requests sent to your department wait under **For your department**.',
        who: 'The heads of the receiving department.',
        steps: [
          'Open **Requests**. Each request shows when its reply is due.',
          'Press **Accept** and choose an owner, or **Send back** and say what is missing (10+ characters).',
          'When it is done, press **Mark delivered**, say what you delivered and add a link to the files.'
        ],
        rules: ['Reply within 1 working day.'],
        next: ['The requester is told at each step. The owner you choose is told the request is theirs.']
      },
      {
        id: 'plan-drive', title: 'Plan a drive or event',
        page: { to: '/drives', label: 'Drives' },
        what: 'Post a drive or a big event so members can sign up.',
        who: 'Department leaders who can assign work.',
        steps: [
          'Open **Drives** and press **Plan a drive**.',
          'Choose the department and the type: **Drive** or **Event (MUN, Volfest, …)**.',
          'Give the title, the site (from the Places register, if listed), the location, date, start and end times, and the number of places (leave empty for no limit).',
          'Choose the POC, who owns it from start to finish, and add details: what to bring, the curriculum, the reporting point.',
          'Press **Plan it**.'
        ],
        rules: [
          'Post it at least 7 days ahead.',
          'A drive is at most 2 hours on location.',
          'Drives in a city at Set up or Pilot need a site, so they count towards the pilot.'
        ],
        next: ['The POC is told. The drive appears on Drives for every member.']
      },
      {
        id: 'run-drive', title: 'Run a drive: the drive desk',
        page: { to: '/drives', label: 'Drives' },
        what: 'The POC runs each drive from its desk: spread the word, shifts, briefing, confirmations, register, close, then photos and feedback.',
        who: 'The drive’s POC and its department’s leaders.',
        steps: [
          'On the drive card, press **Run this drive** to open the desk.',
          '**Spread the word**: post it on the on-field group 7 days before.',
          '**Roles and shifts** (optional for a small drive): press **Add a shift**, give the role, times, places and notes. Then **Give a place** to people going, or add them **As backup**.',
          '**Brief everyone**: write the briefing pack (where to report and who to call are required), press **Save briefing**, then **Mark briefing done**.',
          '**Confirm 48 and 24 hours before**: watch who has confirmed. From 48 hours before, press **Remind those not confirmed**.',
          '**Run it: the register**: press **Arrived** and **Left** for each person, or **Enter times** / **Change times**.',
          '**Close the drive**: once it has ended and everyone has a leaving time, press **Close and add hours**.',
          '**Photos and feedback**: paste the shared photo folder link and press **Save link**. Read the feedback summary.'
        ],
        rules: [
          'No briefing, no drive: you cannot close a drive until the briefing is marked done.',
          'A shift can start up to 3 hours before the drive and end up to 2 hours after. At most 30 shifts a drive, 5 backups a shift. Nobody holds places on two overlapping shifts.',
          'More than 15 minutes late without telling anyone means the drive does not count for that person.',
          'Closing adds everyone’s hours, records no-shows and opens the feedback form. Your own hours go to your reviewer.',
          'You can cancel a drive (**Cancel this drive**, with a reason) only before anyone is marked as arriving.'
        ],
        next: [
          'Everyone going is told when the briefing is done, when it changes, and if the drive is cancelled.',
          'People are told when they are put on, moved or taken off a shift. If someone pulls out and leaves a gap, the POC is told.',
          'Each person is told their hours when the drive closes.'
        ]
      },
      {
        id: 'pin-site', title: 'Pin a site on the map',
        page: { to: '/places', label: 'Places' },
        what: 'Mark exactly where a site is, so anyone can open it in Google Maps and get directions.',
        who: 'Whoever keeps the site’s details, and the site’s own Project Kitab POC.',
        steps: [
          'Open **Places**, choose the city along the bottom, choose the site, then press **Open the site**.',
          'Under **Location**, press **Pin on the map**.',
          'Tap the spot on the map, or press **Use my location** while standing there, or paste the latitude and longitude.',
          'Check the pin and press **Save pin**.'
        ],
        rules: ['Pin where the drive happens, never a child’s home.']
      },
      {
        id: 'feedback-summary', title: 'Read drive feedback and chase replies',
        page: { to: '/drives', label: 'Drives' },
        what: 'The **Photos and feedback** step shows what the people who came thought.',
        who: 'The drive’s POC and its department’s managers.',
        steps: [
          'Open the drive desk and go to **Photos and feedback**.',
          'Read the average, the rating bars and the comments. Ratings of 2 or less are listed first.',
          'Under the table, see who has not replied. Press **Remind the … who haven’t replied** (it says how many people).'
        ],
        rules: [
          'Reminders open when the drive ends and stay open for 14 days, at most once a day per drive.',
          'The reminder says only “How did the drive go?” and the drive’s title. It never goes to you.'
        ]
      },
      {
        id: 'event-timeline', title: 'Big events: the event timeline',
        page: { to: '/drives', label: 'Drives' },
        what: 'An event (MUN, Volfest and other big days) gets a seven-stage timeline on its desk, counted back from its start.',
        who: 'The event’s POC and its department’s managers.',
        steps: [
          '**1. Brief in** (21 days before): the event is in the portal with date, venue, timings, details and a headcount.',
          '**2. Call for volunteers** (14 days before): press **Call for volunteers**.',
          '**3. Roles and backups** (7 days before): every shift has its places filled, with at least one backup.',
          '**4. Lock the list** (7 days before): press **Lock the list**.',
          '**5. Brief everyone** (1 day before): write the briefing pack and mark it done.',
          '**6. On the day**: confirmations and the register by role.',
          '**7. Photos, feedback, hours** (within 24 hours of the end): close with hours, add the photo link, read feedback.',
          'To move someone from standby onto the list, find them under **On standby** on the desk and press **Move onto the list**.'
        ],
        rules: [
          'Each stage shows its due date, “Due today”, or how many days late it is.',
          'An event created less than 3 weeks ahead shows “Started late: the timeline expects 3 weeks”.',
          '**Call for volunteers** works once per event. It tells every active member who is not already going.',
          'After the list is locked, new sign-ups join on standby, even when the event is full.',
          'You can unlock the list while the event is more than 48 hours away.',
          'Ordinary drives keep their usual steps; the timeline is for events only.'
        ],
        next: [
          '**Needs you** lists each stage due within 3 days or late, until it is done.',
          'The POC is told when someone joins on standby. A person moved onto the list is told.'
        ]
      },
      {
        id: 'conduct-notes', title: 'Record a conduct note',
        page: { to: '/conduct', label: 'Conduct notes' },
        what: 'A short, factual note when someone breaks the Volunteer Guidelines at a drive.',
        who: 'The drive’s POC and managers, and anyone on a shift at that drive.',
        steps: [
          'Open **Conduct notes** and press **Record a note** (or use **Record a conduct note** on the drive card).',
          'Choose the drive, the volunteer and what it was about.',
          'Choose how serious: **A reminder**, or **Serious: goes to HR**. Say whether they were asked to leave.',
          'Write what happened: facts only, what you saw or heard, and when.',
          'Press **Record reminder** or **Send to HR**.'
        ],
        rules: [
          'You can record from 2 hours before the drive until 48 hours after it ends.',
          'Never name a child.',
          'Discrimination, harassment, alcohol, smoking or drugs, and children’s safety are always serious, and hold the volunteer’s certificates and letters until HR decides.',
          'A serious note means the drive does not count for them while HR looks at it.',
          'Reminders are kept for 12 months; serious notes are kept for good.'
        ],
        next: [
          'The volunteer is told (not who wrote it). For a serious note, HR and the Volunteer Management heads are told too.',
          'The volunteer can reply once before HR decides.'
        ]
      },
      {
        id: 'welcome', title: 'Welcome new volunteers and follow their journey',
        page: { to: '/drives?view=pipeline', label: 'Volunteer pipeline' },
        what: 'A call or a message from a real person is what keeps new volunteers coming.',
        who: 'The Volunteer Management team and its leaders, HR and the board.',
        steps: [
          'On **Drives**, open the **Volunteer pipeline**. New volunteers to welcome come first.',
          'For each volunteer, press **Record welcome**, choose how (Call, Message, In person, At a drive), add a note, and press **Save welcome**.',
          'Further down, **The journey** shows each volunteer’s stage. Volunteers who need a nudge are listed first, with the reason.',
          'Ask each one how they heard about us, and press **Record how they heard**. For a friend, add the friend’s Member ID (it starts with PK-).'
        ],
        rules: [
          'Welcome each new volunteer within 3 days of being added, and never later than 5.',
          'Nobody records their own welcome.',
          'Needs a nudge: welcomed but no drive after 2 weeks; one drive and none for a month; two or three drives and none for 6 weeks; a regular with none for 2 months.'
        ],
        next: ['The team is told when HR adds a volunteer, with the date to welcome them by.']
      },
      {
        id: 'issues-head', title: 'Raise and settle issues',
        page: { to: '/issues', label: 'Issues' },
        what: 'Settle problems at the lowest level that can, and send the rest up the ladder: department head, IO Manager, IO Director, the board.',
        who: 'Department heads, Integrated Operations and the board.',
        steps: [
          'Open **Issues** and press **Raise an issue**. Choose the department and the kind of issue, give a title and what happened, then press **Raise it**.',
          'For an issue at your level, press **Reply** and write your reply.',
          'Then press **Settle** and say how it was settled, or **Send up** with your recommendation (10+ characters).'
        ],
        rules: [
          'Reply within 24 hours. Settle, or send up with a recommendation, within 48 hours.',
          'Only money, legal, and reputation or safety issues may go straight to the board.',
          'People issues (a conflict, welfare concern or complaint about someone) also reach HR.'
        ],
        next: ['The next level is told when an issue is sent up. The person who raised it is told about replies and the outcome.']
      },
      {
        id: 'workflows-design', title: 'Design your department’s workflow',
        page: { to: '/workflows', label: 'Workflows' },
        what: 'The stages your department’s tasks go through before review.',
        who: 'Department managers, directors and the roles above them.',
        steps: [
          'Open **Workflows** and press **Design a workflow**.',
          'Give a name (3 to 60 characters) and what it is for. Add stages with **Add a stage**, and order them with **Move up** / **Move down**.',
          'Optionally press **Add a detail** for what the leader fills in when assigning a task.',
          'Press **Send for approval**.',
          'Once approved, choose it on the **Board** under the department workflow and press **Use this workflow**.'
        ],
        next: ['HR and Integrated Operations are both told. It takes effect only after both approve. If either sends it back, fix it and send again.']
      },
      {
        id: 'monthly-reports', title: 'Monthly reports and KPIs',
        page: { to: '/reports', label: 'Reports' },
        what: 'Your KPIs for the month with the numbers filled in, the month-end review of the people you review, and each department’s report.',
        who: 'KPI holders and their reviewers.',
        steps: [
          'Open **Reports** and pick the month.',
          'During the month, tick your KPIs done and add evidence links.',
          'In the last week, review each person: **Mark Met or Missed**. For Missed, give the fix, its owner and its date.',
          'Write the department report and press **Send report**.'
        ],
        rules: [
          'KPIs for one person can be added until the 5th, when the set locks.',
          'The month-end review opens in the last week of the month.',
          'Numbers are filled in and frozen when you send.'
        ],
        next: ['A missed KPI’s fix becomes a task for its owner. The reviewer is told when a report is ready, and the author when it is reviewed.']
      },
      {
        id: 'intern-reports', title: 'Write an intern’s report',
        page: { to: '/internships', label: 'Internships' },
        what: 'Every intern has a supervisor who writes an honest report after at least a month.',
        who: 'The intern’s supervisor: a director, manager or acting manager of their department.',
        steps: [
          'Open **Internships**. Reports due are under **Reports to write**.',
          'Press **Write the report**. The hours and drives are filled in for you.',
          'Rate reliability, quality of work, communication, and teamwork and conduct, each with a reason.',
          'Write what went well and what to work on, choose **Completed** or **Repeat recommended**, and press **Send the report**.'
        ],
        rules: [
          'The report is due 30 days after the start and shows as overdue from day 37.',
          'Once sent it cannot be edited. Only HR can reopen it, with a reason.'
        ],
        next: ['The intern reads the whole report as soon as it is sent.']
      },
      {
        id: 'calendar-campaigns', title: 'Content calendar and campaigns',
        page: { to: '/calendar', label: 'Content calendar' },
        what: 'The content calendar holds the next two weeks of posts. Campaigns hold milestones and the deliverables departments owe them.',
        who: 'Social Media Marketing, Content Writing, Graphic Design and Campaigns for the calendar; campaign leads for campaigns.',
        steps: [
          'On **Content calendar**, press **Plan a post** and give its date, platform, pillar and job. Campaigns members plan campaign posts.',
          'Send copy and design briefs from the post, or link a request already sent.',
          'Under **What goes out**, add the caption, pictures or one video, time and accounts, and the portal posts it for you. A video (MP4 or MOV, up to 50 MB) goes out as a Reel on Instagram.',
          'Press **Preview the post** to see it as Instagram and LinkedIn will show it: where the caption is cut, how pictures are cropped, and what to fix first.',
          'Under **Links that count**, make a link for the post and put it in the caption or a story. It counts visits and sign-ups, as totals only. **Social insights** shows which links bring the most volunteers.',
          'If the post shows people, press **Confirm consent** before it is scheduled.',
          'The SMM Lead presses **Approve** (Campaigns leadership can for campaign posts). The portal sends it at its time and adds the link. For a post you put up yourself, press **Mark as published** with its link. Results at 7 days fill in by themselves for posts the portal sent; add them for the others.',
          'Open **Social insights** to see what each day added, which themes and campaigns work best, and every post’s numbers. Type follower counts there once a week.',
          'On **Campaigns**, press **New campaign**, then add milestones and department deliverables.'
        ],
        rules: [
          'Only the SMM Lead adds, moves or drops posts, and locks the fortnight every Monday.',
          'Never a child’s name, school or exact location in a post.',
          'Graphic Design asks for at least 5 working days before the post date.'
        ]
      },
      {
        id: 'outreach-tools', title: 'Find, message and visit partners',
        page: { to: '/partners', label: 'Partners' },
        what: 'Find new partners on the map, write to them, scan their cards and plan a day of visits.',
        who: 'PR and Outreach, Integrated Operations and Expansions. Everyone who sees the register can plan visits.',
        steps: [
          'Press **Find partners nearby**, mark a point, choose what to look for and press **Search**. Then press **Add as partner** on a good one.',
          'Met someone? Press **Add a partner**, then **Scan a business card**. Check every field before you save.',
          'In a partner’s record, under **Write a message**, choose a message, change it and press **Open in WhatsApp**. You press Send yourself. Then press **Sent on WhatsApp? Add it to the log**.',
          'Press **Add a map pin** in the record, then **Plan visits** on the page to put a day’s visits in the best order.',
          'On **Press**, under **Coverage log**, open the news searches and log any story about us.'
        ],
        rules: [
          'Don’t promise dates, volunteers or money in a message before that department agrees.',
          'The map is made by the public. Small schools are often missing, and details can be old.',
          'A card’s photo stays on your device. Only the details you save are kept.'
        ]
      },
      {
        id: 'fundraising', title: 'Fundraising',
        page: { to: '/fundraising', label: 'Fundraising' },
        what: 'Donors, who looks after each one, what happens next, and questions waiting for a reply. For practice with made-up donors until real ones are allowed.',
        who: 'The Council, Managing Trustees, Integrated Operations, Campaigns leadership, HR leads, the heads of PR and Outreach and Fundraising, and people added by name.',
        steps: [
          'Press **Add a donor**. If the page says you may already have them, check before you add.',
          'Open a donor and use **Log a contact** after every call or meeting. Add the next step and its date.',
          'Press **Show contact details** only when you need them. The portal records who opened them.',
          'On **Enquiries**, press **I’ll answer this**, reply, then **Finish this enquiry**.',
          'On **Who has access**, a department’s head adds or removes people from that department.',
          'On **Money** (rehearsal only), one person records or matches a contribution and a finance officer who did not record it confirms it, after entering an authenticator code.'
        ],
        rules: [
          'Reply to every enquiry within two working days.',
          'Never write down card numbers, bank details, Aadhaar or PAN.',
          'Send no updates to a donor who has not said yes.'
        ]
      }
    ]
  },
  {
    id: 'hr', title: 'Human Resources', audience: 'hr',
    lead: 'Members, inductions, leave, conduct, complaints and the volunteering programme.',
    topics: [
      {
        id: 'invite-one', title: 'Invite a member',
        page: { to: '/members', label: 'Members' },
        what: 'Add someone to the portal so they can sign in.',
        who: 'HR.',
        steps: [
          'Open **Members** and press **Invite a member**.',
          'Give their full name and Google email.',
          'Under **Joins as**, choose a member at a tier, or a role such as a department manager or director.',
          'Tick their departments (the first is the primary one) and give a reason (10+ characters).',
          'Press **Create invitation**, or **Invite and request the role** for a role.'
        ],
        rules: [
          'They must sign in with that exact Google email.',
          'A role goes to the Council for approval with the invitation. It is ready on their first sign-in once approved.',
          'You can invite up to 40 people a day, shared with **Invite several**.',
          'Use **Cancel invitation** to withdraw an invitation; it can be reissued later.'
        ],
        next: ['Volunteer Management is told when a volunteer is added, with the date to welcome them by.']
      },
      {
        id: 'invite-several', title: 'Invite several people at once',
        page: { to: '/members', label: 'Members' },
        what: 'For an intake, invite up to 40 people in one list instead of one by one.',
        who: 'HR.',
        steps: [
          'Open **Members** and press **Invite several**.',
          'Paste one person per line, or choose a CSV file with the same columns: **name, Google email**, then optionally a tier (1, 2 or 3) and departments separated by “;”. The first department is the primary one.',
          'Choose the tier and departments for lines that leave them blank.',
          'Check each line. Lines with a problem show what to fix and will not be sent.',
          'Give one reason (10+ characters) for the whole list, then press **Invite** with the number of people.'
        ],
        rules: [
          'At most 40 people per list, and 40 invitations a day per inviter, shared with the single form.',
          'A header line is skipped. Department names must match an active department.',
          'Problems shown: missing name, bad email, your own email, listed twice, already a member, already has an open invitation, unknown department or tier.',
          'Lines past the daily limit come back skipped and can be sent the next day.',
          'To invite someone straight into a role, use **Invite a member** instead.'
        ],
        next: ['Each line comes back invited, sent again (for a lapsed or cancelled invitation) or skipped with its reason.']
      },
      {
        id: 'applicants', title: 'Take in new applicants',
        page: { to: '/applicants', label: 'Applicants' },
        what: 'Open a round, interview the people who apply, and answer every one of them.',
        who: 'The HR Lead, the Executive Council and the Managing Trustee for every team, Department HR for theirs. Interviewers see only the people booked with them.',
        steps: [
          'Press **Open a round**, name it, choose the teams and dates, and share the link it gives you.',
          'Under **Interviewers and their times**, add interviewers. Each one adds their own free times and a meeting link.',
          'Open a person under **New**, read their application, and press **Shortlist for an interview**. They get an email and choose a time.',
          'Two people each fill in a scorecard. You see the other one after you fill in yours.',
          'Press **Accept**, then **Invite them as a member**: the form is already filled in. Or press **Say no, kindly**, check the message and send it.'
        ],
        rules: [
          'Answer within 5 days of the interview. Late ones show in **Needs you**.',
          'Accepting needs two scorecards.',
          'Someone under 18 shows only after a parent agrees by email. Have a second adult on their interview call.',
          'People who don’t join are deleted 6 months after the round closes.',
          'Emails go out about once an hour, sometimes later. An email to choose a time waits until that team has a free time.'
        ],
        next: ['Interviewers open the page from their Inbox update. It is not in their menu.']
      },
      {
        id: 'team-pulse', title: 'Run a team pulse',
        page: { to: '/pulse', label: 'Team pulse' },
        what: 'Ask everyone three quick questions: are they enjoying it, how heavy is the work, and do they get help.',
        who: 'The HR Lead and the Executive Council.',
        steps: [
          'Open **Team pulse** and press **Start a pulse**, then **Yes, ask everyone**.',
          'It stays open for 7 days. The results show on the same page when it closes.'
        ],
        rules: [
          'There are at least 28 days between pulses.',
          'You see averages only, and only for groups where 5 or more people answered. **Held back** means the figure would have shown what a small group said.',
          'The portal records that someone answered, never what they said.'
        ],
        next: ['Every active member gets an Inbox update with a link to the questions.']
      },
      {
        id: 'inductions', title: 'Sign off inductions',
        page: { to: '/members', label: 'Members' },
        what: 'Review each new member’s finished induction.',
        who: 'HR.',
        steps: [
          'Open **Members**. Finished inductions wait under **Inductions to review**.',
          'Press **Approve**, or **Request changes** with a note (10+ characters).'
        ],
        rules: ['Someone else must review your own induction.']
      },
      {
        id: 'member-profile', title: 'Open a member’s profile',
        page: { to: '/members', label: 'Members' },
        what: 'One person’s record on one page, starting with what is waiting on you about them.',
        who: 'HR and the Council.',
        steps: [
          'Open **Members** and press the person’s name.',
          'Do what the gold card asks, or use the tabs: **Work**, **Drives**, **History** and **Private**. You see only the tabs you have access to.',
          'Pick the next person from the list. **Needs you** shows only people with something waiting on you.'
        ],
        rules: [
          'The profile shows only what you could already read on other pages.',
          'Your own record leaves out anything raised about you.',
          'Department HR sees only their own departments’ members.'
        ]
      },
      {
        id: 'edit-member', title: 'Change a member’s departments, status or tier',
        page: { to: '/members', label: 'Members' },
        what: 'Keep each member’s record up to date.',
        who: 'HR.',
        steps: [
          'Open **Members**, find the person and press **Edit**.',
          'Give a reason for the change (10+ characters).',
          'Change what is needed, then press **Save departments**, **Save status** or **Save tier**.'
        ],
        rules: [
          'Tiers change one step at a time.',
          'Appointed members’ roles and status change through the Executive Council.',
          'Every change is audited.'
        ],
        next: ['The member is told when their departments, tier or access change.']
      },
      {
        id: 'decide-leave', title: 'Decide leave',
        page: { to: '/leaves', label: 'Leave' },
        what: 'Approve or decline leave requests.',
        who: 'HR.',
        steps: [
          'Open **Leave**. Requests waiting for you are listed.',
          'Press **Approve** (with an optional note) or **Decline** with a reason (5+ characters).'
        ],
        rules: ['You never decide your own leave.'],
        next: ['The member is told. Managers and above see who is away.']
      },
      {
        id: 'decide-conduct', title: 'Decide serious conduct notes',
        page: { to: '/conduct', label: 'Conduct notes' },
        what: 'Decide each serious note from a drive.',
        who: 'HR.',
        steps: [
          'Open **Conduct notes**. Notes for HR show the volunteer’s reply, if any.',
          'Press **Decide**, choose **Upheld**, **Upheld, no further action** or **Not upheld**, and write what you decided and why.',
          'Press **Record decision**.'
        ],
        rules: [
          'Decide within 7 days.',
          '**Not upheld** puts the drive back on their count and lifts any hold. **Upheld, no further action** lifts the hold, but the drive still does not count.'
        ],
        next: ['The volunteer is told the decision.']
      },
      {
        id: 'handle-complaints', title: 'Handle complaints',
        page: { to: '/complaints', label: 'Complaints' },
        what: 'Complaints wait oldest first. Only the people handling them can read them.',
        who: 'HR (the Executive Council and other HR members when a complaint is about someone in HR).',
        steps: [
          'Open **Complaints** and press **Start review**.',
          'Use **Add a note**: a note the person who filed it reads, or an internal note.',
          'Press **Close with an outcome** (10+ characters), then **Close complaint**.'
        ],
        rules: ['The person named never reads the complaint or its notes.']
      },
      {
        id: 'hours-programme', title: 'Review hours and run the volunteering programme',
        page: { to: '/volunteering', label: 'Volunteering' },
        what: 'Review hours entries, send certificates, and look after the programme’s settings.',
        who: 'Reviewers, and HR for the programme.',
        steps: [
          'On **Volunteering**, entries routed to you are under **Entries waiting for you**.',
          'Press **Approve**, **Adjust** (fewer hours, with a note) or **Reject** (with a note, 10+ characters).',
          ...(CERTIFICATES_ON ? ['HR: press **Make the certificate** or **Make the letter** on a request. Check the name, add who will sign it, write the part of a letter in [square brackets], then press **Save as PDF**. The signature line stays blank for the signer.'] : []),
          'HR: mark certificate requests as Preparing, Dispatched or Rejected, with who signed it and how it was sent.',
          'HR: review legacy claims, set the legacy window and holidays, and set department credit schedules.'
        ],
        rules: [
          'Reviewers have 5 working days. HR has 7 working days to send a certificate.',
          ...(CERTIFICATES_ON ? [] : ['Certificates and letters are on hold until Project Kitab’s registration number is ready to go on them. Members can still ask. Keep the requests open and don’t send any yet.']),
          'Removing a volunteer from the programme (for fraud) voids their certificate requests; their portal membership stays.'
        ]
      },
      {
        id: 'hr-approvals', title: 'Workflow approvals, internships and joint onboarding',
        page: { to: '/workflows', label: 'Workflows' },
        what: 'HR approves workflows, opens internships, and can bring new members in together.',
        who: 'HR.',
        steps: [
          'On **Workflows**, approve a proposal with a policy note (which policy you updated), or **Send back** with what needs to change.',
          'On **Internships**, press **Open an internship**: choose the intern, the college, the supervisor, the start and planned end.',
          'On **Members**, press **Start joint onboarding**, then **Open a session**, send the link, then **Start together** when everyone is there.'
        ],
        rules: [
          'A workflow needs both HR and Integrated Operations to approve it.',
          'A planned end is at least 30 days after the start. A member has one open internship at a time.',
          'A joint onboarding link is good for 24 hours. Anyone who opens it up to 10 minutes after the start still goes in.'
        ],
        next: ['The intern and the supervisor are told when an internship opens.']
      },
      {
        id: 'department-hr', title: 'Department HR: HR for chosen departments',
        page: { to: '/members', label: 'Members' },
        what: 'A Department HR looks after the people of one or more departments. The HR Lead (organisation-wide) covers everyone.',
        who: 'The HR Lead appoints and ends Department HR. The Department HR does the rest for their departments.',
        steps: [
          'To appoint: on **Members**, go to **Set Department HR** under **HR coverage**. Choose the member, tick the departments under **HR for**, give a reason (10+ characters) and press **Save Department HR**.',
          'To change it, tick a new list and save. To end it, untick every department, choose the tier they return to, and press **End Department HR**.',
          'As Department HR: **Members** shows only your departments’ members. Review their inductions, decide their leave and conduct notes, and read their people issues and activity flags.'
        ],
        rules: [
          'You cannot appoint yourself. A Department HR sees nothing of other departments and has no organisation-wide HR powers.',
          'Department heads still see all leave, as before.',
          '**HR coverage** shows each active department with its HR, and since when a department has had none.'
        ],
        next: ['The member is told when they become Department HR, and when their departments change.']
      }
    ]
  },
  {
    id: 'io', title: 'Integrated Operations', audience: 'io',
    lead: 'The middle of the ladder, approvals, and the organisation’s numbers.',
    topics: [
      {
        id: 'io-member-profile', title: 'Open a member’s profile',
        page: { to: '/members', label: 'Members' },
        what: 'One person’s record on one page, starting with what is waiting on you about them.',
        who: 'Integrated Operations.',
        steps: [
          'Open **Members**. Each person shows their open and late work.',
          'Press a name to see their work, the last six months and their leave.'
        ],
        rules: [
          'The profile shows only what you could already read on other pages.',
          'It covers people on a department board. HR records, conduct notes and complaints stay with HR and the Council.',
          'To put up an announcement, press **Portal banner**.'
        ]
      },
      {
        id: 'operations', title: 'See what needs attention',
        page: { to: '/dashboard?view=operations', label: 'Delivery and follow-up' },
        what: 'Work across every department: what is open, waiting for review, overdue and delivered.',
        who: 'Integrated Operations and the board.',
        steps: [
          'Open **Dashboard**, choose **Delivery and follow-up**, and choose the period: last 30 days, 90 days or 12 months.',
          'Read the signals and the per-department lines. Follow up with the people listed.',
          'The **Overview** tab has every department in numbers: people, work, hours, drives, requests and campaigns.'
        ],
        rules: ['The snapshot names no members; only the follow-up lists do.']
      },
      {
        id: 'issues-io', title: 'Issues at the IO step',
        page: { to: '/issues', label: 'Issues' },
        what: 'Issues a department could not settle come to the IO Manager, then the IO Director.',
        who: 'The IO Manager and IO Director.',
        steps: [
          'Open **Issues**. Those at your level are listed oldest first.',
          'Press **Reply**, then **Settle** with how it was settled, or **Send up** with your recommendation.',
          'Read the **Friday digest**: decisions needed, what was settled, what is open, and how many were answered within 24 hours.'
        ],
        rules: ['Reply within 24 hours; settle or send up within 48.']
      },
      {
        id: 'io-approvals', title: 'Approve workflows and review reports',
        page: { to: '/workflows', label: 'Workflows' },
        what: 'Integrated Operations approves every new workflow with HR, and reviews department reports.',
        who: 'Integrated Operations.',
        steps: [
          'On **Workflows**, approve each proposal or **Send back** with what needs to change.',
          'On **Reports**, review the reports and KPIs sent to you.',
          'On **Partners** and **Places**, follow partners and cities through their stages.'
        ]
      }
    ]
  },
  {
    id: 'board', title: 'Executive Council and Managing Trustees', audience: 'board',
    lead: 'Decisions that come to the board, with every approval on record.',
    topics: [
      {
        id: 'resolutions', title: 'Vote on resolutions',
        page: { to: '/council', label: 'Council' },
        what: 'Resolutions raised by Council members open for voting.',
        who: 'Council voters; the Managing Trustee signs off major decisions.',
        steps: [
          'Open **Council**. To start one, press **Raise a resolution**, give a title, a summary (20+ characters) and a category, tick **Major decision** if it is one, then **Open for voting**.',
          'To vote, press **Approve** or **Reject** and give a reason for your vote.',
          'Press **Close voting and record the result**, with a resolution note.',
          'Managing Trustee: for a major decision, press **Sign off** or **Decline** with a note.'
        ],
        rules: ['Voting follows the quorum and approval rules of the current governance policy.']
      },
      {
        id: 'appointments', title: 'Appointments, revocations and policy',
        page: { to: '/council', label: 'Council' },
        what: 'Appoint members to roles, remove roles, and keep the governance policy.',
        who: 'Council voters.',
        steps: [
          'Press **New request**, choose **Appoint to a role** or **Remove a role**, the member and the role, and give a reason. Press **Submit request**.',
          'Other Council voters review it: **Approve** or **Reject** with a note.',
          'To change the policy, press **Propose a policy change**. A different Council voter must approve it.'
        ],
        rules: [
          'You can appoint someone you invited before they sign in. The role is ready on their first sign-in.',
          'Removing someone’s last appointed role needs the tier they return to.'
        ]
      },
      {
        id: 'council-titles', title: 'Council titles',
        page: { to: '/council', label: 'Council' },
        what: 'Titles such as Chief Executive Officer, Strategy Director and General Secretary. A title is a name only: it shows on the holder’s profile, member card and the Members list, and changes nothing they can do.',
        who: 'Any Executive Council member, or the Managing Trustee.',
        steps: [
          'On **Council**, under **Council titles**, choose a title, the Council member to give it to and a reason (10+ characters). Press **Give title**.',
          'To end it, choose the title, give a reason and press **Take title away**. **Retire title** removes a title no longer used.',
          'To add a title, fill in **Add a title** with its name and a reason, then press **Add title**.'
        ],
        rules: [
          'Only active Executive Council members can hold a title, one person per title. Giving it to someone else ends the previous holder’s.',
          'You cannot give a title to yourself. Ending someone’s Executive Council role ends their titles.'
        ],
        next: ['The holder is told when they get or lose a title. Every change is audited.']
      },
      {
        id: 'board-issues', title: 'Board issues and the Friday digest',
        page: { to: '/issues', label: 'Issues' },
        what: 'Decide whether an issue that reached the board is board business, then settle it.',
        who: 'The board.',
        steps: [
          'Open **Issues**. For each issue at board level, press **Board business** (tag it allowed) or **Not board business** with why (10+ characters).',
          'Settle board business with **Settle** and the outcome.',
          'To record a call or message that came straight to the board, press **Raise an issue** and tick **Log it at board level**.',
          'Read the **Friday digest** for the week.'
        ],
        next: ['**Not board business** sends the issue back to the IO Manager. The person who raised it is told when it is settled.']
      },
      {
        id: 'board-decisions', title: 'MoUs, city gates and standing KPIs',
        page: { to: '/council', label: 'Council' },
        what: 'Partner MoUs, city gates and standing KPIs come to the Council as resolutions or approvals.',
        who: 'Council voters.',
        steps: [
          'An MoU or a city gate opens a resolution in **Council**. Vote on it as on any resolution.',
          'On **Reports**, approve or reject standing KPIs that HR proposes.',
          'Use **Dashboard** and **Records** to check the organisation at any time.'
        ],
        next: ['The city’s lead is told when the Council decides a gate.']
      },
      {
        id: 'administration', title: 'Administration: structure and templates',
        page: { to: '/administration', label: 'Administration' },
        what: 'Divisions, departments, onboarding templates and role templates.',
        who: 'Those with administration rights.',
        steps: [
          'Open **Administration**.',
          'To change the induction, press **Publish an onboarding template**, choose who it applies to, add steps with **Add a step**, tick that HR has approved the content, give a reason and press **Publish template**.'
        ],
        rules: [
          'Publishing a new version reopens the induction of every active member it applies to. Completed steps with the same ID stay completed.',
          'Role template changes go to the Council for review.'
        ]
      }
    ]
  },
  {
    id: 'reference', title: 'Reference', audience: 'everyone',
    lead: 'The rules and deadlines in one place, and the words the portal uses.',
    topics: [
      {
        id: 'deadlines', title: 'Rules and deadlines at a glance',
        what: 'The time limits the portal keeps.',
        rules: [
          'Drives: post 7 days ahead; confirm in the last 48 hours; pulling out under 24 hours is a late cancellation; more than 15 minutes late without notice means the drive does not count.',
          'Events: brief in 21 days before; call for volunteers 14 days before; roles, backups and lock the list 7 days before; briefing 1 day before; close within 24 hours.',
          'Feedback reminders: from the end of the drive for 14 days, once a day.',
          'New volunteers: welcome within 3 days, never later than 5.',
          'Requests: reply within 1 working day. Graphic Design needs 5 working days.',
          'Issues: reply within 24 hours; settle or send up within 48.',
          'Hours: log within 48 hours; more than 7 days late earns at most 80%. Reviewers have 5 working days; HR sends certificates within 7.',
          'Leave: up to 90 days per request.',
          'Conduct notes: record from 2 hours before to 48 hours after a drive; HR decides within 7 days.',
          'Internship reports: due at 30 days, overdue from day 37.',
          'KPIs: added until the 5th; review in the last week of the month.',
          'Invitations: 40 per list and 40 a day per inviter.'
        ]
      },
      {
        id: 'who-is-told', title: 'Who is told about what',
        what: 'Every update lands in the Inbox of the people below, and on their device if they turned alerts on.',
        rules: [
          'A new task, a review result or a cancelled task: the member.',
          'Work submitted: the person who assigned it.',
          'A request: the receiving department’s heads; then the requester at each step.',
          'Leave and complaints: HR; then the member.',
          'A drive’s briefing, changes or cancellation: everyone going.',
          'A late pull-out, someone running late, a shift gap, a standby sign-up: the POC.',
          'A serious conduct note: the volunteer, HR and the Volunteer Management heads.',
          'An induction finished: HR.',
          'An issue raised or sent up: the people at the next level.',
          'A workflow proposed: HR and Integrated Operations.',
          'An appointment, resolution, MoU or city gate: the Council.'
        ]
      },
      {
        id: 'references', title: 'Record references and history',
        page: { to: '/records', label: 'Records' },
        what: 'Every task, request, issue, campaign and leave has a reference, such as TSK-0142.',
        steps: [
          'Type a reference in **All pages** to open that record.',
          'Leaders can open **Records** to find items by reference, title or person, see their full history, and export the list for an audit.'
        ]
      },
      {
        id: 'glossary', title: 'Words the portal uses',
        what: 'Short meanings of common words.',
        rules: [
          'POC: the person who owns a drive from start to finish.',
          'Drive desk: the POC’s page for one drive.',
          'Standby: signed up after an event’s list was locked; does not take a place.',
          'Backup: someone ready to step into a shift.',
          'No-show: said they were going but were not marked as arriving.',
          'Board: your department’s tasks by stage. The board (lower case): the Executive Council and Managing Trustees.',
          'Tier: a member’s level (1, 2 or 3). Appointed role: a role the Council approves.',
          'Needs you: the list of things waiting on you.',
          'Legacy hours: volunteering from before the portal.'
        ]
      }
    ]
  }
];
