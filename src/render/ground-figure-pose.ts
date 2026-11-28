import type { TierDefinition } from '../data/types';
import type { Tempo } from '../shared/tempo';
import { segmentMusicTicks } from '../sim/lineup';
import type { SimState } from '../sim/state';
import type { Frame } from './frame';

// The `arc-b` part of the `.lavish/main-stage-music` mockup, whose floor radius is 105 px: the
// figure's geometry is a share of the floor's radius and its timing the mockup's.
const TAU = Math.PI * 2;
const MOCKUP_FLOOR = 105;
export const FIRST_SIDES = 4;
export const LAST_SIDES = 7;
export const GUIDE = 96 / MOCKUP_FLOOR;
const HALF = 0.5;
const BREATH = 2.5 / MOCKUP_FLOOR;
const TRAIL_BEATS = 0.22;
const KICK_DECAY = 5;

export interface FigurePose {
  // The guide circle's radius: every polygon is inscribed in it, sharing its top vertex.
  readonly radius: number;
  readonly circle: FigureLine;
  // One per side count, from the square to the heptagon.
  readonly polygons: readonly FigureLine[];
  // The current polygon: its side count, its vertices' flares (0 to 1) and their fade.
  readonly sides: number;
  readonly flares: readonly number[];
  readonly vertices: number;
  // The edge leading to vertex `index` of the current polygon, lit on the beat.
  readonly edge: { readonly alpha: number; readonly index: number };
  // The dot riding the circle: its angle from the top, clockwise, and the span its trail covers.
  readonly dot: { readonly alpha: number; readonly angle: number; readonly trail: number };
}

// A thin line, faint at rest, with light added over it when lit.
export interface FigureLine {
  readonly rest: number;
  readonly lit: number;
}

export interface FigureClock {
  readonly status: SimState['status'];
  readonly set: Pick<
    SimState['set'],
    'tier' | 'segment' | 'segmentStartTick' | 'segmentReplayTicks'
  >;
}

export const DARK: FigureLine = { rest: 0, lit: 0 };
export const SHAPES = LAST_SIDES - FIRST_SIDES + 1;

function clamp(share: number): number {
  return Math.min(1, Math.max(0, share));
}

function smooth(share: number): number {
  const k = clamp(share);
  return k * k * (3 - 2 * k);
}

function progress(at: number, from: number, to: number): number {
  return clamp((at - from) / (to - from));
}

function fraction(x: number): number {
  return x - Math.floor(x);
}

function ease(share: number): number {
  return share + (smooth(share) - share) * 0.6;
}

function nothing(): FigurePose {
  return {
    radius: GUIDE,
    circle: DARK,
    polygons: Array.from({ length: SHAPES }, () => DARK),
    sides: FIRST_SIDES,
    flares: [],
    vertices: 0,
    edge: { alpha: 0, index: 0 },
    dot: { alpha: 0, angle: 0, trail: 0 },
  };
}

interface Count {
  readonly beatsPerBar: number;
  readonly beatsPerPhrase: number;
  readonly phrases: number;
}

function countOf(tempo: Tempo, tier: TierDefinition): Count {
  return {
    beatsPerBar: tempo.ticksPerBar / tempo.ticksPerBeat,
    beatsPerPhrase: tempo.ticksPerPhrase / tempo.ticksPerBeat,
    phrases: Math.min(tier.buildupPhrases, SHAPES),
  };
}

function phraseAt(beats: number, count: Count): number {
  return Math.min(Math.floor(beats / count.beatsPerPhrase), count.phrases - 1);
}

// Turns of the dot since the buildup began: one a bar, landing on the next vertex of the current
// polygon on each beat, then running home to the top over the bar's last beat.
function turns(beats: number, count: Count): number {
  if (beats <= 0) {
    return 0;
  }
  const bar = Math.floor(beats / count.beatsPerBar);
  const sides = FIRST_SIDES + phraseAt(beats, count);
  const intoBar = beats - bar * count.beatsPerBar;
  const hops = count.beatsPerBar - 1;
  const vertex =
    intoBar < hops
      ? Math.floor(intoBar) + ease(fraction(intoBar))
      : hops + (sides - hops) * ease(intoBar - hops);
  return bar + vertex / sides;
}

function trailOf(beats: number, count: Count): number {
  return Math.max(0.1, (turns(beats, count) - turns(beats - TRAIL_BEATS, count)) * TAU);
}

