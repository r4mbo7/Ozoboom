import { TICK_SECONDS } from '../audio/clock';
import type { AudioEngine } from '../audio/types';
import { GUEST_BUFFER_TICKS } from '../net/lockstep';
import type { Role } from '../net/types';
import type { ReplayBeats } from '../sim/commands';

export interface PickRoute {
  readonly role: Role;
  readonly roundTripMs: number | null;
  // The host frames the guest has not played yet.
  readonly pending: number;
  readonly beatSeconds: number;
}

// The seconds an online pick reads past the line its music resumes on, for each peer to reach its
// own copy of that line: a guest's pick comes back in a host frame a round trip later, behind the
// frames queued and the lockstep buffer, and every peer leaves a beat for a network spike. Null on
// a guest whose round trip is not measured yet: its pick replays no beat.
export function pickLead({ role, roundTripMs, pending, beatSeconds }: PickRoute): number | null {
  if (role === 'host') {
    return beatSeconds;
  }
  if (roundTripMs === null) {
    return null;
  }
  return roundTripMs / 1000 + (GUEST_BUFFER_TICKS + pending) * TICK_SECONDS + beatSeconds;
}

export function onlinePickBeats(
  audio: Pick<AudioEngine, 'replayBeats'>,
  route: PickRoute,
): ReplayBeats {
  const ahead = pickLead(route);
  return ahead === null ? 0 : audio.replayBeats(ahead);
}
