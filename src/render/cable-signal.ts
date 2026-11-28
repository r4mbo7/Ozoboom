import { type Container, MeshRope, Point, Texture } from 'pixi.js';
import { MAIN_STAGE } from '../data/sets';
import { clamp01, smoothstep } from '../shared/scalar';
import type { Tempo } from '../shared/tempo';
import type { TrackScore } from '../shared/track-score';
import type { SimState, SpeakerState } from '../sim/state';
import type { Frame } from './frame';
import { type MusicNow, musicAt } from './music-at';
import { WHITE, paint, type Shape } from './paint';
import { type CablePath, alongCable, cablePath, ofSpeaker } from './speaker-kit';
import { setTint } from './util';

// The stem of a plugged speaker, running along its cable to the stage as an oscilloscope trace (R4
// of docs/plans/main-stage-music.md, `.lavish/main-stage-music/parts/speakers-b.html`).

// One sine of a trace: its share of the swing, its count over one waveform, and how fast it turns
// on itself, in radians per second, so that the shape breathes as it runs.
type Wave = readonly [share: number, count: number, turn: number];

export interface CableVoice {
  // The length of one waveform along the cable, and the beats it takes to run that far.
  readonly length: number;
  readonly beats: number;
  // How far the trace swings off the cable at full level, and its line's width.
  readonly swing: number;
  readonly width: number;
  readonly waves: readonly Wave[];
}

// Sub fat slow lobes, Forest fine and jagged, Chill Dome one slow round curve, Cercle Acid a quick
// squelch.
export const CABLE_VOICES: Readonly<Record<string, CableVoice>> = {
  sub: {
    length: 600,
    beats: 4,
    swing: 28,
    width: 3.2,
    waves: [
      [0.8, 4, 0.5],
      [0.2, 7, 0],
    ],
  },
  foret: {
    length: 560,
    beats: 3,
    swing: 16,
    width: 1.7,
    waves: [
      [0.5, 9, -1.6],
      [0.5, 17, 2.3],
    ],
  },
  'dome-chill': {
    length: 900,
    beats: 8,
    swing: 26,
    width: 2.3,
    waves: [
      [0.7, 3, 0.3],
      [0.3, 7, -0.5],
    ],
  },
  'cercle-acid': {
    length: 420,
    beats: 2,
    swing: 18,
    width: 2,
    waves: [
      [0.6, 6, 1.2],
      [0.4, 11, -0.8],
    ],
  },
};

// The trace's soft halo, as wide as this many line widths.
const SIGNAL_GLOW = 3.4;
export const SIGNAL_POINTS = 60;
const SIGNAL_ALPHA = { from: 0.3, level: 0.7 };
const STRIP_LENGTH = 4;
const FINE = 2;
// The drawings of some speakers reach past their radius: the trace lies flat under them.
const BODY_REACH = 1.4;
// Flat where it reaches the stage, and where it leaves the speaker's body, over this much.
const TAPER = { core: 22, speaker: 20 };
const TAU = Math.PI * 2;

// The trace's shape at `distance` from the stage end of the cable, from -1 to 1: it runs toward the
// stage one waveform every `beats` beats.
export function signalAt(voice: CableVoice, distance: number, tick: number, tempo: Tempo): number {
  const beats = (tick - tempo.originTick) / tempo.ticksPerBeat;
  const seconds = (beats * 60) / tempo.bpm;
  const angle = (TAU * (distance + (beats / voice.beats) * voice.length)) / voice.length;
  let shape = 0;
  for (const [share, count, turn] of voice.waves) {
    shape += share * Math.sin(count * angle + turn * seconds);
  }
  return shape;
}

// How far the trace swings at `level`, the stem's from 0 to 1: a quiet stem lies near flat.
export function signalSwing(voice: CableVoice, level: number): number {
  const loud = clamp01(level);
  return voice.swing * loud * (0.45 + 0.55 * loud);
}

