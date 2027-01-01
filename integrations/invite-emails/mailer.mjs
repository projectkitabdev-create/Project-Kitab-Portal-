// Invite and reminder emails for the Project Kitab portal (migration 20261213007300).
//
// It also asks a parent or guardian for consent when an on-field volunteer is under 18 (migration
// 20270105000500): app.consent_emails_due, app.consent_email_start (makes the private link) and
// app.consent_email_done.
//
// It also writes to people applying to join, and to the parent of one under 18 (migration
// 20270203000100): app.application_emails_due, app.application_consent_start and app.application_email_done.
//
// Runs every hour on GitHub Actions (.github/workflows/invite-emails.yml). It asks the database which
// emails are due (app.invite_emails_due), sends each one from the admin Gmail account, and records
// the result (app.record_invite_email).
//
// The repository is PUBLIC, so the Actions log is public too: this script prints counts only, never
// an address or a name, and stores only a short error code when a send fails.
//
// Environment (repository secrets):
//   SUPABASE_DB_URL      the Session pooler connection string (already used by the backup job)
//   GMAIL_USER           the admin Gmail address
//   GMAIL_APP_PASSWORD   an app password for that account (Google Account -> Security -> App passwords)
// Optional: PORTAL_URL (defaults to the live site), DRY_RUN=1 (lists counts, sends nothing),
// LOCAL_TEST=1 (local database without SSL; builds each email but hands it to no mail server).

import pg from 'pg';
import nodemailer from 'nodemailer';

