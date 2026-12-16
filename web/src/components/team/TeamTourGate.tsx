import { lazy, Suspense, useCallback, useState } from 'react';
import { pendingTour, useTeam } from '../../lib/team';

const TeamTour = lazy(() => import('./TeamTour').then((m) => ({ default: m.TeamTour })));

/**
 * Plays Meet the team once it is due: the whole team on a member's first visit, then only what
 * changed. Mounted after the arrival and the portal intro, so it never stacks on either.
 * If the team cannot be read, the portal simply opens without it.
 */
export function TeamTourGate() {
  const team = useTeam();
  const [closed, setClosed] = useState(false);
  const done = useCallback(() => setClosed(true), []);
  const mode = team && !closed ? pendingTour(team) : null;
  if (!team || !mode) return null;
  return (
    <Suspense fallback={null}>
      <TeamTour team={team} mode={mode} onDone={done} />
    </Suspense>
  );
}
