/**
 * Project Kitab: Member Registry sync (new build).
 *
 * Paste this file into the Apps Script project BOUND to the private Member Registry
 * Google Sheet (Extensions → Apps Script). It PULLS the read-only export from Supabase
 * (api.member_registry_export, migration 1500) and updates the "Master Registry" tab with
 * the same rules as the old MemberRegistry.gs:
 *   - rows are matched by Member ID, then by normalised email; rows are never deleted;
 *   - duplicate rows, ID/email mismatches, rows marked Duplicate/Excluded and rows whose
 *     approval is Pending/Rejected are flagged as Sync Status "Error", never overwritten;
 *   - sync error codes go in Data Quality Notes (old generated codes are cleared first);
 *   - members not yet in the sheet are appended with "Portal Integration" as the source.
 *
 * It never changes anything in the portal. It holds no service key: only a registry token
 * that can call this one export.
 *
 * Script Properties (Project Settings → Script Properties), never in this file:
 *   SUPABASE_URL       https://<project-ref>.supabase.co
 *   SUPABASE_ANON_KEY  the project's public anon key
 *   REGISTRY_TOKEN     from: select app.create_member_registry_token('Master Registry sheet');
 *
 * Run syncMemberRegistry once by hand (to grant permissions), then installHourlySync.
 */

var PK_REGISTRY = {
  WORKSHEET_NAME: 'Master Registry',
  HEADER_ROW: 5,
  FIRST_DATA_ROW: 6,
  SCHEMA_VERSION: '2.0',
  HEADERS: {
    MEMBER_ID: 'Member ID (Firestore — system-managed)',
    FULL_NAME: 'Full Name',
    EMAIL_SOURCE: 'Email (as supplied)',
    EMAIL_NORMALISED: 'Email (normalized for matching)',
    DEPARTMENT: 'Department',
    DESIGNATION: 'Designation (source, trimmed)',
    DATE_JOINED: 'Date Joined (normalized)',
    MEMBER_TYPE: 'Membership Type (system-managed)',
    REVIEW_STATUS: 'Registry Review Status',
    APPROVAL_STATUS: 'Approval Status',
    PORTAL_STATUS: 'Portal Account Status',
    FIREBASE_UID: 'Firebase UID (system-managed)',
    SYNC_STATUS: 'Sync Status',
    LAST_SYNCED: 'Last Synced At (system-managed)',
    SOURCE_SHEET: 'Source Sheet',
    SOURCE_ROW: 'Source Row',
    QUALITY_NOTES: 'Data Quality Notes',
    DEPARTMENT_IDS: 'Department IDs (Firestore — system-managed)',
    PRIMARY_DEPARTMENT_ID: 'Primary Department ID (Firestore — system-managed)',
    TIER: 'Tier (Firestore — system-managed)',
    INVITATION_EXPIRES: 'Invitation Expires At (system-managed)',
    SCHEMA_VERSION: 'Registry Schema Version (system-managed)'
  },
  // Renamed headers are accepted too, so the sheet can drop the "Firestore/Firebase" wording later.
  ALIASES: {
    'Member ID (system-managed)': 'Member ID (Firestore — system-managed)',
    'Portal Account Linked (system-managed)': 'Firebase UID (system-managed)',
    'Department IDs (system-managed)': 'Department IDs (Firestore — system-managed)',
    'Primary Department ID (system-managed)': 'Primary Department ID (Firestore — system-managed)',
    'Tier (system-managed)': 'Tier (Firestore — system-managed)'
  },
  GENERATED_CODES: [
    'LINKED_IDENTITY_ACCESS_MISMATCH', 'ACTIVE_MEMBER_MISSING_UID', 'INVITATION_RECORD_MISSING',
    'DUPLICATE_FIRESTORE_EMAIL', 'DUPLICATE_FIRESTORE_INVITATION', 'REGISTRY_DUPLICATE_SHEET_ROWS',
    'REGISTRY_MEMBER_EMAIL_MISMATCH', 'REGISTRY_MEMBER_ID_MISMATCH', 'REGISTRY_ROW_REQUIRES_REVIEW',
    'REGISTRY_APPROVAL_CONFLICT'
  ]
};