// Lays `points` on the cable, from the speaker's centre to the stage end, each pushed across it by
// the trace: flat at both ends, and under the speaker's body, `under` off its centre.
export function traceCable(
  points: readonly Point[],
  path: CablePath,
  under: number,
  voice: CableVoice,
  level: number,
  tick: number,
  tempo: Tempo,
): void {
  const length = Math.hypot(path.x1 - path.x0, path.y1 - path.y0);
  const swing = signalSwing(voice, level);
  const last = points.length - 1;
  for (const [index, point] of points.entries()) {
    const s = index / last;
    const r = 1 - s;
    const tx = 2 * (r * (path.bendX - path.x0) + s * (path.x1 - path.bendX));
    const ty = 2 * (r * (path.bendY - path.y0) + s * (path.y1 - path.bendY));
    const tl = Math.hypot(tx, ty) || 1;
    const toCore = r * length;
    const taper =
      smoothstep(clamp01(toCore / TAPER.core)) *
      smoothstep(clamp01((length - toCore - under) / TAPER.speaker));
    const off = swing === 0 ? 0 : signalAt(voice, toCore, tick, tempo) * taper * swing;
    const at = alongCable(path, s);
    point.set(at.x - (ty / tl) * off, at.y + (tx / tl) * off);
  }
}

// Across a rope, a line at full alpha in a soft halo, one per voice.
export function signalStrips(): Readonly<Record<string, Shape>> {
  return Object.fromEntries(
    Object.entries(CABLE_VOICES).map(([id, { width }]) => {
      const height = Math.ceil(width * SIGNAL_GLOW);
      const strip = paint(
        STRIP_LENGTH,
        height,
        height / 2,
        (ctx) => {
          const halo = ctx.createLinearGradient(0, -height / 2, 0, height / 2);
          halo.addColorStop(0, 'rgb(255 255 255 / 0)');
          halo.addColorStop(0.5, 'rgb(255 255 255 / 0.3)');
          halo.addColorStop(1, 'rgb(255 255 255 / 0)');
          ctx.fillStyle = halo;
          ctx.fillRect(-STRIP_LENGTH / 2, -height / 2, STRIP_LENGTH, height);
          ctx.fillStyle = WHITE;
          ctx.fillRect(-STRIP_LENGTH / 2, -width / 2, STRIP_LENGTH, width);
        },
        FINE,
      );
      return [id, strip];
    }),
  );
}

export interface CableSignal {
  readonly rope: MeshRope;
  readonly points: readonly Point[];
  readonly strips: Readonly<Record<string, Shape>>;
}

// The trace takes the cable's place, under the speaker's body.
export function addSignal(cable: Container, strips: Readonly<Record<string, Shape>>): CableSignal {
  const layer = cable.parent;
  if (layer === null) {
    throw new Error('The cable is not on a layer yet');
  }
  const points = Array.from({ length: SIGNAL_POINTS }, () => new Point());
  const rope = new MeshRope({ texture: Texture.EMPTY, points });
  rope.visible = false;
  layer.addChildAt(rope, layer.getChildIndex(cable) + 1);
  return { rope, points, strips };
}

// What the cables read this frame: the music on the Main stage, out of calm mode; null elsewhere.
export function cableMusic(
  score: TrackScore | null | undefined,
  state: SimState,
  frame: Frame,
): MusicNow | null {
  return frame.calm || frame.set.id !== MAIN_STAGE.id
    ? null
    : musicAt(score ?? null, frame.set, state.set, state.tick, frame.tempo);
}

// Runs the stem of a speaker along its cable at the level the score gives it, or the music's mids
// for a speaker without a stem; hidden without music. Says whether it runs.
export function traceSignal(
  signal: CableSignal,
  speaker: SpeakerState,
  state: SimState,
  music: MusicNow | null,
  color: number,
  frame: Frame,
): boolean {
  const { rope } = signal;
  rope.visible = music !== null;
  if (music === null) {
    return false;
  }
  const level = music.stems[speaker.id] ?? music.mids;
  const voice = ofSpeaker(CABLE_VOICES, speaker.id, 'cable voice');
  const path = cablePath(speaker, state.core);
  const under = speaker.radius * BODY_REACH;
  traceCable(signal.points, path, under, voice, level, frame.now, frame.tempo);
  rope.texture = ofSpeaker(signal.strips, speaker.id, 'cable signal').texture;
  setTint(rope, color);
  rope.alpha = SIGNAL_ALPHA.from + SIGNAL_ALPHA.level * level;
  return true;
}