// Each polygon fades in over a beat, then steps back as each newer one comes.
function polygonsAt(beats: number, count: Count, fade: number, lit: number): FigureLine[] {
  const current = phraseAt(beats, count);
  return Array.from({ length: SHAPES }, (_, shape) => {
    if (shape > current) {
      return DARK;
    }
    const age = beats - shape * count.beatsPerPhrase;
    const p = count.beatsPerPhrase;
    const rest = (0.52 * smooth(age) - 0.27 * smooth(age - p) - 0.04 * smooth(age - 2 * p)) * fade;
    return { rest, lit: shape === current ? lit : 0 };
  });
}

function buildup(beats: number, count: Count, calm: boolean): FigurePose {
  const kick = calm ? 0 : Math.exp(-KICK_DECAY * fraction(beats));
  const phrase = phraseAt(beats, count);
  const sides = FIRST_SIDES + phrase;
  const age = beats - phrase * count.beatsPerPhrase;
  const hit = Math.floor(beats % count.beatsPerBar) % sides;
  const where = fraction(turns(beats, count));
  const flares = Array.from({ length: sides }, (_, vertex) => {
    if (calm) {
      return 0;
    }
    const gap = Math.abs(fraction(where - vertex / sides + 0.5) - 0.5) * TAU;
    return Math.max(vertex === hit ? kick : 0, 0.7 * Math.exp(-((gap / 0.16) ** 2)));
  });
  return {
    radius: GUIDE,
    circle: { rest: 0.24, lit: 0.08 + 0.1 * kick },
    polygons: polygonsAt(beats, count, 1, 0.1 + 0.12 * kick),
    sides,
    flares,
    vertices: 1,
    edge: { alpha: calm ? 0 : 0.85 * kick * smooth(age * 2 + 0.4), index: hit },
    dot: calm
      ? { alpha: 0, angle: 0, trail: 0 }
      : { alpha: 1, angle: where * TAU, trail: trailOf(beats, count) },
  };
}

// One circle left, closing slowly on the floor's centre circle, breathing with the heartbeat.
function breakHold(
  beats: number,
  count: Count,
  length: number,
  heart: number,
  calm: boolean,
): FigurePose {
  const end = count.phrases * count.beatsPerPhrase;
  const beat = Math.min(1, heart);
  const dim = 1 - 0.65 * progress(beats, length - 1, length - 0.7);
  const radius = GUIDE + (HALF - GUIDE) * progress(beats, 0, length) ** 2 + BREATH * beat;
  const fade = 1 - smooth(progress(beats, 0, count.beatsPerBar));
  const sides = FIRST_SIDES + count.phrases - 1;
  return {
    radius,
    circle: { rest: (0.3 + 0.25 * beat) * dim, lit: (0.12 + 0.55 * beat) * dim },
    polygons: polygonsAt(end, count, fade, 0),
    sides,
    flares: Array.from({ length: sides }, () => 0),
    vertices: 0.55 * fade,
    edge: { alpha: 0, index: 0 },
    dot: calm
      ? { alpha: 0, angle: 0, trail: 0 }
      : {
          alpha: (0.6 + 0.4 * beat) * dim,
          angle: (beats / length) * TAU,
          trail: Math.max(0.1, (TRAIL_BEATS / length) * TAU),
        },
  };
}

function dropRelease(beats: number, calm: boolean): FigurePose {
  const leaving = 1 - smooth(beats);
  return {
    ...nothing(),
    radius: HALF,
    circle: { rest: 0.105 * leaving, lit: 0.042 * leaving },
    dot: { alpha: calm ? 0 : 0.21 * leaving, angle: 0, trail: 0.1 },
  };
}

// The floor's figure at `now`, from the set's clock alone: the music as it plays is never read.
// None before the first boss falls: the figure is what the set earns after its first climb.
export function floorFigure(
  clock: FigureClock,
  now: number,
  tempo: Tempo,
  tier: TierDefinition | undefined,
  { calm, heart }: Pick<Frame, 'calm' | 'heart'>,
): FigurePose {
  if (clock.status === 'won' || clock.set.tier === 0 || tier === undefined) {
    return nothing();
  }
  const beats = Math.max(0, segmentMusicTicks(clock.set, now)) / tempo.ticksPerBeat;
  const count = countOf(tempo, tier);
  switch (clock.set.segment) {
    case 'buildup':
      return buildup(beats, count, calm);
    case 'break':
      return breakHold(beats, count, tier.breakBars * count.beatsPerBar, heart, calm);
    case 'drop':
      return dropRelease(beats, calm);
  }
}
