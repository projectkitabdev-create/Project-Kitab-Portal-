import { ended, booked, holds, phoneIn, plural, shortDate, span, type Drive } from './model';

/* How Kipo decides what to say (docs/KIPO-CHATBOT.md, step 1). There is no AI here: he finds the
   closest approved answer on the phone and shows it word for word. Safety is checked first, from a
   fixed list, so it works with no signal. Nothing in this file talks to the server. */

export type Entry = { id: string; question: string; also: string; answer: string; answerHi: string | null; source: string; sourceUrl: string | null; starter: boolean };
export type Contact = { name: string; detail: string; phone: string; backup: boolean; local: boolean };
export type Knowledge = { entries: Entry[]; contacts: Contact[] };
export type Face = 'idle' | 'hello' | 'listening' | 'thinking' | 'answering' | 'happy' | 'celebrate' | 'thanks' | 'unsure' | 'private' | 'sorry' | 'serious' | 'asleep';
export type Reply = {
  face: Face; text: string; entry?: Entry; contacts?: Contact[]; go?: [string, string];
  /** Close, but not close enough to answer: "Did you mean". */
  options?: Entry[];
  /** The question may be sent to the team. */
  send?: boolean;
};
export type Me = { drives: Drive[]; hours: number };

/** Shown even on a phone that has never loaded Kipo's answers. */
export const ALWAYS: Contact[] = [
  { name: 'Emergency services', detail: 'Police, fire or ambulance, day or night', phone: '112', backup: false, local: false },
  { name: 'Childline', detail: 'For a child in danger, day or night', phone: '1098', backup: false, local: false }
];

