/**
 * Server functions raise stable CODES (e.g. WORK_SUBMISSION_EMPTY). This maps them to
 * plain-language messages. A code is never shown on screen: one without its own message
 * gets a plain sentence chosen from its kind (see describe), and the code itself only goes
 * to the browser console for whoever is debugging.
 */
const MESSAGES: Record<string, string> = {
  NOT_SIGNED_IN: 'Your sign-in has ended. Please sign in again.',
  NOT_AN_ACTIVE_MEMBER: 'Your account is not an active Project Kitab membership.',
  NOT_PROVISIONED: 'This Google account is not linked to a Project Kitab membership yet.',
  GOOGLE_VERIFIED_EMAIL_REQUIRED: 'Please sign in with a verified Google account.',
  INVITATION_PROFILE_INVALID: 'Your invitation could not be linked. Ask HR to issue a new one.',
  INVITATION_DEPARTMENT_UNAVAILABLE: 'A department in your invitation is no longer active. Ask HR to update it.',
  NOTIFICATION_NOT_FOUND: 'That notification is no longer available.',
  WORK_DETAIL_REQUIRED: 'Fill in every field this department’s workflow asks for.',
  WORK_DETAIL_OPTION_INVALID: 'Choose one of the listed options.',
  WORK_DETAIL_DATE_INVALID: 'Enter a real date.',
  WORK_DETAIL_TOO_LONG: 'Keep each field under 200 characters.',
  WORK_DETAIL_UNKNOWN: 'This task has a field its workflow doesn’t use. Reload and try again.',
  WORK_DETAILS_INVALID: 'The task fields could not be read. Reload and try again.',
  WORKFLOW_TEMPLATE_NOT_FOUND: 'That workflow no longer exists. Reload the page.',
  WORK_STAGE_INVALID: 'That stage isn’t part of this task’s workflow. Reload the page.',
  WORK_STAGE_NOT_MOVABLE: 'This task is with a reviewer or finished, so its stage can’t change.',
  WORK_HAS_NO_WORKFLOW: 'This older task has no stages. Start and submit it as usual.',
  DEPARTMENT_ACTION_NOT_AUTHORISED: 'Only this department’s leaders can do that.',
  DRIVE_NOT_FOUND: 'That drive no longer exists. Reload the page.',
  DRIVE_ACTION_NOT_AUTHORISED: 'Only the drive’s POC and its department’s leaders can do that.',
  DRIVE_KIND_INVALID: 'Choose Drive or Event.',
  DRIVE_TITLE_REQUIRED: 'Give the drive a title (3 to 120 characters).',
  DRIVE_LOCATION_REQUIRED: 'Add the location (3 to 200 characters).',
  DRIVE_DETAILS_TOO_LONG: 'Keep the details under 2,000 characters.',
  DRIVE_TIME_REQUIRED: 'Choose a date, a start time and an end time.',
  DRIVE_MUST_BE_IN_FUTURE: 'The drive has to start in the future.',
  DRIVE_TIMES_INVALID: 'The end has to be after the start, on the same day, and within 12 hours.',
  DRIVE_CAPACITY_INVALID: 'Places must be between 1 and 500, or empty for no limit.',
  DRIVE_POC_INVALID: 'Choose an active member as the POC.',
  DRIVE_NOT_OPEN: 'This drive is already closed or cancelled.',
  DRIVE_HAS_ATTENDANCE: 'Attendance has been recorded, so this drive can’t be cancelled. Close it instead.',
  DRIVE_CANCEL_REASON_REQUIRED: 'Give a reason of at least 10 characters.',
  DRIVE_RSVP_NOT_AUTHORISED: 'Your membership can’t sign up for drives.',
  DRIVE_ALREADY_ENDED: 'This drive has already ended.',
  DRIVE_FULL: 'This drive is full.',
  DRIVE_RSVP_NOT_FOUND: 'You haven’t said you’re going to this drive.',
  DRIVE_ALREADY_STARTED: 'The drive has started. Tell the POC directly.',
  DRIVE_ALREADY_ATTENDED: 'You’re already marked as arrived.',
  DRIVE_CONFIRM_NOT_OPEN: 'Confirmations open 48 hours before the start.',
  DRIVE_LATE_NOTICE_TOO_EARLY: 'You can say you’re running late from 3 hours before the start.',
  DRIVE_LATE_NOTICE_TOO_LATE: 'It’s more than 15 minutes past the start. Tell the POC directly.',
  DRIVE_FEEDBACK_ATTENDEES_ONLY: 'Only people who came can send feedback.',
  DRIVE_NOT_FINISHED: 'The drive hasn’t ended yet.',
  DRIVE_FEEDBACK_RATING_INVALID: 'Choose a rating from 1 to 5.',
  DRIVE_FEEDBACK_ALREADY_SENT: 'You’ve already sent feedback for this drive.',
  DRIVE_FEEDBACK_TOO_LONG: 'Keep each answer under 1,000 characters.',
  DRIVE_NOT_BRIEFED: 'Mark the briefing done first. No briefing, no drive.',
  DRIVE_NOT_STARTED: 'Attendance opens 2 hours before the start.',
  DRIVE_ATTENDANCE_TIME_INVALID: 'Check the times: arrival near the drive, leaving after arrival, nothing in the future.',
  DRIVE_ATTENDANCE_NOT_FOUND: 'That attendance was already removed.',
  DRIVE_ATTENDANCE_OPEN: 'Everyone who arrived needs a leaving time before you close.',
  DRIVE_PHOTO_URL_INVALID: 'Use a full link that starts with https://.',
  ACTIVITY_FLAGS_NOT_AUTHORISED: 'Only HR, Integrated Operations and the person’s department leaders can do that.',
  MEMBER_NOT_FOUND: 'That member isn’t active any more. Reload the page.',
  NO_SHOW_LIST_NOT_AUTHORISED: 'You can’t change the no-show list for this person.',
  NO_SHOW_REASON_REQUIRED: 'Give a reason of at least 10 characters.',
  NO_SHOW_ALREADY_LISTED: 'They’re already on the no-show list. Reload the page.',
  NO_SHOW_NOT_LISTED: 'They’re not on the no-show list any more. Reload the page.',
  ISSUE_NOT_FOUND: 'That issue isn’t available to you. Reload the page.',
  ISSUE_DEPARTMENT_INVALID: 'Choose an active department.',
  ISSUE_RAISE_NOT_AUTHORISED: 'Department heads raise issues for their own department; Integrated Operations, HR and the board for any.',
  ISSUE_CATEGORY_INVALID: 'Choose what kind of issue it is.',
  ISSUE_NOT_FOR_BOARD: 'Only money, legal and safety issues go straight to the board. Raise it with the department head.',
  ISSUE_TITLE_REQUIRED: 'Give the issue a title (5 to 120 characters).',
  ISSUE_DETAILS_REQUIRED: 'Say what happened (at least 10 characters).',
  ISSUE_ALREADY_SETTLED: 'This issue is already settled.',
  ISSUE_NOT_YOUR_LEVEL: 'This issue is with another level of the ladder now. Reload the page.',
  ISSUE_NOTE_REQUIRED: 'Write a note first. Sending one back needs at least 10 characters.',
  ISSUE_ALREADY_AT_BOARD: 'The board is the top of the ladder.',
  ISSUE_RECOMMENDATION_REQUIRED: 'Send it up with a recommendation of at least 10 characters.',
  ISSUE_NOT_AT_BOARD: 'Only issues at the board are tagged.',
  ISSUE_TAG_INVALID: 'Choose board business or not board business.',
  ISSUE_ALREADY_TAGGED: 'The board has already tagged this issue.',
  ISSUE_TAG_FIRST: 'Say whether it’s board business before settling it.',
  ISSUE_OUTCOME_REQUIRED: 'Say how it was settled (at least 10 characters).',
  ISSUE_DIGEST_NOT_AUTHORISED: 'Only Integrated Operations and the board see the Friday digest.',
  LEAVE_KIND_INVALID: 'Choose a kind of leave.',
  LEAVE_DATES_INVALID: 'Choose an end date on or after the start date.',
  LEAVE_TOO_LONG: 'Leave can be up to 90 days at a time. Ask HR about anything longer.',
  LEAVE_TOO_FAR_BACK: 'Leave can start up to 14 days ago at the earliest.',
  LEAVE_REASON_REQUIRED: 'Give a reason of at least 10 characters.',
  LEAVE_OVERLAPS: 'You already have leave asked for or approved on some of these days.',
  LEAVE_DECIDE_NOT_AUTHORISED: 'Only HR approves or declines leave.',
  LEAVE_NOT_FOUND: 'That leave isn’t available to you. Reload the page.',
  LEAVE_OWN_DECISION: 'Another HR member decides your own leave.',
  LEAVE_NOT_PENDING: 'That leave has already been decided. Reload the page.',
  LEAVE_DECISION_INVALID: 'Approve or decline the leave.',
  LEAVE_DECLINE_REASON_REQUIRED: 'Say why it is declined (at least 5 characters).',
  LEAVE_NOTE_TOO_LONG: 'Keep the note under 1000 characters.',
  LEAVE_NOT_WITHDRAWABLE: 'Only leave that has not started yet can be withdrawn.',
  COMPLAINT_CATEGORY_INVALID: 'Choose what the complaint is about.',
  COMPLAINT_TITLE_REQUIRED: 'Give a title of 5 to 120 characters.',
  COMPLAINT_DETAILS_REQUIRED: 'Say what happened in at least 20 characters.',
  COMPLAINT_AGAINST_SELF: 'A complaint cannot name the person filing it.',
  COMPLAINT_MEMBER_INVALID: 'Choose a member from the list, or no one in particular.',
  COMPLAINT_NOT_FOUND: 'That complaint isn’t available to you. Reload the page.',
  COMPLAINT_NOT_OPEN: 'A review has already started. Reload the page.',
  COMPLAINT_CLOSED: 'That complaint is closed.',
  COMPLAINT_NOTE_REQUIRED: 'Write a note of at least 2 characters.',
  COMPLAINT_OUTCOME_REQUIRED: 'Write the outcome in at least 10 characters. The person who filed it reads it.',
  RECORD_NOT_FOUND: 'No record with that reference is open to you. Check the reference and try again.',
  REQUEST_NOT_FOUND: 'That request isn’t available to you. Reload the page.',
  REQUEST_FROM_NOT_YOUR_DEPARTMENT: 'Send requests from a department you belong to.',
  REQUEST_DEPARTMENT_INVALID: 'Choose another active department to send it to.',
  REQUEST_KIND_INVALID: 'Choose what you need.',
  REQUEST_TITLE_REQUIRED: 'Give the request a title (5 to 120 characters).',
  REQUEST_BRIEF_REQUIRED: 'Write a brief of at least 20 characters.',
  REQUEST_NEEDED_BY_INVALID: 'Choose a needed-by date from today on.',
  REQUEST_LINK_INVALID: 'Use a full link that starts with https://.',
  REQUEST_RECEIVING_HEADS_ONLY: 'Only the receiving department’s heads can do that.',
  REQUEST_NOT_WAITING: 'This request isn’t waiting for a reply any more. Reload the page.',
  REQUEST_OWNER_INVALID: 'Choose an owner from the receiving department.',
  REQUEST_NOTE_TOO_LONG: 'Keep the note under 1,000 characters.',
  REQUEST_RETURN_REASON_REQUIRED: 'Say what’s missing (at least 10 characters).',
  REQUEST_REQUESTER_ONLY: 'Only the person who sent it, or a head of their department, can do that.',
  REQUEST_NOT_RETURNED: 'Only a request that was sent back can be sent again.',
  REQUEST_OWNER_ONLY: 'Only the owner or the receiving department’s heads can mark it delivered.',
  REQUEST_NOT_ACCEPTED: 'Only an accepted request can be marked delivered.',
  REQUEST_DELIVERY_NOTE_REQUIRED: 'Say what you delivered (at least 5 characters).',
  REQUEST_ALREADY_CLOSED: 'This request is already delivered or withdrawn.',
  REQUEST_WITHDRAW_REASON_REQUIRED: 'Give a reason of at least 5 characters.',
  WORKFLOW_NOT_AUTHORISED: 'Only the department’s managers and directors, or the board, can do that.',
  WORKFLOW_NAME_REQUIRED: 'Give the workflow a name of 3 to 60 characters.',
  WORKFLOW_NAME_TAKEN: 'A workflow with that name already exists or is waiting for approval. Choose another name.',
  WORKFLOW_DESCRIPTION_REQUIRED: 'Say what the workflow is for (at least 10 characters).',
  WORKFLOW_SUBMIT_NOTE_INVALID: 'Keep the submitting note under 300 characters.',
  WORKFLOW_STAGES_INVALID: 'A workflow needs 2 to 8 stages.',
  WORKFLOW_STAGE_LABEL_INVALID: 'Each stage needs a name of 2 to 40 characters.',
  WORKFLOW_STAGE_HINT_INVALID: 'Keep each stage hint under 200 characters.',
  WORKFLOW_STAGE_DUPLICATE: 'Two stages have the same name. Give each its own.',
  WORKFLOW_FIELDS_INVALID: 'A workflow can ask for up to 8 task details.',
  WORKFLOW_FIELD_LABEL_INVALID: 'Each task detail needs a name of 2 to 40 characters.',
  WORKFLOW_FIELD_DUPLICATE: 'Two task details have the same name. Give each its own.',
  WORKFLOW_FIELD_TYPE_INVALID: 'Choose text, a choice from a list, or a date.',
  WORKFLOW_FIELD_HINT_INVALID: 'Keep each detail hint under 120 characters.',
  WORKFLOW_FIELD_OPTIONS_INVALID: 'A choice needs 2 to 10 options, one per line, each under 40 characters.',
  WORKFLOW_PROPOSAL_NOT_FOUND: 'That proposal isn’t available to you. Reload the page.',
  WORKFLOW_SIDE_INVALID: 'Approve for HR or for Integrated Operations.',
  WORKFLOW_APPROVAL_NOT_AUTHORISED: 'Only Human Resources and Integrated Operations approve workflows.',
  WORKFLOW_NOT_PENDING: 'This proposal isn’t waiting for approval any more. Reload the page.',
  WORKFLOW_OWN_PROPOSAL: 'You proposed it, so someone else has to approve it.',
  WORKFLOW_ALREADY_APPROVED: 'That side has already approved it.',
  WORKFLOW_SECOND_APPROVER_NEEDED: 'You approved the other side, so a different person has to approve this one.',
  WORKFLOW_NOTE_INVALID: 'Keep the note under 500 characters.',
  WORKFLOW_REASON_REQUIRED: 'Give a reason of at least 10 characters.',
  WORKFLOW_NOT_OPEN: 'This proposal is already approved or withdrawn.',
  VOLUNTEERING_PROGRAMME_NOT_INITIALISED: 'HR hasn’t launched the Volunteering Hours Programme yet, so hours can’t be added.',
  VOLUNTEERING_PRE_LAUNCH_USE_LEGACY: 'This drive was before the hours programme launched. Hours from it go through a legacy claim.',
  CARD_STYLE_INVALID: 'Choose Sun halo or Torn sheet.',
  PHOTO_TYPE_INVALID: 'Choose a JPG, PNG or WebP photo.',
  PHOTO_UNREADABLE: 'That photo couldn’t be opened. Try another one.',
  PHOTO_TOO_LARGE: 'That photo is still over 2 MB after shrinking it. Try another one.',
  PHOTO_UPLOAD_FAILED: 'The photo didn’t upload. Check your connection and try again.',
  PHOTO_PATH_INVALID: 'The photo couldn’t be saved. Try again.',
  PHOTO_NOT_UPLOADED: 'The photo didn’t finish uploading. Try again.',
  PHOTO_VISIBILITY_INVALID: 'Choose who can see your photo.',
  PHOTO_NOT_SET: 'Add a photo first.',
  MEMBER_OUT_OF_SCOPE: 'You can only check members you already look after.',
  EXEC_TARGET_MEMBER_UNAVAILABLE: 'That person can’t be given a role right now: their membership isn’t active and they have no open invitation.',
  EXEC_TARGET_MEMBER_CHANGED: 'That person’s membership changed (for example, their invitation was cancelled), so the appointment can’t go ahead.',
  EXEC_SELF_APPOINTMENT_BLOCKED: 'You can’t appoint yourself. Another Council member has to raise it.',
  EXEC_SELF_REVIEW_BLOCKED: 'You raised this or it is about you, so another Council member has to decide it.',
  EXEC_ROLE_NOT_ASSIGNED: 'That person doesn’t hold that role, so there is nothing to remove.',
  EXEC_RETURN_TIER_REQUIRED: 'This is their last appointed role. Choose the tier they go back to.',
  EXEC_DEPARTMENT_SCOPE_REQUIRED: 'Choose at least one department for this role (up to 10).',
  EXEC_DEPARTMENTS_INVALID: 'Choose up to 10 departments.',
  EXEC_DEPARTMENT_UNAVAILABLE: 'One of those departments is archived. Reload the page.',
  EXEC_ROLE_INVALID: 'Choose one of the listed roles.',
  EXEC_POLICY_NOT_CONFIGURED: 'The Council needs an approved governance policy before anything can be voted on.',
  EXEC_APPOINTMENT_NOT_PENDING: 'This request has already been decided or withdrawn. Reload the page.',
  EXEC_MANAGE_NOT_AUTHORISED: 'Only Executive Council members can raise appointments.',
  EXEC_COUNCIL_VOTE_NOT_AUTHORISED: 'Only Executive Council voters can decide this.',
  EXEC_TRUSTEE_SIGNOFF_REQUIRED: 'Only the Managing Trustee can sign this off.',
  EXEC_VOTE_ALREADY_RECORDED: 'You have already voted on this.',
  ADMIN_EMAIL_ALREADY_REGISTERED: 'That Google account already belongs to a member.',
  ADMIN_INVITATION_ALREADY_EXISTS: 'That person already has an open invitation.',
  ADMIN_INVITATION_ALREADY_CLAIMED: 'That person has already signed in, so the invitation can’t be cancelled.',
  ADMIN_INVITATION_NOT_ACTIVE: 'That invitation has already expired or been cancelled.',
  ADMIN_FOUNDING_INVITATION_LOCKED: 'Founding Council invitations can’t be cancelled here.',
  ADMIN_SELF_INVITATION_NOT_ALLOWED: 'You can’t invite your own email address.',
  ADMIN_EMAIL_INVALID: 'Enter a full email address.',
  ADMIN_DEPARTMENT_LIST_INVALID: 'Choose between 1 and 10 departments.',
  HR_DEPARTMENT_LIST_INVALID: 'Choose between 1 and 10 departments.',
  ADMIN_STRUCTURE_ID_EXISTS: 'Something with that name already exists. Choose a different name.',
  ADMIN_STRUCTURE_ID_INVALID: 'Use a name made of letters and numbers.',
  ADMIN_DEPARTMENT_IN_USE: 'This department still has members, open work or campaigns, so it can’t change that way yet.',
  ADMIN_DIVISION_HAS_ACTIVE_DEPARTMENTS: 'Archive or move this division’s departments first.',
  ADMIN_DEPARTMENT_HAS_HISTORY: 'This department has members, invitations or past work, so it can’t be deleted. Archive it instead.',
  ADMIN_DIVISION_HAS_DEPARTMENTS: 'Move or delete this division’s departments first.',
  DASHBOARD_NOT_AUTHORISED: 'The dashboard is for department managers and the roles above them.',
  INTRO_NOT_STARTED: 'Finish at least one stop of the intro first.',
  INTRO_STOP_INVALID: 'That stop of the intro could not be saved. Reload the page and try again.'
};

