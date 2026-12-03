/**
 * Project Kitab: Friday digest email (new build, migration 2400).
 *
 * Paste this file into a standalone Apps Script project (script.google.com → New project) on
 * the Google account that should send the digest. Every Friday afternoon it PULLS the issue
 * digest from Supabase (api.friday_digest_mail) and emails it to the board (Executive Council,
 * trustees and founders) and Integrated Operations, as the plan asks: "Friday by 6 pm".
 *
 * Free: it uses the account's own mail quota (100 recipients a day on a personal account).
 * It changes nothing in the portal and holds no service key: only a digest token that can
 * call this one function.
 *
 * Script Properties (Project Settings → Script Properties), never in this file:
 *   SUPABASE_URL       https://<project-ref>.supabase.co
 *   SUPABASE_ANON_KEY  the project's public anon key
 *   DIGEST_TOKEN       from: select app.create_digest_token('Friday digest script');
 *   PORTAL_URL         optional, e.g. https://kitab-portal.projectkitabdev.workers.dev
 *
 * Set the project's time zone to Asia/Kolkata (Project Settings), run sendFridayDigest once
 * by hand to grant permissions and check the email, then run installFridayTrigger.
 */

var PK_DIGEST = {
  LEVELS: { department: 'Department head', operations: 'IO Manager', io_director: 'IO Director', board: 'The board' },
  CATEGORIES: { operations: 'Day-to-day', people: 'People', money: 'Money', legal: 'Legal or registration', reputation_safety: 'Reputation or safety' }
};

/** Weekly trigger: Fridays between 5 and 6 pm in the project's time zone. */
function installFridayTrigger() {
  removeDigestTriggers();
  ScriptApp.newTrigger('sendFridayDigest').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(17).create();
  return 'Friday digest scheduled for Fridays, 5 to 6 pm.';
}

function removeDigestTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendFridayDigest') ScriptApp.deleteTrigger(t);
  });
}

/** Main entry point: pull the digest and send one email to every recipient. */
function sendFridayDigest() {
  var data = fetchDigest_();
  var recipients = data.recipients || [];
  if (!recipients.length) throw new Error('DIGEST_HAS_NO_RECIPIENTS');
  var d = data.digest;
  var weekEnd = new Date(d.weekEnd);
  var subject = 'Project Kitab · Friday digest · ' + Utilities.formatDate(weekEnd, Session.getScriptTimeZone(), 'd MMM yyyy');
  MailApp.sendEmail({
    to: recipients.join(','),
    subject: subject,
    body: plainText_(d),
    htmlBody: html_(d),
    name: 'Project Kitab Portal'
  });
  return 'Sent to ' + recipients.length + ' recipient(s).';
}

function fetchDigest_() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('SUPABASE_URL');
  var anonKey = props.getProperty('SUPABASE_ANON_KEY');
  var token = props.getProperty('DIGEST_TOKEN');
  if (!url || !anonKey || !token) throw new Error('DIGEST_SCRIPT_PROPERTIES_MISSING');
  var response = UrlFetchApp.fetch(url.replace(/\/+$/, '') + '/rest/v1/rpc/friday_digest_mail', {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey, 'Content-Profile': 'api', 'Accept-Profile': 'api' },
    payload: JSON.stringify({ p_token: token }),
    muteHttpExceptions: true
  });
  var body = response.getContentText();
  if (response.getResponseCode() !== 200) {
    var message = '';
    try { message = JSON.parse(body).message || ''; } catch (e) { /* not JSON */ }
    throw new Error(/^[A-Z_]+$/.test(message) ? message : 'DIGEST_FETCH_FAILED_' + response.getResponseCode());
  }
  return JSON.parse(body);
}

function line_(x) {
  var parts = [x.title, x.departmentName];
  if (x.category) parts.push(PK_DIGEST.CATEGORIES[x.category] || x.category);
  if (x.level) parts.push(PK_DIGEST.LEVELS[x.level] || x.level);
  if (x.outcome) parts.push(x.outcome);
  if (x.overdue) parts.push('OVERDUE');
  return parts.join(' · ');
}

function summary_(d) {
  return d.raised + ' raised this week, ' + d.respondedIn24h + ' answered within 24 hours, ' +
    d.unauthorised + ' unauthorised escalation' + (Number(d.unauthorised) === 1 ? '' : 's') + '.';
}

function plainText_(d) {
  var portal = PropertiesService.getScriptProperties().getProperty('PORTAL_URL');
  var out = ['Friday digest', summary_(d), ''];
  [['Decisions needed', d.decisionsNeeded], ['Settled this week', d.settled], ['Still open', d.open]].forEach(function (s) {
    out.push(s[0] + ' (' + s[1].length + ')');
    if (!s[1].length) out.push('  None.');
    s[1].forEach(function (x) { out.push('  - ' + line_(x)); });
    out.push('');
  });
  if (portal) out.push('Open the Issues page: ' + portal.replace(/\/+$/, '') + '/issues');
  return out.join('\n');
}

function html_(d) {
  var portal = PropertiesService.getScriptProperties().getProperty('PORTAL_URL');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#10202b;max-width:640px">' +
    '<h1 style="font-size:22px;margin:0 0 8px">Friday digest</h1><p style="margin:0 0 16px">' + esc(summary_(d)) + '</p>';
  [['Decisions needed', d.decisionsNeeded], ['Settled this week', d.settled], ['Still open', d.open]].forEach(function (s) {
    html += '<h2 style="font-size:17px;margin:20px 0 6px">' + esc(s[0]) + ' (' + s[1].length + ')</h2>';
    html += s[1].length ? '<ul style="margin:0;padding-left:20px">' + s[1].map(function (x) { return '<li>' + esc(line_(x)) + '</li>'; }).join('') + '</ul>'
                        : '<p style="margin:0;color:#4a5b66">None.</p>';
  });
  if (portal) html += '<p style="margin:24px 0 0"><a href="' + esc(portal.replace(/\/+$/, '') + '/issues') + '">Open the Issues page</a></p>';
  return html + '</div>';
}