/** Adds a menu so the sheet's owners can run a sync by hand. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Project Kitab')
    .addItem('Sync Member Registry now', 'syncMemberRegistryFromMenu')
    .addToUi();
}

function syncMemberRegistryFromMenu() {
  var stats = syncMemberRegistry();
  SpreadsheetApp.getUi().alert('Member Registry sync', registrySummary_(stats), SpreadsheetApp.getUi().ButtonSet.OK);
}

/** Creates one hourly trigger for syncMemberRegistry (removes any older copy first). */
function installHourlySync() {
  removeSyncTriggers();
  ScriptApp.newTrigger('syncMemberRegistry').timeBased().everyHours(1).create();
  return 'Hourly Member Registry sync installed.';
}

function removeSyncTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncMemberRegistry') ScriptApp.deleteTrigger(t);
  });
}

/** Main entry point: pull the export and reconcile the "Master Registry" tab. */
function syncMemberRegistry() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('REGISTRY_SYNC_BUSY');
  try {
    var exported = registryFetchExport_();
    var context = registryReadContext_();
    var stats = { startedAt: new Date().toISOString(), portalMembers: exported.members.length,
                  matchedAndSynced: 0, appended: 0, conflicts: 0, unmatchedSheetRows: 0 };
    var now = new Date().toISOString();
    var touched = {};
    var appendedRows = [];

    // Emails that appear on more than one portal record cannot be matched safely.
    var emailCount = {};
    exported.members.forEach(function (m) { emailCount[m.email] = (emailCount[m.email] || 0) + 1; });

    exported.members.forEach(function (member) {
      var code;
      try {
        if (!member.memberId || !member.email) throw new Error('REGISTRY_MEMBER_IDENTITY_INCOMPLETE');
        if (emailCount[member.email] > 1) throw new Error('DUPLICATE_FIRESTORE_EMAIL');
        var target = registryFindRow_(context, member);
        var values = target ? target.values : registryBlankRow_(context);
        code = registryApplyMember_(context, values, member, now, !target);
        if (target) { touched[target.rowNumber] = true; } else { appendedRows.push(values); stats.appended += 1; }
        if (code) stats.conflicts += 1; else stats.matchedAndSynced += 1;
      } catch (err) {
        registryMarkConflict_(context, member, registrySafeCode_(err), touched);
        stats.conflicts += 1;
      }
    });

    context.records.forEach(function (r) { if (r.email && !touched[r.rowNumber]) stats.unmatchedSheetRows += 1; });
    registryWrite_(context, appendedRows);
    stats.completedAt = new Date().toISOString();
    stats.message = 'Read only: no portal invitations, identities, permissions or member records were changed.';
    console.log(JSON.stringify(stats));
    return stats;
  } finally {
    lock.releaseLock();
  }
}

// --------------------------------------------------------------------------- export

function registryFetchExport_() {
  var props = PropertiesService.getScriptProperties();
  var url = String(props.getProperty('SUPABASE_URL') || '').replace(/\/+$/, '');
  var anonKey = props.getProperty('SUPABASE_ANON_KEY');
  var token = props.getProperty('REGISTRY_TOKEN');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !anonKey || !token) throw new Error('REGISTRY_NOT_CONFIGURED');
  var response = UrlFetchApp.fetch(url + '/rest/v1/rpc/member_registry_export', {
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
    throw new Error(/^[A-Z_]+$/.test(message) ? message : 'REGISTRY_EXPORT_FAILED_' + response.getResponseCode());
  }
  var data = JSON.parse(body);
  if (!data || data.ok !== true || !Array.isArray(data.members)) throw new Error('REGISTRY_EXPORT_INVALID');
  return data;
}

// --------------------------------------------------------------------------- sheet

