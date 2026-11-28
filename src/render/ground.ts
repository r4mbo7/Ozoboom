import type { Container } from 'pixi.js';
import type { DecorId, SetDefinition } from '../data/types';
import type { SimState } from '../sim/state';
import type { Family, RenderContext } from './context';
import type { CoreLook } from './core-look';
import type { Frame } from './frame';
import { FULL_CLEARINGS, FULL_LOOKS } from './full';
import { releaseDrawing } from './util';
import { createFireflies } from './ground-fireflies';
import { LAKE_DECOR, type Layout, layoutGround } from './ground-layout';
import { createLake } from './ground-lake';
import { nearShown } from './stage-entry';

export interface Ground {
  readonly root: Container;
  // What the ground draws only as far as the game's view reaches: seen from the sky, its edges would
  // frame the arena, so the entry's dive brings it in only as the camera nears the arena.
  readonly near?: readonly Container[];
  draw(layout: Layout, seed: number): void;
  style(frame: Frame): void;
  update?(state: SimState, frame: Frame): void;
  destroy(): void;
}

export interface StageLook {
  readonly decor: DecorId;
  readonly cores: readonly CoreLook[];
  ground(parent: Container): Ground;
  families(ctx: RenderContext): Family[];
}

// Drawn once per arena and seed, white, then tinted with the hour: only the light moves on it.
export function createGround(ctx: RenderContext): Family {
  const parent = ctx.layers.ground;
  const lake = createLake(ctx, parent);
  const grounds = new Map<DecorId, Ground>([
    [LAKE_DECOR, lake],
    ...FULL_LOOKS.map((look): [DecorId, Ground] => [look.decor, look.ground(parent)]),
  ]);
  const fireflies = createFireflies(ctx, parent);
  // The ground a festival walks toward is drawn ahead, unseen.
  const drawn = new Map<DecorId, string>();
  let shownKey = '';
  let styledAt = Number.NaN;

  function groundOf(decor: DecorId): Ground {
    const ground = grounds.get(decor);
    if (ground === undefined) {
      throw new Error(`No ground for the decor ${decor}`);
    }
    return ground;
  }

  function layoutOf(set: SetDefinition, state: SimState): Layout {
    const clearings = state.festival === undefined ? [] : (FULL_CLEARINGS[set.id] ?? []);
    return layoutGround(state.seed, set.arena, clearings);
  }

  function drawAhead(set: SetDefinition, state: SimState, layout?: Layout): void {
    const key = `${set.id}:${String(state.seed)}:${String(state.festival !== undefined)}`;
    if (drawn.get(set.decor) !== key) {
      drawn.set(set.decor, key);
      groundOf(set.decor).draw(layout ?? layoutOf(set, state), state.seed);
    }
  }

  return {
    update(state: SimState, _alpha: number, frame: Frame): void {
      const { seed } = state;
      const { set, upcoming } = frame;
      const { decor } = set;
      const ground = groundOf(decor);
      if (upcoming !== undefined && upcoming.decor !== decor) {
        drawAhead(upcoming, state);
      }
      // A festival leaves stages behind: their grounds free their shapes until they come again.
      for (const [left, key] of drawn) {
        if (key !== '' && left !== decor && left !== upcoming?.decor) {
          releaseDrawing(groundOf(left).root);
          drawn.set(left, '');
        }
      }
      const key = `${set.id}:${String(seed)}:${String(state.festival !== undefined)}`;
      if (key !== shownKey) {
        shownKey = key;
        const layout = layoutOf(set, state);
        drawAhead(set, state, layout);
        for (const [id, { root }] of grounds) {
          root.visible = id === decor;
        }
        fireflies.draw(layout, seed);
        styledAt = Number.NaN;
      }
      if (frame.fraction !== styledAt) {
        styledAt = frame.fraction;
        ground.style(frame);
      }
      const near = nearShown(ctx.options.entry, performance.now());
      for (const layer of ground.near ?? []) {
        layer.alpha = near;
      }
      ground.update?.(state, frame);
      fireflies.update(frame, decor === LAKE_DECOR ? lake.wake() : undefined);
    },
    destroy(): void {
      parent.destroy({ children: true });
      for (const ground of grounds.values()) {
        ground.destroy();
      }
    },
  };
}
