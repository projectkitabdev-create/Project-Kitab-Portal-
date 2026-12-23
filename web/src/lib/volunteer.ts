/** The volunteer account (migration 20270105000100). Not a member: see docs/VOLUNTEER-PORTAL.md. */
export const PORTAL_URL = 'https://portal.projectkitab.org';
export const VOLUNTEER_URL = 'https://volunteer.projectkitab.org';

export type VolunteerStatus = 'waiting' | 'approved' | 'declined' | 'paused';
export type Consent = 'not_needed' | 'needed' | 'email_given' | 'agreed' | 'refused';

export type MyVolunteer = {
  ok: true;
  signupOpen: boolean;
  consentDays: number;
  volunteer: {
    volunteerId: string; name: string; city: string; area: string; status: VolunteerStatus; under18: boolean;
    consent: Consent; consentDueOn: string | null; askedAt: string; parentEmail: string | null; phone: string | null; notifyDrives: boolean; unread: number;
  } | null;
};

export const HEARD: Record<string, string> = {
  friend: 'A friend', social: 'Social media', college: 'My college', drive: 'I saw a drive', other: 'Something else'
};

/** Whole days from today (in India) to a date such as "2027-01-12"; negative once it has passed. */
export function daysUntil(date: string): number {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
}

/** One update in a volunteer's own list. */
export type VolunteerNotice = { id: string; kind: string; title: string; body: string; driveId: string | null; at: string; read: boolean };
