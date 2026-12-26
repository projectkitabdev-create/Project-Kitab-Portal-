/* What a visitor is told when something goes wrong. No portal code here: this page stays small. */
const TEXT: Record<string, string> = {
  DONOR_NAME_INVALID: 'Enter your name.',
  DONOR_EMAIL_INVALID: 'Check the email address.',
  DONOR_PHONE_INVALID: 'Check the phone number.',
  ENQUIRY_CONTACT_REQUIRED: 'Enter an email or a phone number.',
  ENQUIRY_MESSAGE_REQUIRED: 'Write a message of at least 4 characters.',
  ENQUIRY_TOPIC_INVALID: 'Choose what it is about.',
  GIVE_BOT_CHECK: 'Finish the check above the button, then send again.',
  GIVE_BOT_LOAD: 'The security check could not load. Check your connection, then open this form again.',
  GIVE_TOO_MANY: 'You have sent a few already. Try again in an hour.',
  GIVE_FULL_TODAY: 'We can’t take more messages today.',
  GIVE_CLOSED: 'The form is closed just now.',
  GIVE_OFFLINE: 'No connection. Your message is still here; send it again.'
};
export const messages = (code: string, email?: string | null): string =>
  (TEXT[code] ?? 'That could not be sent.') + (email && (code === 'GIVE_FULL_TODAY' || !TEXT[code]) ? ` You can email ${email}.` : '');
