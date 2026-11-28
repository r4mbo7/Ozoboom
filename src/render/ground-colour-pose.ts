import type { TierDefinition } from '../data/types';
import { SUN_PALETTES, isClassToken } from '../shared/palette';
import { clamp01, smoothstep } from '../shared/scalar';
import type { Tempo } from '../shared/tempo';
import { segmentMusicTicks } from '../sim/lineup';
import type { SimState } from '../sim/state';
import { dropEndTick } from '../sim/systems/set-progress';
import type { Frame } from './frame';
import { luminance, nightOf } from './ground-sun';
import { type Hsl, hslColor, hslOf, turn, wheel } from './colour-wheel';
import { mixColor, parseHexColor } from './palette';

// The ground's colour at a tick, as the `arc-a` part of the `.lavish/main-stage-music` mockup
// (round 6), whose floor radius is 105 px.
const WHITE = 0xffffff;
const MOCKUP_FLOOR = 105;
// The break's colder near black, which the map goes to, darkest on its last beat.
const NIGHT = 0x03050f;
const DARKEST = 0.86;
// Each player's tint holds four bars of the first drop, in turn (`.lavish/drop-colours` review).
const BARS_PER_HUE = 4;
const TURN_BEATS = 2;
// The ground takes the hue and keeps its darkness: a deep version of it veils the lawn and the lake.
export const DEPTH = 0.3;
// The magenta the depth was set on: every hue's deep stain is as dark as its.
const DEPTH_LUMINANCE = luminance(hslColor([331, 1, 0.63]));
// Halved after Constantin played it: the first drop's colour was too strong.
const STAIN = 0.25;
// How much of the hue the ground's lights take at the drop's strength.
const LIGHT_HUE = 0.5;
const KICK_PULSE = 0.095;
const KICK_DECAY = 5;
// After the front reached the arena's farthest corner, the ground takes the hue over this share of
// a beat while the front leaves.
const SETTLE = 0.25;
// The break's warm halo at the core, in the mockup's pixels: its radius, swelling with the heart.
export const EMBER = 0xff8a38;
const EMBER_REACH = 58;
const EMBER_SWELL = 36;
const EMBER_REST = 0.14;
const EMBER_BEAT = 0.5;

export interface ColourPose {
  // From 0 to DARKEST: how far the map has gone toward the break's near black.
  readonly night: number;
  // The drop's hue, and how much of it the ground takes: none at rest.
  readonly hue: number;
  readonly stain: number;
  // The break's warm halo: its alpha, and its radius as a share of the floor's.
  readonly ember: number;
  readonly emberSize: number;
  // The first drop's colour front, a share of the arena's reach, and its inside's stain (`disc`):
  // while it crosses, the lawn keeps the break's night beyond it (`night`), then takes the hue
  // (`stain`) as it leaves.
  readonly front: {
    readonly radius: number;
    readonly disc: number;
    readonly night: number;
    readonly stain: number;
  } | null;
}

export const PLAIN: ColourPose = {
  night: 0,
  hue: WHITE,
  stain: 0,
  ember: 0,
  emberSize: 0,
  front: null,
};

type ColourClock = Pick<SimState, 'status' | 'set'>;
export type ColourFrame = Pick<Frame, 'calm' | 'heart' | 'fraction'>;

function progress(at: number, from: number, to: number): number {
  return clamp01((at - from) / (to - from));
}

// The players' tints, at night, in the roster's order: the first drop's hues.
export function playerHues(classIds: readonly string[]): Hsl[] {
  return classIds.flatMap((id) =>
    isClassToken(id) ? [hslOf(parseHexColor(SUN_PALETTES.nuit[id]))] : [],
  );
}

function hueOf(hues: readonly Hsl[], block: number): Hsl {
  const hue = hues[block % hues.length];
  if (hue === undefined) {
    throw new Error(`No drop hue for block ${String(block)}`);
  }
  return hue;
}

// The hue `beats` into the first drop: each player's in turn holds four bars, the next turning in
// over two beats on the bar line.
export function dropHue(beats: number, beatsPerBar: number, hues: readonly Hsl[]): number {
  const block = Math.floor(Math.max(0, beats) / (BARS_PER_HUE * beatsPerBar));
  const into = beats - block * BARS_PER_HUE * beatsPerBar;
  const to = hueOf(hues, block);
  return hslColor(block === 0 ? to : turn(hueOf(hues, block - 1), to, into / TURN_BEATS));
}

// Over the first bar the map drains to a near black, deepens slowly, and is darkest on the last beat.
function breakNight(beats: number, beatsPerBar: number, length: number): number {
  return (
    0.56 * smoothstep(clamp01(beats / beatsPerBar)) +
    (length - 1 > beatsPerBar ? 0.1 * progress(beats, beatsPerBar, length - 1) : 0) +
    0.2 * smoothstep(progress(beats, length - 1.4, length - 0.9))
  );
}

function breakColour(
  beats: number,
  beatsPerBar: number,
  length: number,
  night: number,
  heart: number,
): ColourPose {
  const drain = smoothstep(clamp01(beats / beatsPerBar));
  const beat = Math.min(1, heart);
  return {
    ...PLAIN,
    night: night * breakNight(beats, beatsPerBar, length),
    ember: night * drain * (EMBER_REST + EMBER_BEAT * beat),
    emberSize: (EMBER_REACH + EMBER_SWELL * beat) / MOCKUP_FLOOR,
  };
}

