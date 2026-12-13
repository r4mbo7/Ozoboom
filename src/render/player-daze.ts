import { type Container, Graphics } from 'pixi.js';
import { clamp01, lerp } from '../shared/scalar';
import type { Tempo } from '../shared/tempo';
import { potionShielded } from '../sim/potion-shield';
import type { PlayerState, SimState } from '../sim/state';
import type { Frame } from './frame';

// A player a bottle or a Clinger slows is dazed (#659, `.lavish/bouteille-ralenti`, round 4 B): the
// body sways a little off the beat and a crown of three bright stars turns round it, fast after the
// hit and slower as a timed slow runs out. A second hit prolongs the daze, never adds a star. It ends
// in half a beat: the head shakes, the crown brakes, two stars pop and the last blinks out.

const NEVER = Number.NEGATIVE_INFINITY;
// The body radius the crown was drawn for: every length below is in its pixels.
const DRAWN_RADIUS = 14;
// What a bottle's slow lasts: a timed slow's share left is counted against it.
const TIMED_BARS = 2;
// Beats: the stars pop in over FADE_IN; after the end, the shake, the brake, each star's pop, the
// last one's blink and its rays.
const FADE_IN = 0.3;
const SHAKE = 0.4;
const BRAKE = 0.3;
const POPS = [
  [0.06, 0.18],
  [0.16, 0.28],
] as const;
const BLINK = [0.24, 0.44] as const;
const RAYS = 0.2;
const ENDING = BLINK[1] + RAYS;
// The last star blinks this many times a beat.
const BLINKS = 15;
// The sway's period in beats: slow, and off the beat so it never reads as the idle dance.
const PERIOD = 2.6;
const SIDE = 2.4;
const YAW = 0.22;
const SHAKE_TURN = 0.3;
// A Clinger holds on with no timer: its daze stays steady.
const CLING_SWAY = 0.6;
const STAR_FILL = 0xfff4cc;
const STAR_GLOW = 0xffc94a;
const INK = 0x05060f;
const STARS = 3;
const STAR_RADIUS = 6;
// The crown circles the body on the ring of its life and dash arcs, never over the body itself.
const ORBIT_X = 28;
const ORBIT_Y = 24;
// Turns a beat: a timed slow's share left sets the pace, a hit adds a spin that settles.
const TURNS = [0.22, 0.45] as const;
const SPIN = 0.25;
const CALM_TURNS = 0.15;

// Beats since the daze began, since it ended (NEVER while it lasts), and of the slow left (Infinity
// while a Clinger holds on), held at its last value over the ending: what both the sway and the
// marks are drawn from.
export interface Daze {
  since: number;
  after: number;
  beatsLeft: number;
}

// The beats of slow `player` has left while dazed, Infinity while a Clinger holds them, else null.
// A player nothing slows (the Hippie) walks at full speed through both, and is not dazed; a sting's
// slow is the Moustiques' own, and dazes no one.
export function dazeLeft(state: SimState, player: PlayerState, tempo: Tempo): number | null {
  if (player.downed || potionShielded(player) || (player.slowFactor ?? 1) >= 1) {
    return null;
  }
  if (state.enemies.some((enemy) => enemy.clingingTo === player.id && enemy.hp > 0)) {
    return Number.POSITIVE_INFINITY;
  }
  const expires = player.slowFactorExpiresTick;
  if (expires === undefined || expires <= state.tick || player.slowFactorBy !== 'bottle') {
    return null;
  }
  return (expires - state.tick) / tempo.ticksPerBeat;
}

// The share of a timed slow left, against a bottle's: 1 while a Clinger holds on.
function share(daze: Daze, tempo: Tempo): number {
  return clamp01((daze.beatsLeft * tempo.ticksPerBeat) / (TIMED_BARS * tempo.ticksPerBar));
}

// When one player's daze began and ended, in ticks of `frame.now`.
export class DazeClock {
  private start = NEVER;
  private end = NEVER;
  private beatsLeft = 0;
  private readonly daze: Daze = { since: NEVER, after: NEVER, beatsLeft: 0 };

