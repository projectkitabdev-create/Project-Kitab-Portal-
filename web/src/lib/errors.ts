/**
 * Server functions raise stable CODES (e.g. WORK_SUBMISSION_EMPTY). This maps them to
 * plain-language messages. Unknown codes fall back to a safe generic message plus the
 * code, so a member can quote it when asking for help.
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
  VOLUNTEERING_PRE_LAUNCH_USE_LEGACY: 'This drive was before the hours programme launched. Hours from it go through a legacy claim.'
};

export function messageFor(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const code = codeOf(error);
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (code && /^[A-Z][A-Z0-9_]{3,}$/.test(code)) return `${fallback} (Reference: ${code})`;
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
