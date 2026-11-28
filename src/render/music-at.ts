import type { SetDefinition } from '../data/types';
import type { Tempo } from '../shared/tempo';
import {
  LEVEL_DIGITS,
  LEVEL_TOP,
  SIXTEENTHS_PER_BAR,
  type LoopScore,
  type TrackScore,
} from '../shared/track-score';
import { segmentMusicTicks } from '../sim/lineup';
import { loopSpot, stemSpot, tierSpot } from '../sim/music-spot';
import type { SetProgress, SetSegment } from '../sim/state';

// What the music does at a tick, as the map reads it (K1 of docs/plans/main-stage-music.md).
export interface MusicNow {
  // Ticks since the latest kick started, within the last bar; null without one.
  readonly sinceKick: number | null;
  // Each from 0 (silence) to 1 (full scale).
  readonly lows: number;
  readonly mids: number;
  readonly highs: number;
  // Each scored stem's level, by speaker, plugged or not: the deck plays only a plugged one's, and
  // hushes them on the break's last beat, where they read 0. A speaker without a stem plays its
  // synth layer: `mids`.
  readonly stems: Readonly<Partial<Record<string, number>>>;
}

type Moment = Pick<SetProgress, 'tier' | 'segment' | 'segmentStartTick' | 'segmentReplayTicks'>;

const SIXTEENTHS_PER_BEAT = 4;

// The synthesized music, or a moment without a scored loop, on the clock: a kick on each beat but
// in the break, which is near silence.
const STAND_IN: Readonly<
  Record<SetSegment, Pick<MusicNow, 'lows' | 'mids' | 'highs'> & { kicks: boolean }>
> = {
  buildup: { lows: 0.5, mids: 0.5, highs: 0.4, kicks: true },
  break: { lows: 0.05, mids: 0.1, highs: 0.05, kicks: false },
  drop: { lows: 0.9, mids: 0.8, highs: 0.7, kicks: true },
};
const NO_STEMS: MusicNow['stems'] = {};

const lengthOf = (levels: string): number => levels.length / LEVEL_DIGITS;

const levelAt = (levels: string, sixteenth: number): number =>
  Number(levels.slice(sixteenth * LEVEL_DIGITS, (sixteenth + 1) * LEVEL_DIGITS)) / LEVEL_TOP;

// The deck hushes every stem on a break's last beat, before its drop (`hush` in loop-deck.ts).
function onLastBeatOfBreak(
  stage: SetDefinition,
  set: Moment,
  ticks: number,
  tempo: Tempo,
): boolean {
  const tier = stage.tiers[set.tier];
  return (
    set.segment === 'break' &&
    tier !== undefined &&
    ticks >= tier.breakBars * tempo.ticksPerBar - tempo.ticksPerBeat
  );
}

// Placed as the loop deck places its files (K9 of docs/plans/full/sound-files.md): a moment's
// opening then its loop from the moment's start, a stem from its tier's buildup.
export function musicAt(
  score: TrackScore | null,
  stage: SetDefinition,
  set: Moment,
  tick: number,
  tempo: Tempo,
): MusicNow {
  const ticks = Math.max(0, segmentMusicTicks(set, tick));
  const moment = score?.tiers[set.tier]?.[set.segment] ?? score?.track[set.segment];
  if (score === null || moment === undefined) {
    const { kicks, lows, mids, highs } = STAND_IN[set.segment];
    return {
      lows,
      mids,
      highs,
      sinceKick: kicks ? ticks % tempo.ticksPerBeat : null,
      stems: NO_STEMS,
    };
  }
  const sixteenthTicks = tempo.ticksPerBeat / SIXTEENTHS_PER_BEAT;
  const position = Math.floor(ticks / sixteenthTicks);
  const opening = moment.opening === null ? 0 : lengthOf(moment.opening.lows);
  const loop = lengthOf(moment.loop.lows);
  const fileAt = (sixteenth: number): LoopScore =>
    loopSpot(sixteenth, opening, loop).part === 'opening' && moment.opening !== null
      ? moment.opening
      : moment.loop;
  const { offset } = loopSpot(position, opening, loop);
  const file = fileAt(position);
  let sinceKick: number | null = null;
  for (let back = 0; back < SIXTEENTHS_PER_BAR && position - back >= 0; back += 1) {
    const at = position - back;
    if (fileAt(at).kicks[loopSpot(at, opening, loop).offset] === '1') {
      sinceKick = ticks - at * sixteenthTicks;
      break;
    }
  }
  const { since, drop } = tierSpot(set, stage, SIXTEENTHS_PER_BAR, opening, loop);
  const hushed = onLastBeatOfBreak(stage, set, ticks, tempo);
  const stems: Partial<Record<string, number>> = {};
  for (const [speaker, stem] of Object.entries(score.stems)) {
    if (stem !== undefined) {
      stems[speaker] = hushed
        ? 0
        : levelAt(stem.level, stemSpot(since + position, lengthOf(stem.level), drop).offset);
    }
  }
  return {
    sinceKick,
    lows: levelAt(file.lows, offset),
    mids: levelAt(file.mids, offset),
    highs: levelAt(file.highs, offset),
    stems,
  };
}
