import { Container, Graphics, type Texture, TilingSprite } from 'pixi.js';
import type { SimState } from '../sim/state';
import type { RenderContext } from './context';
import type { Frame } from './frame';
import { createFloorFigure } from './ground-figure';
import { type Layout, SKY_REACH, SOL_CLAIR_SHARE } from './ground-layout';
import { grainTile, patchTile } from './ground-paint';
import { createGroundColour } from './ground-colour';
import {
  type ColourPose,
  deepHue,
  groundColour,
  lightOf,
  playerHues,
  shade,
  waterOf,
} from './ground-colour-pose';
import { createTrees, lakeTone } from './ground-trees';
import { RESTING, type WakePose, createFloorWake, groundWake } from './ground-wake';
import { clamp01 } from '../shared/scalar';
import { createWater, lakeTint } from './ground-water';
import { musicAt } from './music-at';
import { edgesShown } from './stage-entry';

const TAU = Math.PI * 2;
const WHITE = 0xffffff;

export function createLake(ctx: RenderContext, parent: Container) {
  const root = new Container();
  parent.addChild(root);
  const surface = new Graphics();
  const patches = new TilingSprite();
  const grain = new TilingSprite();
  const veiled = new Container();
  const swells = new Container();
  root.addChild(surface, patches, grain, veiled, swells);
  const water = createWater(ctx, root);
  const floor = new Graphics();
  const lines = new Graphics();
  const petals = new Graphics();
  const border = new Graphics();
  const coloured = new Container();
  const lit = new Container();
  root.addChild(floor, lines, petals, coloured, lit);
  const wake = createFloorWake(swells, lit);
  const colour = createGroundColour(veiled, coloured);
  let pose = RESTING;
  // The tints of the hour, which the break's night and the drop's hue shade every frame.
  let hour = {
    floor: WHITE,
    lines: WHITE,
    petals: WHITE,
    leaf: WHITE,
    rim: WHITE,
    lake: WHITE,
    ripples: WHITE,
  };
  let shaded: ColourPose | null = null;
  let roster = '';
  let hues = playerHues([]);
  const figure = createFloorFigure(root);
  root.addChild(border);
  const trees = createTrees(root);
  let tiles: Texture[] = [];

  function release(): void {
    for (const texture of tiles) {
      texture.destroy(true);
    }
    tiles = [];
  }

  return {
    root,
    draw(layout: Layout, seed: number): void {
      const { width, height } = layout.arena;
      surface
        .clear()
        .rect(-SKY_REACH, -SKY_REACH, width + 2 * SKY_REACH, height + 2 * SKY_REACH)
        .fill(WHITE);
      release();
      for (const [tiling, texture] of [
        [patches, patchTile(seed)],
        [grain, grainTile(seed)],
      ] as const) {
        tiles.push(texture);
        tiling.texture = texture;
        tiling.position.set(-SKY_REACH);
        tiling.tilePosition.set(SKY_REACH);
        tiling.width = width + 2 * SKY_REACH;
        tiling.height = height + 2 * SKY_REACH;
      }

      const cx = width / 2;
      const cy = height / 2;
      const radius = layout.floorRadius;
      floor.clear().circle(cx, cy, radius).fill({ color: WHITE, alpha: SOL_CLAIR_SHARE.floor });
      floor.circle(cx, cy, radius).stroke({ width: 3, color: WHITE, alpha: 0.5 });
      lines.clear();
      for (let ring = 1; ring <= 4; ring += 1) {
        lines.circle(cx, cy, (radius * ring) / 4);
      }
      lines.stroke({ width: 2, color: WHITE, alpha: 0.12 });
      petals.clear();
      for (let petal = 0; petal < 12; petal += 1) {
        const angle = (petal / 12) * TAU;
        petals.circle(
          cx + Math.cos(angle) * radius * 0.5,
          cy + Math.sin(angle) * radius * 0.5,
          radius * 0.5,
        );
      }
      petals.stroke({ width: 1.5, color: WHITE, alpha: 0.14 });
      wake.draw(cx, cy, radius, Math.hypot(cx, cy));
      colour.draw(width, height, cx, cy, radius);
      figure.draw(cx, cy, radius);
      border.clear().rect(0, 0, width, height).stroke({ width: 14, color: WHITE, alpha: 0.08 });
      border.rect(0, 0, width, height).stroke({ width: 3, color: WHITE, alpha: 0.6 });

      water.draw(layout, seed);
      trees.draw(layout.trees);
    },
    style(frame: Frame): void {
      const { palette, light } = frame;
      surface.tint = palette.solClair;
      surface.alpha = SOL_CLAIR_SHARE.lawn;
      patches.tint = palette.solClair;
      patches.alpha = (SOL_CLAIR_SHARE.tufts - SOL_CLAIR_SHARE.lawn) / 0.5;
      grain.tint = palette.or;
      grain.alpha = light.additive ? 0.16 : 0.24;
      border.tint = palette.turquoise;
      const tone = lakeTone(frame);
      hour = {
        floor: palette.solClair,
        lines: palette.turquoise,
        petals: palette.or,
        leaf: tone.leaf,
        rim: tone.rim,
        lake: lakeTint(palette),
        ripples: palette.texte,
      };
      shaded = null;
      wake.style(frame);
      water.style(frame);
      trees.style(frame, tone);
    },
    update(state: SimState, frame: Frame): void {
      // The arena's edge exists only in the game's view: none seen from the sky.
      border.alpha = edgesShown(ctx.options.entry, performance.now());
      figure.update(state, frame);
      const score = ctx.options.score ?? null;
      const heard = musicAt(score, frame.set, state.set, frame.now, frame.tempo);
      const music = (tick: number) =>
        tick === frame.now ? heard : musicAt(score, frame.set, state.set, tick, frame.tempo);
      pose = groundWake(state, frame.now, frame.tempo, music, frame.calm);
      wake.update(pose);
      const classes = state.players.map((player) => player.classId).join(',');
      if (classes !== roster) {
        roster = classes;
        hues = playerHues(classes === '' ? [] : classes.split(','));
      }
      const tint = groundColour(
        state,
        frame.now,
        frame.tempo,
        frame.set.tiers[state.set.tier],
        heard.sinceKick,
        frame,
        hues,
      );
      colour.update(tint);
      if (tint !== shaded) {
        shaded = tint;
        const deep = deepHue(tint.hue);
        floor.tint = shade(hour.floor, tint, deep);
        lines.tint = shade(hour.lines, tint, tint.hue);
        petals.tint = shade(hour.petals, tint, tint.hue);
        wake.tint(lightOf(hour.petals, tint));
        trees.shade(shade(hour.leaf, tint, deep), lightOf(hour.rim, tint));
        water.shade(
          waterOf(hour.lake, tint, deep),
          waterOf(hour.lines, tint),
          shade(hour.ripples, tint, deep),
        );
      }
      water.wake(pose);
      trees.breathe(pose.strength * clamp01((pose.mids - 0.2) / 0.7), pose.beats);
      water.update(state, frame);
    },
    // The fireflies fly over every stage: the Main stage's flare at its drop.
    wake: (): WakePose => pose,
    destroy(): void {
      wake.destroy();
      colour.destroy();
      trees.destroy();
      release();
    },
  };
}
