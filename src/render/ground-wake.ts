import { type Container, Graphics, Sprite } from 'pixi.js';
import { type Tempo } from '../shared/tempo';
import { clamp01, smoothstep } from '../shared/scalar';
import { segmentMusicTicks } from '../sim/lineup';
import type { SimState } from '../sim/state';
import { dropEndTick } from '../sim/systems/set-progress';
import type { Frame } from './frame';
import type { MusicNow } from './music-at';
import { type Shape, paint } from './paint';
import { setTint } from './util';

const TAU = Math.PI * 2;
const WHITE = 0xffffff;
// The whole wake at the strength the review page settled on (round 6, the weakest).
const STRENGTH = 0.6;
// From the second drop on, a little more: the set has built up to it.
const LATER_DROP_GAIN = 1.2;
// A front reaches the arena's farthest corner two beats after its kick, fading over its last 30%.
const FRONT_BEATS = 2;
const FRONT_FADE_FROM = 0.7;
// Where a front passes, a line lights over RISE ahead of it and falls back over FALL behind it.
const RISE = 17;
const FALL = 110;
// The floor's rings and petals, cut by their distance to the core into this many bands.
const BANDS = 24;
const RINGS = 4;
const PETALS = 12;
const LIT_ALPHA = 0.36;
const SWELL_ALPHA = 0.05;
const SWELL_SIZE = 256;
// World units between two points of a lit arc.
const ARC_STEP = 6;

export interface Front {
  // A share of the reach, from the core to the arena's farthest corner.
  readonly radius: number;
  readonly strength: number;
}

// What the ground does with the music at a tick: nothing (`strength` 0) but in a drop still played.
export interface WakePose {
  // From 0 at rest to STRENGTH (a little more from the second drop) while the drop plays, in over its first beat, out over its last.
  readonly strength: number;
  // At most two still crossing the map: the latest kick's and the one before.
  readonly fronts: readonly Front[];
  readonly lows: number;
  readonly mids: number;
  readonly highs: number;
  // Beats of music into the drop, for the trees' and fireflies' phases.
  readonly beats: number;
}

export const RESTING: WakePose = { strength: 0, fronts: [], lows: 0, mids: 0, highs: 0, beats: 0 };

type WakeClock = Pick<SimState, 'status' | 'set'>;

function awakeAt(clock: WakeClock, now: number, tempo: Tempo): number {
  const elapsed = segmentMusicTicks(clock.set, now);
  const end = dropEndTick(clock.set, tempo);
  const coming = smoothstep(clamp01(elapsed / tempo.ticksPerBeat));
  const leaving = end === null ? 1 : smoothstep(clamp01((end - now) / tempo.ticksPerBeat));
  return coming * leaving;
}

// `music` says what plays at a tick: read at `now`, then just before the latest kick for the one
// before it. Only kicks the drop played send a front.
export function groundWake(
  clock: WakeClock,
  now: number,
  tempo: Tempo,
  music: (tick: number) => MusicNow,
  calm: boolean,
): WakePose {
  if (calm || clock.status === 'won' || clock.status === 'lost' || clock.set.segment !== 'drop') {
    return RESTING;
  }
  const gain = clock.set.tier > 0 ? LATER_DROP_GAIN : 1;
  const strength = STRENGTH * gain * awakeAt(clock, now, tempo);
  if (strength === 0) {
    return RESTING;
  }
  const elapsed = Math.max(0, segmentMusicTicks(clock.set, now));
  const heard = music(now);
  const fronts: Front[] = [];
  const reach = FRONT_BEATS * tempo.ticksPerBeat;
  let age = heard.sinceKick;
  for (let kick = 0; kick < 2 && age !== null && age <= elapsed && age < reach; kick += 1) {
    const radius = age / reach;
    fronts.push({
      radius,
      strength:
        strength * (1 - smoothstep(clamp01((radius - FRONT_FADE_FROM) / (1 - FRONT_FADE_FROM)))),
    });
    if (kick === 0) {
      const before = music(now - age - 1).sinceKick;
      age = before === null ? null : age + 1 + before;
    }
  }
  return {
    strength,
    fronts,
    lows: heard.lows,
    mids: heard.mids,
    highs: heard.highs,
    beats: elapsed / tempo.ticksPerBeat,
  };
}

// How lit a line `distance` world units from the core is: sharp as a front arrives, falling back
// behind it.
export function lineLight(fronts: readonly Front[], reach: number, distance: number): number {
  let light = 0;
  for (const front of fronts) {
    const past = front.radius * reach - distance;
    const bump = past < -RISE ? 0 : past < 0 ? smoothstep(1 + past / RISE) : Math.exp(-past / FALL);
    light += front.strength * bump;
  }
  return clamp01(light);
}