  // Null once the daze has ended and its ending played out.
  update(state: SimState, player: PlayerState, frame: Frame): Daze | null {
    const { now, tempo } = frame;
    const left = dazeLeft(state, player, tempo);
    if (left !== null) {
      // A hit during the ending carries the same daze on, with the same three stars; one after it,
      // or before the daze began (a rewind), starts a new one.
      const over = this.end !== NEVER && (now - this.end) / tempo.ticksPerBeat > ENDING;
      if (this.start === NEVER || now < this.start || over) {
        this.start = now;
      }
      this.end = NEVER;
      this.beatsLeft = left;
    } else if (this.start !== NEVER && this.end === NEVER) {
      this.end = now;
    }
    if (this.start === NEVER || now < this.start) {
      this.reset();
      return null;
    }
    const after = this.end === NEVER ? NEVER : (now - this.end) / tempo.ticksPerBeat;
    if (after !== NEVER && (after < 0 || after > ENDING)) {
      this.reset();
      return null;
    }
    const daze = this.daze;
    daze.since = (now - this.start) / tempo.ticksPerBeat;
    daze.after = after;
    daze.beatsLeft = this.beatsLeft;
    return daze;
  }

  reset(): void {
    this.start = NEVER;
    this.end = NEVER;
  }
}

const smooth = (k: number): number => {
  const c = clamp01(k);
  return c * c * (3 - 2 * c);
};

const clung = (daze: Daze): boolean => daze.beatsLeft === Number.POSITIVE_INFINITY;

// How far the body drifts sideways (in body radii, toward its left) and turns, dazed.
export function sway(daze: Daze, tempo: Tempo, calm: boolean): { shift: number; turn: number } {
  if (calm) {
    return { shift: 0, turn: 0 };
  }
  const amplitude = clung(daze) ? CLING_SWAY : lerp(0.3, 0.75, share(daze, tempo));
  const width =
    amplitude * smooth(daze.since / FADE_IN) * (1 - smooth(Math.max(0, daze.after) / SHAKE));
  const ph = (daze.since * 2 * Math.PI) / PERIOD;
  // Two uneven waves, so the weave never repeats like a dance step; it leans where it drifts.
  const shift = (SIDE / DRAWN_RADIUS) * width * (Math.sin(ph) + 0.3 * Math.sin(2.3 * ph + 1));
  let turn = YAW * width * (Math.cos(ph) + 0.3 * Math.cos(2.3 * ph + 1));
  const shake = daze.after / SHAKE;
  if (shake > 0 && shake < 1) {
    turn += SHAKE_TURN * Math.sin(shake * 4 * Math.PI) * (1 - shake);
  }
  return { shift, turn };
}

// The crown of stars round one dazed player.
export class DazeMarks {
  private readonly marks = new Graphics();
  // The crown's angle, summed frame by frame so a change of pace never makes it jump.
  private angle = 0;
  // NEVER while hidden: a daze shown again is a new one, its crown starting from 0.
  private lastBeats = NEVER;

  constructor(parent: Container) {
    parent.addChild(this.marks);
    this.hide();
  }

  hide(): void {
    this.marks.clear();
    this.marks.visible = false;
    this.lastBeats = NEVER;
  }

  place(daze: Daze | null, x: number, y: number, radius: number, frame: Frame): void {
    if (daze === null) {
      this.hide();
      return;
    }
    const g = this.marks;
    g.clear();
    g.visible = true;
    g.position.set(x, y);
    g.scale.set(radius / DRAWN_RADIUS);
    const beats = frame.now / frame.tempo.ticksPerBeat;
    if (this.lastBeats === NEVER) {
      this.angle = 0;
    } else {
      // Clamped, so a rewind or a held bar never spins the crown.
      this.angle +=
        Math.min(Math.max(beats - this.lastBeats, 0), 0.5) * turns(daze, frame) * 2 * Math.PI;
    }
    this.lastBeats = beats;
    const ended = daze.after !== NEVER;
    const swell = frame.calm || ended ? 1 : 1 + 0.12 * (1 - (beats % 1)) ** 6;
    for (let i = 0; i < STARS; i++) {
      this.star(i, daze, swell, frame.calm);
    }
  }