const PORTAL_URL = process.env.PORTAL_URL || 'https://portal.projectkitab.org';
const VOLUNTEER_URL = process.env.VOLUNTEER_URL || 'https://volunteer.projectkitab.org';
const DRY_RUN = process.env.DRY_RUN === '1';
const LOCAL_TEST = process.env.LOCAL_TEST === '1';
const { SUPABASE_DB_URL, GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;

if (!SUPABASE_DB_URL) {
  console.log('::warning::SUPABASE_DB_URL is not set; nothing to do.');
  process.exit(0);
}
if (!DRY_RUN && !LOCAL_TEST && (!GMAIL_USER || !GMAIL_APP_PASSWORD)) {
  console.log('::notice::GMAIL_USER and GMAIL_APP_PASSWORD are not set yet, so no emails were sent. See docs/departments/management.md, "Invite emails".');
  process.exit(0);
}

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

function message({ kind, email, display_name: name, expires_at: expires }) {
  const first = String(name).trim().split(/\s+/)[0] || 'there';
  const subject = kind === 'invite'
    ? 'Your invitation to the Project Kitab member portal'
    : 'Reminder: your Project Kitab portal invitation is waiting';
  const opening = kind === 'invite'
    ? 'You have been invited to the Project Kitab member portal, where members find their work, onboarding, messages and announcements.'
    : 'A reminder that your invitation to the Project Kitab member portal is still waiting for you.';
  const text = [
    `Hi ${first},`, '', opening, '',
    `To accept, open ${PORTAL_URL} and choose "Continue with Google" using this email address: ${email}`, '',
    `Your invitation is open until ${day(expires)}.`, '',
    'If you were not expecting this, you can ignore this email.', '', 'Project Kitab'
  ].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#071721;max-width:520px">
<p>Hi ${escape(first)},</p>
<p>${escape(opening)}</p>
<p>To accept, sign in with Google using <strong>${escape(email)}</strong>.</p>
<p><a href="${escape(PORTAL_URL)}" style="display:inline-block;background:#f5b800;color:#071721;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:8px">Open the portal</a></p>
<p>Your invitation is open until ${escape(day(expires))}.</p>
<p style="color:#555">If you were not expecting this, you can ignore this email.</p>
<p>Project Kitab</p>
</div>`;
  return { subject, text, html };
}

function consentMessage({ kind, first_name: child }, code) {
  const link = `${VOLUNTEER_URL}/parent#${code}`;
  const subject = kind === 'ask' ? `Can ${child} volunteer with Project Kitab?` : `Reminder: can ${child} volunteer with Project Kitab?`;
  const lines = [
    `${child} asked to volunteer with Project Kitab and gave us this address as their parent’s or guardian’s.`,
    'Our volunteers help children read at drives in schools and community places near them. A drive lead is there each time.',
    `Because ${child} is under 18, we need you to agree. The link explains what they would do and what we keep about them. You can say yes or no there. It works for 30 days.`
  ];
  const wrong = 'If you don’t know this person, ignore this email. We won’t treat it as a yes. Please don’t forward it: anyone with the link can answer.';
  const text = ['Hello,', '', ...lines.flatMap((l) => [l, '']), `Answer here: ${link}`, '', wrong, '', 'Project Kitab'].join('\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#071721;max-width:520px">
<p>Hello,</p>
${lines.map((l) => `<p>${escape(l)}</p>`).join('\n')}
<p><a href="${escape(link)}" style="display:inline-block;background:#f5b800;color:#071721;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:8px">Read and answer</a></p>
<p style="color:#555">${escape(wrong)}</p>
<p>Project Kitab</p>
</div>`;
  return { subject, text, html };
}

const at = (d) => `${new Date(d).toLocaleString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })} (India time)`;

/** People applying to join (/apply). HR writes the text of a rejection; the rest is here. */
function applicationMessage(row, code) {
  const { kind, first_name: known, round_name: round, department_name: team } = row;
  const child = known;
  const hi = known === 'Your child' ? 'Hello,' : `Hi ${known},`;
  const page = `${PORTAL_URL}/apply`;
  const sign = 'Open your application page and sign in with the Google account you applied with.';
  const m = {
    received: { subject: 'We have your application to Project Kitab', lines: [hi, `Thank you for applying to join our ${team} team (${round}). Our HR team will read it and write to you either way.`, 'You can see where it is, or withdraw it, on your application page.'], button: 'See my application', link: page },
    parent: { subject: `Can ${child} join Project Kitab?`, lines: ['Hello,', `${child} applied to join our ${team} team and gave us this address as their parent’s or guardian’s.`, 'Project Kitab helps children read. Our teams are volunteers who meet and work online.', `Because ${child} is under 18, nobody reads the application until you agree. The link explains what would happen and what we keep. You can say yes or no there. It works for 30 days.`], button: 'Read and answer', link: `${page}/parent#${code}`,
      small: 'If you don’t know this person, ignore this email. We won’t treat it as a yes. Please don’t forward it: anyone with the link can answer.' },
    choose_time: { subject: 'Choose a time for your Project Kitab interview', lines: [hi, `We liked your application for the ${team} team and would like to talk to you. The interview is online.`, `Choose a time that suits you. ${sign}`], button: 'Choose a time', link: page },
    choose_again: { subject: 'Please choose another interview time', lines: [hi, `Your interview for the ${team} team needs a new time. We’re sorry for the trouble if the change came from us.`, `Choose another time that suits you. ${sign}`], button: 'Choose a time', link: page },
    booked: { subject: 'Your Project Kitab interview is booked', lines: [hi, `Your interview for the ${team} team is on ${row.starts_at && at(row.starts_at)}, for about ${row.minutes} minutes.`, 'Join with the button below at that time. You can change the time on your application page until 12 hours before.'], button: 'Join the interview', link: row.link, more: page },
    rejected: { subject: 'Your application to Project Kitab', lines: String(row.body ?? '').split(/\n{2,}/) }
  }[kind === 'parent_reminder' ? 'parent' : kind];
  const subject = kind === 'parent_reminder' ? `Reminder: can ${child} join Project Kitab?` : m.subject;
  const end = kind === 'rejected' ? [] : ['Project Kitab'];
  const text = [...m.lines, ...(m.link ? [`${m.button}: ${m.link}`] : []), ...(m.more ? [`Your application page: ${m.more}`] : []), ...(m.small ? [m.small] : []), ...end].join('\n\n');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#071721;max-width:520px">