function registryReadContext_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PK_REGISTRY.WORKSHEET_NAME);
  if (!sheet) throw new Error('REGISTRY_WORKSHEET_NOT_FOUND');
  var lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) throw new Error('REGISTRY_SCHEMA_MISMATCH');
  var headers = sheet.getRange(PK_REGISTRY.HEADER_ROW, 1, 1, lastColumn).getDisplayValues()[0];
  var columns = {};
  headers.forEach(function (h, i) {
    var name = String(h || '').trim();
    if (!name) return;
    columns[PK_REGISTRY.ALIASES[name] || name] = i + 1;
  });
  var H = PK_REGISTRY.HEADERS;
  var required = [H.MEMBER_ID, H.FULL_NAME, H.EMAIL_SOURCE, H.EMAIL_NORMALISED, H.MEMBER_TYPE, H.REVIEW_STATUS,
                  H.APPROVAL_STATUS, H.PORTAL_STATUS, H.FIREBASE_UID, H.SYNC_STATUS, H.LAST_SYNCED, H.QUALITY_NOTES,
                  H.DEPARTMENT_IDS, H.PRIMARY_DEPARTMENT_ID, H.TIER, H.INVITATION_EXPIRES, H.SCHEMA_VERSION];
  var missing = required.filter(function (h) { return !columns[h]; });
  if (missing.length) throw new Error('REGISTRY_SCHEMA_MISMATCH: missing ' + missing.join(', '));

  var lastRow = sheet.getLastRow();
  var count = Math.max(0, lastRow - PK_REGISTRY.FIRST_DATA_ROW + 1);
  var rows = count ? sheet.getRange(PK_REGISTRY.FIRST_DATA_ROW, 1, count, lastColumn).getValues() : [];
  var context = { sheet: sheet, columns: columns, lastColumn: lastColumn, rows: rows, records: [] };
  rows.forEach(function (values, i) {
    var email = String(registryCell_(context, values, H.EMAIL_NORMALISED) || registryCell_(context, values, H.EMAIL_SOURCE) || '')
      .trim().toLowerCase();
    context.records.push({ rowNumber: PK_REGISTRY.FIRST_DATA_ROW + i, values: values, email: email });
  });
  return context;
}

function registryFindRow_(context, member) {
  var H = PK_REGISTRY.HEADERS;
  var idRows = context.records.filter(function (r) { return String(registryCell_(context, r.values, H.MEMBER_ID)).trim() === member.memberId; });
  var emailRows = context.records.filter(function (r) { return r.email === member.email; });
  if (idRows.length > 1 || emailRows.length > 1) throw new Error('REGISTRY_DUPLICATE_SHEET_ROWS');
  if (idRows.length && idRows[0].email && idRows[0].email !== member.email) throw new Error('REGISTRY_MEMBER_EMAIL_MISMATCH');
  var emailRowId = emailRows.length ? String(registryCell_(context, emailRows[0].values, H.MEMBER_ID)).trim() : '';
  if (emailRowId && emailRowId !== member.memberId) throw new Error('REGISTRY_MEMBER_ID_MISMATCH');
  var target = idRows[0] || emailRows[0] || null;
  if (target) {
    var review = String(registryCell_(context, target.values, H.REVIEW_STATUS) || '');
    var approval = String(registryCell_(context, target.values, H.APPROVAL_STATUS) || '');
    if (review === 'Duplicate' || review === 'Excluded') throw new Error('REGISTRY_ROW_REQUIRES_REVIEW');
    if (approval === 'Pending' || approval === 'Rejected') throw new Error('REGISTRY_APPROVAL_CONFLICT');
  }
  return target;
}

/** Fills one row's values in place; returns the member's sync error code or ''. */
function registryApplyMember_(context, values, member, now, appended) {
  var H = PK_REGISTRY.HEADERS;
  var set = function (header, value) {
    var col = context.columns[header];
    if (col) values[col - 1] = value === undefined || value === null ? '' : value;
  };
  var syncError = member.syncError || '';
  set(H.MEMBER_ID, member.memberId);
  set(H.FULL_NAME, member.fullName || '');
  set(H.EMAIL_SOURCE, String(registryCell_(context, values, H.EMAIL_SOURCE) || '') || member.email);
  set(H.EMAIL_NORMALISED, member.email);
  if (member.primaryDepartmentName) set(H.DEPARTMENT, member.primaryDepartmentName);
  set(H.MEMBER_TYPE, member.memberType || '');
  set(H.REVIEW_STATUS, 'Verified');
  set(H.APPROVAL_STATUS, 'Approved');
  set(H.PORTAL_STATUS, registryPortalStatus_(member.status));
  set(H.FIREBASE_UID, member.linked ? 'Linked' : '');   // the new build never exports raw sign-in IDs
  set(H.SYNC_STATUS, syncError ? 'Error' : 'Synced');
  set(H.LAST_SYNCED, now);
  set(H.DEPARTMENT_IDS, (member.departmentIds || []).join(', '));
  set(H.PRIMARY_DEPARTMENT_ID, member.primaryDepartmentId || '');
  set(H.TIER, member.tier || '');
  set(H.INVITATION_EXPIRES, member.invitationExpiresAt || '');
  set(H.SCHEMA_VERSION, PK_REGISTRY.SCHEMA_VERSION);
  if (member.joinedAt && !registryCell_(context, values, H.DATE_JOINED)) set(H.DATE_JOINED, String(member.joinedAt).slice(0, 10));
  var notes = registryRemoveGeneratedNotes_(registryCell_(context, values, H.QUALITY_NOTES));
  set(H.QUALITY_NOTES, syncError ? registryAppendNote_(notes, syncError) : notes);
  if (appended) {
    set(H.SOURCE_SHEET, 'Portal Integration');
    set(H.DESIGNATION, member.memberType === 'regular_member' ? 'Member' : 'Appointed role');
  }
  return syncError;
}