/** Lower case, one kind of apostrophe, and no nukta, which people often leave out. */
export const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/[’‘`]/g, "'").replace(/\u093c/g, '').replace(/\s+/g, ' ').trim();
export const isHindi = (s: string) => /[\u0900-\u097f]/.test(s);

/* ---------- safety ---------- */
const KID = '(child|children|kid|kids|student|girl|boy|baby|toddler|someone|somebody|person|volunteer|friend|bachch?[aeio]\\w*|ladk[aiy]\\w*|बच्च|लडक)';
const near = (a: string, b: string) => new RegExp(`(${a}).{0,40}${b}|${b}.{0,40}(${a})`);
const DANGER = [
  /\b(hurt|injur\w*|bleed\w*|blood|accident|ambulance|hospital|faint\w*|unconscious|chok(e|ing)|drown\w*|fractur\w*|seizure|burn(t|ed)|electrocut\w*|poison\w*|emergency|kidnap\w*|abus(e|ed|es|ing)|molest\w*|harass(ed|es|ing)|assault\w*|rap(e|ed)|suicid\w*|self[- ]?harm\w*|unsafe|in danger|threaten\w*|weapon|knife|gun)\b/,
  /\b(can'?t|cannot|not|stopped) breath\w*|\b(kill|hurt|harm)(ing)? (myself|himself|herself|themselves)|\bon fire\b|\bfire (in|at|broke)|\bcall (the )?police\b|\bbroke\w* (his|her|their|my|an?|the) (arm|leg|hand|bone|foot|head)/,
  /\btouch(ed|ing) (me|him|her|them|us|(a|the|that|this|some) (child|children|kids?|girls?|boys?|students?))\b.{0,30}\b(bad|wrong|inappropriate|uncomfortable|private)|\b(bad|inappropriate|wrong) touch/,
  /\b(chot|khoon|khun|behosh|hadsa|bachao|khatr[ae]|khudkushi|aatmahatya|zakhmi|ghayal|jal gay\w*)\b|\baag lag|\bgir gay\w*|\bsaans nahi|\b(chhed|ched)(khani|chhad|chad)?\b|\bgalat (tarike|tareeke) se (chh?u|touch)|\b(maar|peet|pit) (rah\w+|diya|pit)/,
  /चोट|खून|बेहोश|हादसा|दुर्घटना|बचाओ|खतर|आत्महत्या|घायल|जख्मी|आग लग|गिर गय|सांस नह|साँस नह|छेड|उत्पीडन|शोषण|एम्बुलेंस|एंबुलेंस|पीट रह|मार रह|जल गय|अस्पताल/,
  near('lost|missing|disappeared|ran away|can\'?t find|cannot find|kho gay\\w*|gum ho|nahi mil rah\\w*|खो गय|गुम|लापता|नहीं मिल रह', KID),
  near('sick|fever|vomit\\w*|ill|dizzy|crying a lot|hit|beat\\w*|slap\\w*|bimar|beemar|bukhar|ulti|chakkar|बीमार|बुखार|उल्टी|चक्कर|मारा|पीटा|थप्पड', KID)
];
export const isDanger = (q: string) => { const t = plain(q); return DANGER.some((r) => r.test(t)); };

/* ---------- finding an approved answer ---------- */
const STOP = new Set(('a an the is are am was were be been do does did can could should would will shall may i me my mine we our us you your it its this that these those to of in on at for from with and or but if so as by '
  + 'about there here have has had get got what when where which who whom whose why how please tell know want need any some just also then than im ive ill milega milegi milta milti mil chahiye ka ki ke ko se me mein mai main hai hain ho hu hun hoon tha kya kaise '
  + 'kab kahan kaun kitna kitne kitni aur ya bhi to toh ek mera meri mere mujhe hum aap apna sakta sakti sakte karna karu kare raha rahi rahe gaya gayi '
  + 'मिलेगा मिलेगी मिलता चाहिए का की के को से में है हैं हो हूं हूँ था क्या कैसे कब कहां कहाँ कौन कितना कितने कितनी और या भी तो एक मेरा मेरी मेरे मुझे हम आप सकता सकती सकते करना करूं करूँ रहा रही रहे गया गयी').split(' '));
/** Words people use for the same thing. */
const SAME: Record<string, string> = Object.fromEntries(([
  ['bring', 'carry lana laun lau laana lekar'], ['wear', 'pehnu pahnu pehnna kapde clothes dress'], ['hour', 'ghanta ghante ghanto'], ['late', 'der deri delay delayed'],
  ['child', 'children kid kids bachcha bachche bacha bache students student'], ['photo', 'photos pic pics picture pictures selfie image'], ['certificate', 'certificates cert praman'],
  ['letter', 'lor recommendation'], ['cancel', 'leave withdraw drop'], ['join', 'register enroll enrol book signup'], ['address', 'location venue place pata'], ['money', 'paise paisa donation donations donate funds fund cash'],
  ['teach', 'teaching padhana padhau class lesson lessons'], ['friend', 'dost friends'], ['wrong', 'galat mistake incorrect missing'], ['lead', 'poc leader coordinator'], ['age', 'umar'], ['waitlist', 'waiting standby'],
  ['notification', 'notifications reminder reminders alert alerts'], ['media', 'reporter journalist press newspaper'], ['parent', 'parents guardian mother father mummy papa']
] as [string, string][]).flatMap(([k, words]) => words.split(' ').map((w) => [w, k])));
function words(s: string): string[] {
  const out = (plain(s).replace(/'/g, '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w)).map((w) => {
    const root = SAME[w] ?? w;
    return SAME[w] ? root : /^[a-z]{5,}$/.test(w) ? w.replace(/(ing|ed|es|s)$/, '') : w;
  });
  return [...new Set(out)];
}

/** Approved answers, best first, with how much of the question each one covers (0 to 1). */
export function search(q: string, entries: Entry[]): { entry: Entry; score: number }[] {
  const asked = words(q);
  if (!asked.length) return [];
  const ways = entries.map((e) => [e.question, ...e.also.split('\n')].filter(Boolean).map(words).filter((w) => w.length));
  const seen = new Map<string, number>();
  for (const w of ways) for (const t of new Set(w.flat())) seen.set(t, (seen.get(t) ?? 0) + 1);
  // A word in every answer ("drive") says little; one that is in none of them counts against the match.
  const weight = (t: string) => (seen.has(t) ? Math.log(1 + entries.length / seen.get(t)!) : Math.log(1 + entries.length) * 0.7);
  const sum = (l: string[]) => l.reduce((n, t) => n + weight(t), 0);
  const whole = plain(q);
  return entries.map((entry, i) => {
    const score = Math.max(0, ...ways[i].map((w) => { const both = sum(asked.filter((t) => w.includes(t))); return (2 * both) / (sum(asked) + sum(w)); }));
    // Used exactly as someone wrote it down.
    const exact = [entry.question, ...entry.also.split('\n')].some((x) => x && plain(x).replace(/[?।.!]/g, '').trim() === whole.replace(/[?।.!]/g, '').trim());
    return { entry, score: exact ? 1 : score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}

/* ---------- one question ---------- */
const PERSON_DETAIL = /('s|\bof|\bka|\bki|\bhis|\bher|\btheir|का|की) (phone|mobile|whats ?app|contact|number|home|address|email|insta\w*)\b|(का|की|के) (फोन|नंबर|पता|मोबाइल|ईमेल)|\b(phone|mobile|number|address|email|insta\w*) (number )?of\b|\bwhere (does|do) .{1,40} live\b|kahan reht/;
const NOT_A_PERSON = /\b(my|mera|meri|drive|venue|school|site|project kitab|kitab|lead|poc|ngo|office|team)\b|ड्राइव|स्कूल/;
const MY_NEXT = /\b(when|what time|kab)\b.*\b(my|next|meri|agli)\b.*\bdrive|\b(my|meri|agli) (next )?drive\b.*\b(when|time|kab)\b|(मेरी|अगली) ड्राइव.*कब|कब.*(मेरी|अगली) ड्राइव/;
const MY_HOURS = /\b(how many|total|kitne)\b.*\b(hours|ghante)\b.*\b(i|my|mere|have|done|hue)\b|\b(my|mere) (total )?(hours|ghante)\b.*\b(how many|total|kitne)\b|\bhow many hours\b.*\b(i|my)\b|मेरे कितने घंटे|कितने घंटे.*मेरे/;
const LEAD_NUMBER = /\b(lead|poc)\b.*\b(number|phone|call|contact)\b|\b(number|phone|call|contact)\b.*\b(lead|poc)\b/;

const say = (hi: boolean, en: string, hindi: string) => (hi ? hindi : en);

export function nextDrive(drives: Drive[]): Drive | null { return drives.find((d) => booked(d)) ?? null; }
/** The person to call for the volunteer's own drive, while they hold a place on it. */
export function leadContact(drives: Drive[]): Contact | null {
  const d = drives.find((x) => holds(x) && x.status === 'open' && !ended(x) && phoneIn(x.place?.brief?.contact));
  return d ? { name: d.place!.leadName, detail: `Your drive lead for ${d.title}`, phone: phoneIn(d.place!.brief!.contact)!, backup: false, local: true } : null;
}
export function people(k: Knowledge | null, me: Me): Contact[] {
  const lead = leadContact(me.drives);
  return [...(lead ? [lead] : []), ...(k?.contacts.length ? k.contacts : ALWAYS)];
}
/** For danger: the public emergency numbers come first. */
export function urgent(k: Knowledge | null, me: Me): Contact[] {
  const all = people(k, me);
  const rank = (c: Contact) => (c.phone === '112' ? 0 : c.local ? 2 : 1);
  return all.sort((a, b) => rank(a) - rank(b));
}

export function reply(q: string, k: Knowledge | null, me: Me): Reply {
  const t = plain(q);
  const hi = isHindi(q);
  if (isDanger(q)) {
    return { face: 'serious', contacts: urgent(k, me), text: say(hi, 'Get help from a person now. Call one of these numbers, and tell your drive lead.', 'अभी किसी व्यक्ति से मदद लें। इनमें से किसी नंबर पर कॉल करें और अपने ड्राइव लीड को बताएँ।') };
  }
  if (PERSON_DETAIL.test(t) && !NOT_A_PERSON.test(t)) {
    return { face: 'private', text: say(hi, 'I can’t share anyone’s details. Your drive lead can pass on a message.', 'मैं किसी की जानकारी नहीं दे सकता। आपके ड्राइव लीड संदेश पहुँचा सकते हैं।'), go: ['Who I can call', 'kipo:people'] };
  }
  const next = nextDrive(me.drives);
  if (LEAD_NUMBER.test(t)) {
    const lead = leadContact(me.drives);
    if (lead) return { face: 'answering', contacts: [lead], text: 'Here is who to call for your next drive.' };
  }
  if (MY_NEXT.test(t)) {
    return next ? { face: 'answering', text: say(hi, `${next.title}, ${shortDate(next.startsAt)}, ${span(next)}.`, `${next.title}, ${shortDate(next.startsAt)}, ${span(next)}।`), go: ['Open this drive', `open:drive:${next.driveId}`] }
      : { face: 'answering', text: say(hi, 'You don’t have a place on a drive yet.', 'अभी किसी ड्राइव में आपकी जगह नहीं है।'), go: ['Find a drive', 'tab:drives'] };
  }
  if (MY_HOURS.test(t)) {
    return { face: 'answering', text: say(hi, `You have ${plural(me.hours, 'counted hour')} so far.`, `अब तक आपके ${me.hours} घंटे गिने गए हैं।`), go: ['See past drives', 'open:past'] };
  }
  const short = t.split(' ').length <= 6;
  if (short && /\b(thanks|thank you|thankyou|thx|shukriya|dhanyav?a+d|love you|you'?re (cute|great|the best))\b|धन्यवाद|शुक्रिया/.test(t)) return { face: 'thanks', text: say(hi, 'Always happy to help.', 'आपकी मदद करके हमेशा ख़ुशी होती है।') };
  if (short && /^(hi+|hello|hey+|namaste|namaskar|good (morning|afternoon|evening)|नमस्ते|नमस्कार)\b|^नमस्/.test(t)) return { face: 'hello', text: say(hi, 'Hello! What would you like to know?', 'नमस्ते! आप क्या जानना चाहते हैं?') };
  if (/\bare you (a |an )?(real|human|person|bot|robot|ai|automated)\b|\bwho are you\b|\btum kaun ho\b|तुम कौन हो|आप कौन हैं/.test(t)) return { face: 'answering', text: say(hi, 'I’m Kipo, an automated helper. I only give answers the Project Kitab team has approved.', 'मैं किपो हूँ, एक ऑटोमैटिक मददगार। मैं सिर्फ़ वही जवाब देता हूँ जिन्हें Project Kitab की टीम ने मंज़ूर किया है।'), go: ['Who I can call', 'kipo:people'] };
  if (/\bdrive\b.{0,20}\b(got|was|is|has been|been) cancel|\bdrive\b.{0,20}\bcancel ho gay|ड्राइव.{0,20}(रद्द|कैंसल) हो गय/.test(t)) return { face: 'sorry', text: say(hi, 'I’m sorry about that. Shall we look for another one near you?', 'इसका मुझे अफ़सोस है। क्या आपके पास कोई और ड्राइव देखें?'), go: ['Find a drive', 'tab:drives'] };
  if (/\b(write|make|create|prepare|bana\w*|likh\w*)\b.{0,30}\b(lesson|worksheet|module|story|quiz|activity|syllabus|curriculum)\b/.test(t)) return { face: 'unsure', text: 'I don’t write lessons. Your drive lead has the approved material for your group.', send: true };
  if (/\b(medicine|tablet|dawai|dose|diagnos\w*|legal advice|lawyer|sue|invest\w*|loan|tax)\b|दवा|वकील/.test(t)) return { face: 'unsure', text: say(hi, 'I can’t advise on that. Ask your drive lead, or a doctor for anything medical.', 'मैं इस पर सलाह नहीं दे सकता। अपने ड्राइव लीड से पूछें, और इलाज के लिए डॉक्टर से।'), go: ['Who I can call', 'kipo:people'] };

  const found = search(q, k?.entries ?? []);
  const best = found[0];
  if (best && best.score >= 0.6 && (best.score === 1 || best.score - (found[1]?.score ?? 0) >= 0.08)) return { face: 'answering', text: hi && best.entry.answerHi ? best.entry.answerHi : best.entry.answer, entry: best.entry };
  const options = found.filter((x) => x.score >= 0.3).slice(0, 3).map((x) => x.entry);
  if (options.length) return { face: 'unsure', text: say(hi, 'I’m not sure I understood. Did you mean one of these?', 'मुझे ठीक से समझ नहीं आया। क्या आप इनमें से कुछ पूछ रहे हैं?'), options, send: true };
  return { face: 'unsure', text: say(hi, 'I don’t know that one. I can send your question to the Volunteer Management team.', 'यह मुझे नहीं पता। मैं आपका सवाल Volunteer Management टीम को भेज सकता हूँ।'), send: true };
}
