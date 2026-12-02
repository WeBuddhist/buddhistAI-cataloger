import { useActiveTimer as useSharedActiveTimer } from '@/hooks/useActiveTimer';
import { addActiveTime } from '../api/review';

// Time per pair (see the shared hook for what counts). A pair that was already answered
// when the visit began only gets the visit's time if the visit ends with a new answer
// (`commit`); rereading it and leaving adds nothing.
const IDLE_AFTER_MS = 2.5 * 60 * 1000;

export function useActiveTimer(itemId: number | undefined, enabled: boolean, alreadyAnswered: boolean) {
  return useSharedActiveTimer({
    visitKey: itemId || null,
    enabled,
    idleAfterMs: IDLE_AFTER_MS,
    holdUntilCommit: alreadyAnswered,
    send: addActiveTime,
  });
}
