import { FULL_SCORES } from '../audio/full';
import { trackScoreOf } from '../audio/track-score';
import { TRACKS } from '../data/tracks';
import type { SetDefinition } from '../data/types';
import type { Renderer } from '../render/types';
import type { TrackScore } from '../shared/track-score';
import type { SimState } from '../sim/state';
import { walkedTrack } from './track';

export interface StageScores {
  // A run starts on `trackId`.
  begin(trackId: string): void;
  // The map reads the score of the track its stage plays: the run's on the stage it opens on, then
  // the one the walk's audio keeps (src/audio/full/walk.ts): the track playing while the next set
  // lists it, otherwise a draw on that set.
  frame(state: Pick<SimState, 'setId' | 'seed'>): void;
}

export function createStageScores(
  renderer: Pick<Renderer, 'setOptions'>,
  // Every set a run may play, festival paths included, as the walk's audio finds them.
  setOf: (setId: string) => SetDefinition | undefined,
  scoreOf: (trackId: string) => TrackScore | null = (id) => trackScoreOf(FULL_SCORES, id),
): StageScores {
  let trackId = '';
  let playing = '';
  let scoredOn: string | null = null;
  return {
    begin(id) {
      trackId = playing = id;
      scoredOn = null;
    },
    frame(state) {
      if (state.setId === scoredOn) {
        return;
      }
      const set = scoredOn === null ? undefined : setOf(state.setId);
      scoredOn = state.setId;
      if (set !== undefined && !set.trackIds.includes(playing)) {
        playing = walkedTrack(TRACKS, set, trackId, state.seed).id;
      }
      renderer.setOptions({ score: scoreOf(playing) });
    },
  };
}