  private star(i: number, daze: Daze, swell: number, calm: boolean): void {
    const a = this.angle + (i * 2 * Math.PI) / STARS;
    const sx = Math.cos(a) * ORBIT_X;
    const sy = Math.sin(a) * ORBIT_Y;
    const ended = daze.after !== NEVER;
    const pop = i < POPS.length ? POPS[i] : undefined;
    if (ended && pop !== undefined && daze.after >= pop[0]) {
      const k = clamp01((daze.after - pop[0]) / (pop[1] - pop[0]));
      if (k < 1) {
        this.shape(sx, sy, a, STAR_RADIUS * (1 + 0.5 * k), 1 - k * k);
        this.rays(sx, sy, k);
      }
      return;
    }
    if (ended && pop === undefined && daze.after >= BLINK[1]) {
      this.rays(sx, sy, clamp01((daze.after - BLINK[1]) / RAYS));
      return;
    }
    // Pops in where it sits on the crown, a little past full size first.
    const k = clamp01(daze.since / FADE_IN);
    const grow = smooth(k) + 0.3 * Math.sin(Math.PI * k);
    // The far side of the crown, up the screen, sits a little smaller and dimmer.
    const near = (Math.sin(a) + 1) / 2;
    let alpha = 0.85 + 0.15 * near;
    if (ended && daze.after >= BLINK[0]) {
      const k = (daze.after - BLINK[0]) / (BLINK[1] - BLINK[0]);
      alpha *= calm ? 1 - k : ((daze.after - BLINK[0]) * BLINKS) % 1 < 0.5 ? 1 : 0.2;
    }
    if (alpha > 0.01 && grow > 0.01) {
      this.shape(sx, sy, a, STAR_RADIUS * grow * swell * (0.86 + 0.14 * near), alpha);
    }
  }

  // A five-pointed star in a gold glow, outlined in ink so it reads on any floor or body.
  private shape(sx: number, sy: number, a: number, r: number, alpha: number): void {
    const g = this.marks;
    g.circle(sx, sy, r * 1.5).fill({ color: STAR_GLOW, alpha: 0.16 * alpha });
    g.circle(sx, sy, r * 1.15).fill({ color: STAR_GLOW, alpha: 0.3 * alpha });
    const points: number[] = [];
    for (let p = 0; p < 10; p++) {
      const q = -Math.PI / 2 + a * 0.5 + (p * Math.PI) / 5;
      const d = p % 2 === 1 ? r * 0.48 : r;
      points.push(sx + Math.cos(q) * d, sy + Math.sin(q) * d);
    }
    g.poly(points)
      .fill({ color: STAR_FILL, alpha })
      .stroke({ width: 1.4, color: INK, alpha, join: 'round' });
  }

  // Four white rays flying out of a star going out, k 0..1 over their life.
  private rays(sx: number, sy: number, k: number): void {
    const g = this.marks;
    const from = STAR_RADIUS * 0.5 + 4 * smooth(k);
    for (let r = 0; r < 4; r++) {
      const q = (r * Math.PI) / 2 + Math.PI / 4;
      g.moveTo(sx + Math.cos(q) * from, sy + Math.sin(q) * from)
        .lineTo(sx + Math.cos(q) * (from + 3.5), sy + Math.sin(q) * (from + 3.5))
        .stroke({ width: 1.6, color: 0xffffff, alpha: 0.9 * (1 - k), cap: 'round' });
    }
  }
}

// The crown's pace, in turns a beat: quick after a hit, slowing as a timed slow runs out, braking
// to a stop over the ending.
function turns(daze: Daze, { calm, tempo }: Frame): number {
  if (calm) {
    return CALM_TURNS;
  }
  const pace = lerp(TURNS[0], TURNS[1], share(daze, tempo)) + SPIN * Math.exp(-2 * daze.since);
  return daze.after === NEVER ? pace : pace * (1 - 0.8 * smooth(daze.after / BRAKE));
}