/** A plain sentence for a code that has no message of its own, picked from what kind of code it is. */
function describe(code: string): string | null {
  if (/(REASON|NOTE|EXPLANATION)_REQUIRED$/.test(code)) return 'Add a reason of at least 10 characters.';
  if (/SELF_/.test(code)) return 'You can’t do that for yourself. Someone else has to.';
  if (/NOT_AUTHORISED|NOT_ALLOWED$|_ONLY$|SCOPE_DENIED|OUT_OF_SCOPE|SIGNOFF_REQUIRED|APPROVAL_REQUIRED/.test(code)) return 'Your role can’t do that.';
  if (/NOT_FOUND|UNAVAILABLE|NOT_AVAILABLE|NOT_ACTIVE|CHANGED|MISSING|REMOVED/.test(code)) return 'That has changed or is no longer available. Reload the page and try again.';
  if (/ALREADY|EXISTS|DUPLICATE/.test(code)) return 'That has already been done.';
  if (/NOT_PENDING|NOT_OPEN|NOT_READY|TRANSITION|NOT_STARTABLE|NOT_SUBMITTABLE|NOT_CANCELLABLE|NOT_CURRENT|WINDOW|IN_USE|LOCKED/.test(code)) return 'That isn’t possible at this stage. Reload the page to see where things are.';
  if (/INVALID|TOO_LONG|OUT_OF_RANGE|REQUIRED|EMPTY|LIMIT/.test(code)) return 'Something in the form isn’t right. Check each field and try again.';
  return null;
}

export function messageFor(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const code = codeOf(error);
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (code && /^[A-Z][A-Z0-9_]{3,}$/.test(code)) {
    console.warn('Server code without its own message:', code);  // console only, never on screen
    return describe(code) ?? fallback;
  }
  if (isNetworkError(error)) return 'You appear to be offline. Check your connection and try again.';
  return fallback;
}

export function codeOf(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null) {
    const e = error as { message?: unknown; code?: unknown };
    if (typeof e.message === 'string') return e.message;
    if (typeof e.code === 'string') return e.code;
  }
  return '';
}

function isNetworkError(error: unknown): boolean {
  return /fetch|network/i.test(codeOf(error));
}
