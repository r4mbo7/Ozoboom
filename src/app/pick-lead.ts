import type { AudioEngine } from '../audio/types';
import type { ReplayBeats } from '../sim/commands';

export interface PickRoute {
  // The ms from a pick to the instant every peer plays it; null on a guest whose clock is not
  // measured yet.
  readonly gestureMs: number | null;
  readonly beatSeconds: number;
}

// The seconds an online pick reads past the line its music resumes on, for each peer to reach its
// own copy of that line: the pick plays everywhere at one instant of the shared clock, and every
// peer leaves a beat for a network spike. Null on a guest whose clock is not measured yet: its pick
// replays no beat.
export function pickLead({ gestureMs, beatSeconds }: PickRoute): number | null {
  return gestureMs === null ? null : gestureMs / 1000 + beatSeconds;
}

export function onlinePickBeats(
  audio: Pick<AudioEngine, 'replayBeats'>,
  route: PickRoute,
): ReplayBeats {
  const ahead = pickLead(route);
  return ahead === null ? 0 : audio.replayBeats(ahead);
}
