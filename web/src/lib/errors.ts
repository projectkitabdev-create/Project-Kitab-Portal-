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
  NOTIFICATION_NOT_FOUND: 'That notification is no longer available.'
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
