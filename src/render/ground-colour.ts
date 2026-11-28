import { type Container, Graphics, Sprite } from 'pixi.js';
import { type ColourPose, DEPTH, EMBER, depthOf, veilOf } from './ground-colour-pose';
import { SKY_REACH } from './ground-layout';
import { type Shape, paint } from './paint';
import { mixColor } from './palette';

const WHITE = 0xffffff;
const BLACK = 0x000000;
const FRONT_SIZE = 256;
const GLOW_SIZE = 128;
// The front's rim, a touch whiter than its hue.
const RIM_WHITE = 0.15;

// A soft disc, full at its centre, gone at its edge.
function paintGlow(): Shape {
  const outer = GLOW_SIZE / 2;
  return paint(GLOW_SIZE, GLOW_SIZE, outer, (ctx) => {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, outer);
    gradient.addColorStop(0, 'rgb(255 255 255 / 1)');
    gradient.addColorStop(1, 'rgb(255 255 255 / 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(-outer, -outer, GLOW_SIZE, GLOW_SIZE);
  });
}

// A disc holding the deep stain of the magenta the depth was set on, edged with a brighter rim: the front's moving edge.
function paintFront(): Shape {
  const outer = FRONT_SIZE / 2;
  return paint(FRONT_SIZE, FRONT_SIZE, outer, (ctx) => {
    const deep = Math.round(255 * DEPTH);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, outer);
    gradient.addColorStop(0, `rgb(${String(deep)} ${String(deep)} ${String(deep)} / 1)`);
    gradient.addColorStop(0.8, `rgb(${String(deep)} ${String(deep)} ${String(deep)} / 1)`);
    gradient.addColorStop(0.96, 'rgb(255 255 255 / 1)');
    gradient.addColorStop(1, 'rgb(255 255 255 / 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 0, outer, 0, Math.PI * 2);
    ctx.fill();
  });
}

// The veil and the drop's front over the lawn, the break's ember over the floor: drawn once per
// floor, then only tinted, faded and scaled (K3). No blend mode, no filter.
export function createGroundColour(
  underFloor: Container,
  overFloor: Container,
  glowShape: Shape = paintGlow(),
  frontShape: Shape = paintFront(),
) {
  const veil = new Graphics();
  veil.visible = false;
  const ember = new Sprite(glowShape.texture);
  const front = new Sprite(frontShape.texture);
  for (const sprite of [ember, front]) {
    sprite.anchor.set(0.5);
    sprite.visible = false;
  }
  underFloor.addChild(veil, front);
  overFloor.addChild(ember);
  ember.tint = EMBER;
  let reach = 0;
  let floorRadius = 0;

  return {
    draw(width: number, height: number, cx: number, cy: number, radius: number): void {
      reach = Math.hypot(cx, cy);
      floorRadius = radius;
      veil
        .clear()
        .rect(-SKY_REACH, -SKY_REACH, width + 2 * SKY_REACH, height + 2 * SKY_REACH)
        .fill(WHITE);
      ember.position.set(cx, cy);
      front.position.set(cx, cy);
    },
    update(pose: ColourPose): void {
      const { color, alpha } = veilOf(pose);
      veil.visible = alpha > 0.002;
      veil.tint = color;
      veil.alpha = alpha;
      ember.visible = pose.ember > 0.002;
      ember.alpha = Math.min(1, pose.ember);
      ember.scale.set((pose.emberSize * floorRadius) / glowShape.radius);
      const shown = pose.front;
      front.visible = shown !== null && shown.radius > 0;
      if (shown !== null && front.visible) {
        // The disc's inside holds the hue's deep stain; its rim, a touch whiter, rides the edge.
        front.tint = mixColor(
          BLACK,
          mixColor(pose.hue, WHITE, RIM_WHITE),
          depthOf(pose.hue) / DEPTH,
        );
        front.alpha = Math.min(1, shown.disc);
        front.scale.set((shown.radius * reach) / frontShape.radius);
      }
    },
    destroy(): void {
      glowShape.texture.destroy(true);
      frontShape.texture.destroy(true);
    },
  };
}
