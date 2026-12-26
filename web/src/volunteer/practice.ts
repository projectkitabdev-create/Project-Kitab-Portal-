import type { MyVolunteer, VolunteerNotice } from '../lib/volunteer';
import type { LearnItem } from '../lib/learn';
import type { Drive, Drives } from './model';
import { ALWAYS, type Knowledge } from './kipoBrain';

/* A member's look around before volunteers arrive: the real screens on made-up drives. Everything
   stays in this page's memory. Nothing is sent, and nothing is saved on the phone. */

type Args = Record<string, unknown>;
const HOUR = 3_600_000;
/** A time in India, so many days from today. */
const day = (days: number, clock: string) => {
  const date = new Date(Date.now() + days * 24 * HOUR).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return new Date(`${date}T${clock}:00+05:30`).toISOString();
};
const place = (location: string): Drive['place'] => ({
  location, lat: null, lng: null, details: 'We read in pairs, then share one story together.', leadName: 'Sample drive lead', briefedAt: null,
  brief: { reportingPoint: 'The main gate', mapUrl: null, dressCode: 'Comfortable clothes and closed shoes', bring: 'A water bottle and a favourite story', contact: 'Sample drive lead', groupUrl: null, notes: 'About 20 children, 7 to 9 years old.' }
});
const seat = (over: Partial<NonNullable<Drive['mine']>> = {}): Drive['mine'] => ({
  status: 'going', standby: false, confirmedAt: null, briefedAt: null, lateMinutes: null, arrivedAt: null, leftAt: null, hours: null, outcome: null, feedbackSent: false, hoursReport: null, ...over
});
const drive = (driveId: string, days: number, title: string, area: string, over: Partial<Drive> = {}): Drive => ({
  driveId, kind: 'drive', title, area, startsAt: day(days, '10:00'), endsAt: day(days, '12:00'), status: 'open', cancelReason: null, placesLeft: 6, canJoin: true, clash: false, mine: null, ...over
});

const say = (id: string, question: string, answer: string, also = ''): Knowledge['entries'][number] => ({ id, question, also, answer, answerHi: null, source: 'Sample answer', sourceUrl: null, starter: true });
const KIPO: Knowledge = {
  entries: [
    say('SAMPLE-K1', 'What should I bring to a drive?', 'Your briefing says what to wear and bring for that drive. Open your ticket on Today and tap Briefing.', 'what to wear\nkya lana hai'),
    say('SAMPLE-K2', 'What if I can’t come?', 'Open your ticket on Today and tap I can’t come, so your place goes to the next person waiting.', 'cancel my place\nnahi aa sakta'),
    say('SAMPLE-K3', 'How do I get a certificate?', 'You can get a certificate after 10 counted hours.', 'certificate kab milega')
  ],
  contacts: ALWAYS
};

const step = (name: string, minutes: number | null, text: string) => ({ name, minutes, text });
const LEARN: LearnItem[] = [
  { versionId: 'SAMPLE-L1', itemId: 'SAMPLE-L1', kind: 'module', title: 'Reading a picture book', topic: 'Reading', ageGroup: '5-7', goal: 'Each child reads one line aloud.', bring: 'Two picture books', live: true, read: false, driveUrl: null,
    steps: [step('Show', 5, 'Read a page aloud and point at the words.'), step('Try', 10, 'Read the same page together.'), step('Apply', 10, 'Each child reads one line.'), step('Share', 5, 'Ask what they liked, and why.')],
    hindi: { title: 'चित्रों वाली किताब पढ़ना', goal: 'हर बच्चा एक पंक्ति ज़ोर से पढ़े।', bring: 'दो किताबें', steps: ['एक पन्ना ज़ोर से पढ़ें।', 'वही पन्ना साथ में पढ़ें।', 'हर बच्चा एक पंक्ति पढ़े।', 'पूछें कि उन्हें क्या अच्छा लगा।'] } },
  { versionId: 'SAMPLE-L2', itemId: 'SAMPLE-L2', kind: 'instruction', title: 'Before your first drive', topic: '', ageGroup: null, goal: 'What to know before you go.', bring: '', live: true, read: false, driveUrl: null, hindi: null, steps: [step('Arrive', null, 'Come ten minutes early.')] }
];

