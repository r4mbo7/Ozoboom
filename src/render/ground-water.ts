import { Graphics, type Container, type Sprite } from 'pixi.js';
import { nextFloat, seedRng } from '../shared/prng';
import { clamp01, frac, lerp, smoothstep } from '../shared/scalar';
import type { SimState } from '../sim/state';
import type { RenderContext } from './context';
import type { Frame } from './frame';
import { shoreAt } from '../sim/shore';
import { LAKE_SKY_MIX, type Layout, SKY_REACH } from './ground-layout';
import type { WakePose } from './ground-wake';
import { type PixiPalette, mixColor } from './palette';
import { add, lookup, setTint } from './util';

const WHITE = 0xffffff;
const REFLECT_REACH = 240;
const REFLECTED_PLAYERS = 4;
// At the drop, copies of the shore drift this far into the lake, one leaving every 4/3 beats.
const ECHOES = 3;
const ECHO_DRIFT = 125;
const ECHO_BEATS = 4;

export function lakeTint(palette: PixiPalette): number {
  return mixColor(palette.turquoise, palette.solClair, LAKE_SKY_MIX);
}

export function createWater(ctx: RenderContext, parent: Container) {
  const { textures: t } = ctx;
  const lake = new Graphics();
  const ripples = new Graphics();
  const echoes = Array.from({ length: ECHOES }, () => new Graphics());
  const shore = new Graphics();
  const shoreLight = new Graphics();
  parent.addChild(lake, ripples, ...echoes, shore, shoreLight);
  const lines = [shore, ...echoes, shoreLight];
  const playerReflections: Sprite[] = [];
  for (let index = 0; index < REFLECTED_PLAYERS; index += 1) {
    playerReflections.push(add(parent, t.players.shoulders));
  }
  for (const sprite of playerReflections) {
    sprite.visible = false;
  }
  let layout: Layout | null = null;

  return {
    draw(next: Layout, seed: number): void {
      layout = next;
      const { height } = next.arena;
      const contour: number[] = [];
      for (let y = -SKY_REACH; y <= height + SKY_REACH; y += 20) {
        contour.push(shoreAt(next, y), y);
      }
      lake
        .clear()
        .poly([-SKY_REACH, -SKY_REACH, ...contour, -SKY_REACH, height + SKY_REACH])
        .fill(WHITE);
      shore.clear().poly(contour, false).stroke({ width: 14, color: WHITE, alpha: 0.18 });
      shore.poly(contour, false).stroke({ width: 3, color: WHITE, alpha: 0.7 });
      shoreLight.clear().poly(contour, false).stroke({ width: 3, color: WHITE });
      for (const echo of echoes) {
        echo.clear().poly(contour, false).stroke({ width: 1, color: WHITE });
      }
      ripples.clear();
      const rng = seedRng((seed + 31) >>> 0);
      for (let index = 0; index < 18; index += 1) {
        const y = nextFloat(rng) * height;
        const x = nextFloat(rng) * Math.max(shoreAt(next, y) - 50, 10);
        const span = 20 + nextFloat(rng) * 40;
        ripples
          .moveTo(x, y)
          .bezierCurveTo(x + span * 0.3, y - 5, x + span * 0.7, y + 5, x + span, y);
      }
      ripples.stroke({ width: 1.5, color: WHITE, alpha: 0.35 });
    },
    style(frame: Frame): void {
      const { palette } = frame;
      lake.tint = lakeTint(palette);
      lake.alpha = 0.92;
      shore.tint = palette.turquoise;
      for (const piece of [...echoes, shoreLight]) {
        piece.tint = palette.turquoise;
      }
      ripples.tint = palette.texte;
      ripples.alpha = 0.3;
    },
    // The ground's colour at the break and the drop (#542), over the tints of the hour.
    shade(water: number, line: number, ripple: number): void {
      setTint(lake, water);
      setTint(ripples, ripple);
      for (const piece of lines) {
        setTint(piece, line);
      }
    },
    // The shore keeps its drawn shape: its copies slide out and it brightens with the lows.
    wake({ strength, lows, beats }: WakePose): void {
      const swell = strength * lows;
      shoreLight.alpha = 0.35 * swell;
      shoreLight.visible = swell > 0;
      echoes.forEach((echo, index) => {
        const out = frac(beats / ECHO_BEATS + index / ECHOES);
        echo.x = -ECHO_DRIFT * out;
        echo.alpha = smoothstep(clamp01(out / 0.2)) * (1 - out) * (0.05 + 0.3 * lows) * strength;
        echo.visible = echo.alpha > 0.002;
      });
    },
    update(state: SimState, frame: Frame): void {
      if (layout === null) {
        return;
      }
      const quiet = frame.calm;
      const shimmer = quiet ? 1 : 0.85 + 0.15 * Math.sin(frame.now * 0.09);
      let used = 0;
      for (const player of state.players) {
        const sprite = playerReflections[used];
        const edge = shoreAt(layout, player.y);
        const inside = lerp(player.prevX, player.x, 0.5) - edge;
        if (sprite === undefined || player.downed || inside > REFLECT_REACH) {
          continue;
        }
        used += 1;
        const size = player.radius / t.players.shoulders.radius;
        sprite.visible = true;
        setTint(sprite, frame.palette[lookup(ctx.classTokens, player.classId, 'class')]);
        sprite.position.set(
          edge - Math.max(inside, 0) * 0.8,
          player.y + (quiet ? 0 : Math.sin(frame.now * 0.07 + player.id) * 2),
        );
        sprite.scale.set(-size, -size);
        sprite.alpha = 0.3 * (1 - inside / REFLECT_REACH) * shimmer;
      }
      for (let index = used; index < playerReflections.length; index += 1) {
        const sprite = playerReflections[index];
        if (sprite !== undefined) {
          sprite.visible = false;
        }
      }
    },
  };
}
