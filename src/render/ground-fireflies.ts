import type { Container, Sprite } from 'pixi.js';
import { nextFloat, seedRng } from '../shared/prng';
import { clamp01, smoothstep } from '../shared/scalar';
import type { RenderContext } from './context';
import type { Frame } from './frame';
import type { Layout } from './ground-layout';
import { RESTING, type WakePose } from './ground-wake';
import { MAX_FIREFLIES, firefliesAt, fireflyLevel } from './ground-sun';
import { add, setTint } from './util';

const TAU = Math.PI * 2;
// At the drop, about this share of the fireflies flare with the highs, others each half beat.
const FLARING = 0.12;

// Whether a firefly is among those that flare in the half beat `slot`: the same on every machine.
function flaring(index: number, slot: number): boolean {
  const hash = Math.sin((index + 1) * 12.9898 + slot * 78.233) * 43758.5453;
  return hash - Math.floor(hash) < FLARING;
}

interface Firefly {
  readonly sprite: Sprite;
  readonly homeX: number;
  readonly homeY: number;
  readonly reachX: number;
  readonly reachY: number;
  readonly phase: readonly [number, number, number];
  readonly rate: readonly [number, number, number];
}

export function createFireflies(ctx: RenderContext, parent: Container) {
  let flies: Firefly[] = [];

  return {
    draw(layout: Layout, seed: number): void {
      for (const { sprite } of flies) {
        sprite.destroy();
      }
      const { width, height } = layout.arena;
      const rng = seedRng((seed + 104729) >>> 0);
      const lakeEdge = layout.shoreBase * 0.6;
      flies = Array.from({ length: MAX_FIREFLIES }, () => {
        const sprite = add(parent, ctx.textures.halo);
        sprite.blendMode = 'add';
        sprite.visible = false;
        return {
          sprite,
          homeX: lakeEdge + nextFloat(rng) * (width - lakeEdge),
          homeY: nextFloat(rng) * height,
          reachX: 25 + nextFloat(rng) * 50,
          reachY: 20 + nextFloat(rng) * 40,
          phase: [nextFloat(rng) * TAU, nextFloat(rng) * TAU, nextFloat(rng) * TAU],
          rate: [
            0.004 + nextFloat(rng) * 0.01,
            0.024 + nextFloat(rng) * 0.01,
            0.044 + nextFloat(rng) * 0.01,
          ],
        };
      });
    },
    update(frame: Frame, wake: WakePose = RESTING): void {
      const shown = firefliesAt(frame.fraction, frame.calm);
      const level = fireflyLevel(frame.fraction);
      const { now } = frame;
      const high = wake.strength * smoothstep(clamp01((wake.highs - 0.25) / 0.55));
      const slot = Math.floor(wake.beats * 2 + 0.5);
      for (const [index, fly] of flies.entries()) {
        const { sprite } = fly;
        sprite.visible = index < shown;
        if (!sprite.visible) {
          continue;
        }
        setTint(sprite, frame.palette.or);
        sprite.position.set(
          fly.homeX + Math.sin(now * fly.rate[0] + fly.phase[0]) * fly.reachX,
          fly.homeY + Math.cos(now * fly.rate[1] + fly.phase[1]) * fly.reachY,
        );
        const blink = 0.5 + 0.5 * Math.sin(now * fly.rate[2] * 3 + fly.phase[2]);
        const flare = high > 0 && flaring(index, slot) ? high : 0;
        const rest = 0.5 + 0.5 * blink;
        sprite.scale.set((0.12 + 0.1 * blink) * (1 + 0.8 * flare));
        sprite.alpha = level * (rest + (1 - rest) * flare);
      }
    },
  };
}