${m.lines.map((l) => `<p>${escape(l).replace(/\n/g, '<br>')}</p>`).join('\n')}
${m.link ? `<p><a href="${escape(m.link)}" style="display:inline-block;background:#f5b800;color:#071721;font-weight:bold;text-decoration:none;padding:12px 20px;border-radius:8px">${escape(m.button)}</a></p>` : ''}
${m.more ? `<p><a href="${escape(m.more)}">Your application page</a></p>` : ''}
${m.small ? `<p style="color:#555">${escape(m.small)}</p>` : ''}
${end.map((l) => `<p>${l}</p>`).join('')}
</div>`;
  return { subject, text, html };
}

const url = new URL(SUPABASE_DB_URL);
url.searchParams.delete('sslmode');
const db = new pg.Client({ connectionString: url.toString(), ssl: LOCAL_TEST ? false : { rejectUnauthorized: false } });
await db.connect();

const counts = { invite: 0, reminder: 0, consent: 0, applicant: 0, failed: 0 };
const refused = (code) => {
  if (code !== 'EAUTH' && code !== '535') return false;
  console.log('::error::Gmail refused the app password. Check GMAIL_USER and GMAIL_APP_PASSWORD.');
  return true;
};
// Only a short code: an SMTP message can quote the address.
const codeOf = (err) => String(err?.responseCode ?? err?.code ?? 'SEND_FAILED').slice(0, 60);
try {
  // A database without this migration yet has no parents to ask.
  const ready = (await db.query("select to_regprocedure('app.consent_emails_due(int)') is not null as ok")).rows[0].ok;
  const parents = ready ? (await db.query('select * from app.consent_emails_due(40)')).rows : [];
  // Nor one without the applicant tracker.
  const tracker = (await db.query("select to_regprocedure('app.application_emails_due(int)') is not null as ok")).rows[0].ok;
  const applicants = tracker ? (await db.query('select * from app.application_emails_due(20)')).rows : [];
  const { rows } = await db.query('select * from app.invite_emails_due(40)');
  console.log(`Due: ${rows.length} (${rows.filter((r) => r.kind === 'invite').length} first emails, ${rows.filter((r) => r.kind === 'reminder').length} reminders). Parents to ask: ${parents.length}. To applicants or their parents: ${applicants.length}.`);
  if (DRY_RUN || rows.length + parents.length + applicants.length === 0) process.exitCode = 0;
  else {
    const mail = LOCAL_TEST ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });
    const from = { name: 'Project Kitab', address: GMAIL_USER || 'portal@example.org' };
    let stop = false;
    // Parents first: a volunteer's days are counting.
    for (const row of parents) {
      const code = (await db.query('select app.consent_email_start($1, $2) as code', [row.volunteer_id, row.kind])).rows[0].code;
      try {
        await mail.sendMail({ from, to: row.email, ...consentMessage(row, code) });
      } catch (err) {
        const why = codeOf(err);
        await db.query('select app.consent_email_done($1, false, $2)', [code, why]);
        counts.failed += 1;
        if (refused(why)) { stop = true; break; }
        continue;
      }
      await db.query('select app.consent_email_done($1, true)', [code]);
      counts.consent += 1;
    }
    for (const row of stop ? [] : applicants) {
      try {
        const code = row.kind.startsWith('parent') ? (await db.query('select app.application_consent_start($1) as code', [row.email_id])).rows[0].code : '';
        await mail.sendMail({ from, to: row.email, ...applicationMessage(row, code) });
      } catch (err) {
        const why = codeOf(err);
        await db.query('select app.application_email_done($1, false, $2)', [row.email_id, why]);
        counts.failed += 1;
        if (refused(why)) { stop = true; break; }
        continue;
      }
      await db.query('select app.application_email_done($1, true)', [row.email_id]);
      counts.applicant += 1;
    }
    for (const row of stop ? [] : rows) {
      try {
        await mail.sendMail({ from, to: row.email, ...message(row) });
        await db.query('select app.record_invite_email($1, $2, true)', [row.invitation_id, row.kind]);
        counts[row.kind] += 1;
      } catch (err) {
        const code = codeOf(err);
        await db.query('select app.record_invite_email($1, $2, false, $3)', [row.invitation_id, row.kind, code]);
        counts.failed += 1;
        if (refused(code)) break;
      }
    }
    mail.close();
  }
} finally {
  await db.end();
}
console.log(`Sent ${counts.invite} first emails and ${counts.reminder} reminders, and asked ${counts.consent} parents; sent ${counts.applicant} about applications; ${counts.failed} failed.`);
if (counts.failed) process.exitCode = 1;