let account: MyVolunteer;
let data: Drives;
let news: VolunteerNotice[];
let library: LearnItem[];

export function startPractice(): MyVolunteer {
  account = { ok: true, signupOpen: true, consentDays: 7, volunteer: {
    volunteerId: 'SAMPLE', name: 'Sample Volunteer', city: 'Sample city', area: 'Lake Road', status: 'approved', under18: false, consent: 'not_needed', consentDueOn: null,
    askedAt: day(-20, '11:00'), parentEmail: null, phone: null, notifyDrives: true, unread: 1
  } };
  library = structuredClone(LEARN);
  data = { totalHours: 2, drives: [
    drive('SAMPLE-0', -9, 'Reading circle', 'Lake Road', { status: 'completed', placesLeft: 0, canJoin: false, place: place('Sample School, Lake Road'),
      mine: seat({ confirmedAt: day(-10, '18:00'), briefedAt: day(-10, '18:05'), arrivedAt: day(-9, '09:55'), leftAt: day(-9, '12:00'), hours: 2, outcome: 'attended', feedbackSent: true }) }),
    drive('SAMPLE-1', 1, 'Reading circle', 'Lake Road', { canJoin: false, mine: seat(), place: place('Sample School, Lake Road'), module: { versionId: 'SAMPLE-L1', title: 'Reading a picture book', read: false } }),
    drive('SAMPLE-2', 5, 'Story afternoon', 'Hill View', { placesLeft: 3 }),
    drive('SAMPLE-3', 9, 'Maths games', 'Old Town', { placesLeft: 0 }),
    drive('SAMPLE-4', 16, 'Book sorting', 'Station Road', { kind: 'event', placesLeft: null })
  ] };
  news = [{ id: 'SAMPLE-N1', kind: 'place', title: 'Your briefing is ready', body: 'Open your ticket to read it before the drive.', driveId: 'SAMPLE-1', at: day(0, '08:00'), read: false }];
  return account;
}

/** Answers what the app would ask the server. */
export async function practiceRpc<T>(name: string, args: Args = {}): Promise<T> {
  const d = data.drives.find((x) => x.driveId === args.p_drive_id);
  const now = new Date().toISOString();
  const change = (over: Partial<NonNullable<Drive['mine']>>) => { if (d?.mine) Object.assign(d.mine, over); };
  const me = account.volunteer!;
  let out: unknown = { ok: true };
  switch (name) {
    case 'volunteer_drives': out = data; break;
    case 'my_volunteer': out = account; break;
    case 'volunteer_notices': out = news; break;
    case 'volunteer_notices_read': news = news.map((n) => ({ ...n, read: true })); me.unread = 0; break;
    case 'volunteer_confirm_drive': change({ confirmedAt: now }); break;
    case 'volunteer_read_briefing': change({ briefedAt: now }); break;
    case 'volunteer_running_late': change({ lateMinutes: Number(args.p_minutes) }); break;
    case 'volunteer_send_feedback': change({ feedbackSent: true }); break;
    case 'volunteer_report_hours': change({ hoursReport: 'open' }); break;
    case 'volunteer_join_drive': if (d) {
      const standby = d.placesLeft === 0;
      d.mine = seat({ standby }); d.canJoin = false;
      if (!standby) { d.place = place(`Sample School, ${d.area}`); if (d.placesLeft !== null) d.placesLeft -= 1; }
      out = { ok: true, standby };
    } break;
    case 'volunteer_leave_drive': if (d) { if (d.mine && !d.mine.standby && d.placesLeft !== null) d.placesLeft += 1; d.mine = null; d.canJoin = true; delete d.place; } break;
    case 'volunteer_set_reminders': me.notifyDrives = !!args.p_on; out = account; break;
    case 'volunteer_set_phone': me.phone = String(args.p_phone); out = account; break;
    case 'learn': out = { items: library }; break;
    case 'learn_read':
      for (const i of library) if (i.versionId === args.p_version_id) i.read = true;
      for (const { module } of data.drives) if (module && module.versionId === args.p_version_id) module.read = true;
      break;
    case 'kipo': out = KIPO; break;
    case 'kipo_vote': case 'kipo_send_question': break;
    default: throw new Error(`${name} is not part of the preview.`);
  }
  return structuredClone(out) as T;
}
