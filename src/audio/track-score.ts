import type { MomentScore, TrackScore } from '../shared/track-score';
import { momentSlotIds, momentSlotOf, stemSlotId } from './slot-ids';
import type { SoundScores } from './sound-file';
import { SPEAKER_LAYER_IDS } from './speaker-layers';

// The scored files of a track as the loop deck pairs them: at each level, a tier's own then the
// track's, a moment has its loop and the opening of that same level; null without any.
export function trackScoreOf(scores: SoundScores, trackId: string): TrackScore | null {
  const loops = scores.loops ?? {};
  const tiers: Record<number, Partial<Record<string, MomentScore>>> = {};
  const track: Partial<Record<string, MomentScore>> = {};
  for (const [slotId, loop] of Object.entries(loops)) {
    const slot = momentSlotOf(slotId);
    if (slot?.part !== 'loop' || slot.trackId !== trackId) {
      continue;
    }
    const { tierIndex, moment } = slot;
    const [tierSlot, trackSlot] = momentSlotIds('opening', trackId, tierIndex ?? 0, moment);
    const scored = { opening: loops[tierIndex === null ? trackSlot : tierSlot] ?? null, loop };
    if (tierIndex === null) {
      track[moment] = scored;
    } else {
      tiers[tierIndex] = { ...tiers[tierIndex], [moment]: scored };
    }
  }
  const stems = Object.fromEntries(
    SPEAKER_LAYER_IDS.flatMap((speaker) => {
      const stem = scores.stems?.[stemSlotId(trackId, speaker)];
      return stem === undefined ? [] : [[speaker, stem] as const];
    }),
  );
  return Object.keys(tiers).length + Object.keys(track).length + Object.keys(stems).length === 0
    ? null
    : { tiers, track, stems };
}