/** Flags every sheet row that belongs to a member who could not be synced. */
function registryMarkConflict_(context, member, code, touched) {
  var H = PK_REGISTRY.HEADERS;
  context.records.forEach(function (r) {
    var rowId = String(registryCell_(context, r.values, H.MEMBER_ID) || '').trim();
    if (!((member.email && r.email === member.email) || (member.memberId && rowId === member.memberId))) return;
    r.values[context.columns[H.SYNC_STATUS] - 1] = 'Error';
    var notesCol = context.columns[H.QUALITY_NOTES];
    r.values[notesCol - 1] = registryAppendNote_(String(r.values[notesCol - 1] || ''), code);
    touched[r.rowNumber] = true;
  });
}

/** One write for existing rows, one for appended rows (formatted like the first data row). */
function registryWrite_(context, appendedRows) {
  var sheet = context.sheet;
  if (context.rows.length) {
    sheet.getRange(PK_REGISTRY.FIRST_DATA_ROW, 1, context.rows.length, context.lastColumn).setValues(context.rows);
  }
  if (appendedRows.length) {
    var start = Math.max(PK_REGISTRY.FIRST_DATA_ROW, sheet.getLastRow() + 1);
    var target = sheet.getRange(start, 1, appendedRows.length, context.lastColumn);
    if (start > PK_REGISTRY.FIRST_DATA_ROW) {
      sheet.getRange(PK_REGISTRY.FIRST_DATA_ROW, 1, 1, context.lastColumn).copyTo(target, { formatOnly: true });
    }
    target.setValues(appendedRows);
  }
}

// --------------------------------------------------------------------------- helpers

function registryCell_(context, values, header) {
  var col = context.columns[header];
  return col ? values[col - 1] : '';
}

function registryBlankRow_(context) {
  var row = [];
  for (var i = 0; i < context.lastColumn; i++) row.push('');
  return row;
}

function registryPortalStatus_(status) {
  var map = { active: 'Active', invited: 'Invited', inactive: 'Inactive', suspended: 'Suspended' };
  return map[String(status || '').toLowerCase()] || 'Not assessed';
}

function registryAppendNote_(existing, code) {
  var parts = String(existing || '').split('|').map(function (v) { return v.trim(); }).filter(Boolean);
  if (parts.indexOf(code) < 0) parts.push(code);
  return parts.join(' | ').slice(0, 1000);
}

function registryRemoveGeneratedNotes_(existing) {
  return String(existing || '').split('|').map(function (v) { return v.trim(); })
    .filter(function (v) { return v && PK_REGISTRY.GENERATED_CODES.indexOf(v) < 0; }).join(' | ');
}

function registrySafeCode_(err) {
  var m = String(err && err.message || err || '');
  return /^[A-Z_]+$/.test(m) ? m : 'REGISTRY_SYNC_FAILED';
}

function registrySummary_(s) {
  return 'Portal members: ' + s.portalMembers + '\nSynced: ' + s.matchedAndSynced + '\nAdded to the sheet: ' + s.appended +
    '\nNeeding review (Sync Status "Error"): ' + s.conflicts + '\nSheet rows with no portal member: ' + s.unmatchedSheetRows +
    '\n\n' + s.message;
}