// The first drop's hue at `now`, its front on the first beat; a later drop only lifts the night.
function dropColour(
  clock: ColourClock,
  now: number,
  tempo: Tempo,
  sinceKick: number | null,
  { calm, fraction }: ColourFrame,
  hues: readonly Hsl[],
): ColourPose {
  const night = nightOf(fraction);
  const beats = Math.max(0, segmentMusicTicks(clock.set, now)) / tempo.ticksPerBeat;
  const lifted = DARKEST * night;
  // The break's ember goes out over the drop's first half beat.
  const embers = {
    ember: night * EMBER_REST * (1 - smoothstep(clamp01(beats * 2))),
    emberSize: EMBER_REACH / MOCKUP_FLOOR,
  };
  if (clock.set.tier > 0 || hues.length === 0) {
    const left = 1 - smoothstep(clamp01(beats));
    return left > 0 ? { ...PLAIN, ...embers, night: lifted * left } : PLAIN;
  }
  const end = dropEndTick(clock.set, tempo);
  const leaving = end === null ? 1 : smoothstep(clamp01((end - now) / tempo.ticksPerBeat));
  const kick =
    calm || sinceKick === null ? 0 : Math.exp((-KICK_DECAY * sinceKick) / tempo.ticksPerBeat);
  const stain = STAIN * night * leaving * (1 + KICK_PULSE * kick);
  const hue = dropHue(beats, tempo.ticksPerBar / tempo.ticksPerBeat, hues);
  if (calm) {
    const coming = smoothstep(clamp01(beats));
    return { ...PLAIN, ...embers, hue, night: lifted * (1 - coming), stain: stain * coming };
  }
  if (beats >= 1 + SETTLE) {
    return { ...PLAIN, hue, stain };
  }
  // The front crosses the lawn in a beat, then leaves it the hue; the pieces drawn over the lawn
  // (the floor's lines, the lake, the trees) take it all along, never at once.
  const coming = smoothstep(beats / (1 + SETTLE));
  const settled = smoothstep(clamp01((beats - 1) / SETTLE));
  return {
    ...PLAIN,
    ...embers,
    hue,
    night: lifted * (1 - coming),
    stain: stain * coming,
    front: {
      radius: beats < 1 ? 1 - (1 - beats) ** 1.8 : 1 + 0.2 * settled,
      disc: stain * (1 - settled),
      night: lifted * (1 - settled),
      stain: stain * settled,
    },
  };
}

// What the ground's colour does at `now`, from the set's clock and the kicks of the music: dark
// through the break on every tier, a hue through the first drop (K10), all of it following the
// night (K9).
export function groundColour(
  clock: ColourClock,
  now: number,
  tempo: Tempo,
  tier: Pick<TierDefinition, 'breakBars'> | undefined,
  sinceKick: number | null,
  frame: ColourFrame,
  hues: readonly Hsl[],
): ColourPose {
  if (clock.status === 'won' || clock.status === 'lost' || tier === undefined) {
    return PLAIN;
  }
  const night = nightOf(frame.fraction);
  if (night <= 0) {
    return PLAIN;
  }
  switch (clock.set.segment) {
    case 'buildup':
      return PLAIN;
    case 'break': {
      const beatsPerBar = tempo.ticksPerBar / tempo.ticksPerBeat;
      const beats = Math.max(0, segmentMusicTicks(clock.set, now)) / tempo.ticksPerBeat;
      return breakColour(beats, beatsPerBar, tier.breakBars * beatsPerBar, night, frame.heart);
    }
    case 'drop':
      return dropColour(clock, now, tempo, sinceKick, frame, hues);
  }
}

// A piece's tint of the hour, darkened toward the break's night, then stained toward `toward`.
export function shade(base: number, pose: ColourPose, toward: number): number {
  return mixColor(mixColor(base, NIGHT, pose.night), toward, Math.min(1, pose.stain));
}

function lightShare(pose: ColourPose): number {
  return LIGHT_HUE * clamp01(pose.stain / STAIN);
}

// A light of the ground, which takes half the hue at the drop's strength.
export function lightOf(base: number, pose: ColourPose): number {
  return mixColor(mixColor(base, NIGHT, pose.night), pose.hue, lightShare(pose));
}

// The lake's water or shore, which turns round the colour wheel toward the hue, as far as a light,
// as light as the plain mix toward `target`: never grey between turquoise and a magenta.
export function waterOf(base: number, pose: ColourPose, target = pose.hue): number {
  return wheel(mixColor(base, NIGHT, pose.night), target, pose.hue, lightShare(pose));
}

// The deep version of the hue that veils the lawn and stains the lake, as dark for every hue: a turquoise
// would stain the night ground far brighter than a magenta of the same weight.
export function depthOf(hue: number): number {
  return Math.min(1, DEPTH * (DEPTH_LUMINANCE / luminance(hue)) ** (1 / 2.2));
}

export function deepHue(hue: number): number {
  return mixColor(NIGHT, hue, depthOf(hue));
}

// The colour a ground of colour `ground` shows under the veil.
export function veiled(ground: number, pose: ColourPose): number {
  const { color, alpha } = veilOf(pose);
  return mixColor(ground, color, alpha);
}

// The veil over the lawn: the break's night, the drop's deep hue, or the night the front pushes back.
export function veilOf(pose: ColourPose): { color: number; alpha: number } {
  const { night, stain } = pose.front ?? pose;
  const alpha = Math.min(1, night + stain);
  return {
    alpha,
    color: alpha === 0 ? NIGHT : mixColor(NIGHT, deepHue(pose.hue), stain / alpha),
  };
}
