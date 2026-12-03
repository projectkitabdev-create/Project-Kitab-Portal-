import { useProfile } from './session';

export type NextStep = { title: string; short: string; detail: string; to: string; action: string };

/**
 * The one next step for this member, shared by Home and the sidebar's "Up next" card so the
 * two never disagree. Unread updates come first; otherwise the member checks their profile.
 */
export function useNextStep(): NextStep {
  const unread = useProfile().unreadNotifications;
  return unread > 0
    ? { title: `${unread} ${unread === 1 ? 'update is' : 'updates are'} waiting for you`,
        short: `${unread} unread ${unread === 1 ? 'update' : 'updates'}`,
        detail: 'Assignments, review outcomes and governance messages addressed to you arrive in your Inbox.',
        to: '/inbox', action: 'Open your Inbox' }
    : { title: 'You’re all caught up',
        short: 'All caught up',
        detail: 'Nothing is waiting for you. Check that your profile, departments and role look right, and tell HR if anything is wrong.',
        to: '/profile', action: 'Review your profile' };
}
