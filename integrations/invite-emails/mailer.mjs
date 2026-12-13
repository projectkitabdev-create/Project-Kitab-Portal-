// Invite and reminder emails for the Project Kitab portal (migration 20261213007300).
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

const PORTAL_URL = process.env.PORTAL_URL || 'https://kitab-portal.projectkitabdev.workers.dev';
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

const url = new URL(SUPABASE_DB_URL);
url.searchParams.delete('sslmode');
const db = new pg.Client({ connectionString: url.toString(), ssl: LOCAL_TEST ? false : { rejectUnauthorized: false } });
await db.connect();

const counts = { invite: 0, reminder: 0, failed: 0 };
try {
  const { rows } = await db.query('select * from app.invite_emails_due(40)');
  console.log(`Due: ${rows.length} (${rows.filter((r) => r.kind === 'invite').length} first emails, ${rows.filter((r) => r.kind === 'reminder').length} reminders).`);
  if (DRY_RUN || rows.length === 0) process.exitCode = 0;
  else {
    const mail = LOCAL_TEST ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });
    for (const row of rows) {
      try {
        await mail.sendMail({ from: { name: 'Project Kitab', address: GMAIL_USER || 'portal@example.org' }, to: row.email, ...message(row) });
        await db.query('select app.record_invite_email($1, $2, true)', [row.invitation_id, row.kind]);
        counts[row.kind] += 1;
      } catch (err) {
        // Only a short code: an SMTP message can quote the address.
        const code = String(err?.responseCode ?? err?.code ?? 'SEND_FAILED').slice(0, 60);
        await db.query('select app.record_invite_email($1, $2, false, $3)', [row.invitation_id, row.kind, code]);
        counts.failed += 1;
        if (code === 'EAUTH' || code === '535') { console.log('::error::Gmail refused the app password. Check GMAIL_USER and GMAIL_APP_PASSWORD.'); break; }
      }
    }
    mail.close();
  }
} finally {
  await db.end();
}
console.log(`Sent ${counts.invite} first emails and ${counts.reminder} reminders; ${counts.failed} failed.`);
if (counts.failed) process.exitCode = 1;