function paintSwell() {
  const outer = SWELL_SIZE / 2;
  return paint(SWELL_SIZE, SWELL_SIZE, outer, (ctx) => {
    const gradient = ctx.createRadialGradient(0, 0, outer * 0.7, 0, 0, outer);
    gradient.addColorStop(0, 'rgb(255 255 255 / 0)');
    gradient.addColorStop(0.82, 'rgb(255 255 255 / 1)');
    gradient.addColorStop(1, 'rgb(255 255 255 / 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(-outer, -outer, SWELL_SIZE, SWELL_SIZE);
  });
}

// A petal is a circle through the core: its point at angle `turn` from the petal's own direction
// lies `radius * cos(turn / 2)` from the core. Each band holds the arcs between two distances.
function drawBand(band: Graphics, band0: number, band1: number, radius: number): void {
  const outer = 2 * Math.acos(Math.min(1, band1 / radius));
  const inner = 2 * Math.acos(Math.min(1, band0 / radius));
  const half = radius * 0.5;
  for (let petal = 0; petal < PETALS; petal += 1) {
    const angle = (petal / PETALS) * TAU;
    const x = Math.cos(angle) * half;
    const y = Math.sin(angle) * half;
    for (const [start, end] of [
      [angle + outer, angle + inner],
      [angle - inner, angle - outer],
    ] as const) {
      // A polyline of its own: Pixi's arc after a moveTo repeats its first point.
      const steps = Math.max(1, Math.ceil(((end - start) * half) / ARC_STEP));
      const points: number[] = [];
      for (let step = 0; step <= steps; step += 1) {
        const turn = start + ((end - start) * step) / steps;
        points.push(x + Math.cos(turn) * half, y + Math.sin(turn) * half);
      }
      band.poly(points, false);
    }
  }
  for (let ring = 1; ring <= RINGS; ring += 1) {
    const at = (radius * ring) / RINGS;
    if (at > band0 && at <= band1) {
      band.circle(0, 0, at);
    }
  }
}

// The floor's lit copy and the fronts' swell: drawn once per floor, then only faded and scaled.
export function createFloorWake(
  underFloor: Container,
  overFloor: Container,
  swellShape: Shape = paintSwell(),
) {
  const swells = [0, 1].map(() => {
    const sprite = new Sprite(swellShape.texture);
    sprite.anchor.set(0.5);
    sprite.visible = false;
    underFloor.addChild(sprite);
    return sprite;
  });
  const bands = Array.from({ length: BANDS }, () => {
    const band = new Graphics();
    band.visible = false;
    overFloor.addChild(band);
    return band;
  });
  const pieces = [...bands, ...swells];
  let reach = 0;
  let floorRadius = 0;

  return {
    draw(cx: number, cy: number, radius: number, arenaReach: number): void {
      reach = arenaReach;
      floorRadius = radius;
      bands.forEach((band, index) => {
        band.clear().position.set(cx, cy);
        // A stroke uses its path up: the soft glow, then the line drawn again over it.
        for (const stroke of [
          { width: 4, alpha: 0.2 },
          { width: 1.2, alpha: 1 },
        ]) {
          drawBand(band, (radius * index) / BANDS, (radius * (index + 1)) / BANDS, radius);
          band.stroke({ ...stroke, color: WHITE });
        }
      });
      for (const swell of swells) {
        swell.position.set(cx, cy);
      }
    },
    style({ light }: Frame): void {
      for (const piece of pieces) {
        // Light adds up on the night's dark ground, and would only whiten a day's pale one.
        piece.blendMode = light.additive ? 'add' : 'normal';
      }
    },
    // `or`, or the first drop's hue (#542).
    tint(color: number): void {
      for (const piece of pieces) {
        setTint(piece, color);
      }
    },
    update(pose: WakePose): void {
      bands.forEach((band, index) => {
        const alpha =
          LIT_ALPHA * lineLight(pose.fronts, reach, (floorRadius * (index + 0.5)) / BANDS);
        band.alpha = alpha;
        band.visible = alpha > 0.002;
      });
      swells.forEach((swell, index) => {
        const front = pose.fronts[index];
        swell.visible = front !== undefined && front.strength > 0.002 && front.radius > 0;
        if (front !== undefined && swell.visible) {
          swell.scale.set((front.radius * reach) / swellShape.radius);
          swell.alpha = SWELL_ALPHA * front.strength;
        }
      });
    },
    destroy(): void {
      swellShape.texture.destroy(true);
    },
  };
}
