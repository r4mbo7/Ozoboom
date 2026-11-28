import { Container, Graphics, type Sprite } from 'pixi.js';
import type { SimState } from '../sim/state';
import type { Frame } from './frame';
import {
  DARK,
  FIRST_SIDES,
  type FigureClock,
  type FigureLine,
  GUIDE,
  LAST_SIDES,
  SHAPES,
  floorFigure,
} from './ground-figure-pose';
import { type Shape } from './paint';
import { softDisc } from './ground-paint';
import { mixColor } from './palette';
import { add } from './util';
import { litShare, stageColor } from './vu-meter';

// The floor figure's strokes and dots are finer than the floor's rosette, and it lights at three
// fifths of the mockup's strength, in the stage's life colour lightened: a decoration that never
// outshines the game.
const TAU = Math.PI * 2;
const WHITE = 0xffffff;
const TOP = -Math.PI / 2;
// In world pixels, a touch finer than the rosette's petals; the dot is a light on the line, no wider.
const LINE = 1.2;
const TRAIL_STEPS = 6;
const TRAIL_ALPHA = 0.11;
const DOT_RADIUS = LINE / 2;
const DOT_GLOW = 4;
const GLOW_ALPHA = 0.4;
const VERTEX_RADIUS = LINE / 2;
const VERTEX_FLARE_RADIUS = 0.3;
const VERTEX_GLOW = 2;
const VERTEX_FLARE_GLOW = 3;
const STRENGTH = 0.6;
// How far the life colour leans toward `texte`: light at night, still readable by day.
const LIGHTEN = 0.45;

function vertexAt(index: number, sides: number, radius: number): [number, number] {
  const angle = TOP + (index / sides) * TAU;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}

function fade(target: Container, alpha: number): void {
  target.alpha = alpha;
  target.visible = alpha > 0.002;
}

// A line drawn twice: at rest, and lit over it.
function lineViews(parent: Container): [Graphics, Graphics] {
  const views: [Graphics, Graphics] = [new Graphics(), new Graphics()];
  parent.addChild(...views);
  return views;
}

function showLine([rest, lit]: readonly Graphics[], line: FigureLine): void {
  if (rest) fade(rest, STRENGTH * line.rest);
  if (lit) fade(lit, STRENGTH * line.lit);
}

// Drawn once per floor, then only faded, scaled, turned and moved; the circle and the dot's trail,
// a handful of strokes, are redrawn as they change.
// What the figure reads of the game: the set's clock, and the stage's life for its colour.
export type FigureState = FigureClock & {
  readonly core: Pick<SimState['core'], 'hp' | 'maxHp'>;
};

export function createFloorFigure(parent: Container, disc: Shape = softDisc()) {
  const root = new Container();
  parent.addChild(root);
  const shapes = Array.from({ length: SHAPES }, (_, shape) => FIRST_SIDES + shape);
  const polygons = shapes.map(() => lineViews(root));
  const circle = lineViews(root);
  const edges = shapes.map(() => new Graphics());
  root.addChild(...edges);
  const glows: Sprite[] = [];
  const vertices = Array.from({ length: LAST_SIDES }, () => {
    const glow = add(root, disc);
    glows.push(glow);
    const dot = new Graphics();
    root.addChild(dot);
    return { glow, dot };
  });
  const trail = new Graphics();
  root.addChild(trail);
  const dotGlow = add(root, disc);
  glows.push(dotGlow);
  const dot = new Graphics();
  root.addChild(dot);
  const tinted = [...polygons.flat(), ...circle, ...edges, ...glows, trail, dot];
  let floor = 0;
  let drawnCircle = -1;

  const strokeLines = (views: readonly Graphics[], draw: (view: Graphics) => Graphics): void => {
    for (const view of views) {
      draw(view.clear()).stroke({ width: LINE, color: WHITE });
    }
  };

  return {
    draw(cx: number, cy: number, floorRadius: number): void {
      floor = floorRadius;
      drawnCircle = -1;
      root.position.set(cx, cy);
      shapes.forEach((sides, shape) => {
        const corners = Array.from({ length: sides }, (_, index) =>
          vertexAt(index, sides, GUIDE * floor),
        );
        strokeLines(polygons[shape] ?? [], (view) => view.poly(corners.flat()));
        edges[shape]
          ?.clear()
          .moveTo(...vertexAt(-1, sides, GUIDE * floor))
          .lineTo(...vertexAt(0, sides, GUIDE * floor))
          .stroke({ width: LINE, color: WHITE, cap: 'round' });
      });
      for (const view of [...polygons.flat(), ...circle]) {
        view.scale.set(1);
      }
      for (const { dot: vertex } of vertices) {
        vertex.clear().circle(0, 0, 1).fill(WHITE);
      }
      dot.clear().circle(0, 0, DOT_RADIUS).fill(WHITE);
      dotGlow.scale.set(DOT_GLOW / disc.radius);
    },
    update(state: FigureState, frame: Frame): void {
      const pose = floorFigure(
        state,
        frame.now,
        frame.tempo,
        frame.set.tiers[state.set.tier],
        frame,
      );
      const radius = pose.radius * floor;
      const { palette } = frame;
      const light = mixColor(stageColor(palette, litShare(state.core)), palette.texte, LIGHTEN);
      for (const view of tinted) {
        view.tint = light;
      }
      polygons.forEach((views, shape) => {
        showLine(views, pose.polygons[shape] ?? DARK);
        for (const view of views) {
          view.scale.set(pose.radius / GUIDE);
        }
      });
      showLine(circle, pose.circle);
      if (pose.circle.rest + pose.circle.lit > 0 && radius !== drawnCircle) {
        drawnCircle = radius;
        strokeLines(circle, (view) => view.circle(0, 0, radius));
      }
      edges.forEach((view, shape) => {
        const sides = shapes[shape] ?? FIRST_SIDES;
        fade(view, sides === pose.sides ? pose.edge.alpha : 0);
        view.rotation = (pose.edge.index / sides) * TAU;
      });
      vertices.forEach(({ glow, dot: vertex }, index) => {
        const flare = pose.flares[index];
        if (flare === undefined || pose.vertices <= 0) {
          fade(glow, 0);
          fade(vertex, 0);
          return;
        }
        const [x, y] = vertexAt(index, pose.sides, radius);
        vertex.position.set(x, y);
        vertex.scale.set(VERTEX_RADIUS + VERTEX_FLARE_RADIUS * flare);
        vertex.tint = light;
        fade(vertex, STRENGTH * (0.55 + 0.45 * flare) * pose.vertices);
        glow.position.set(x, y);
        glow.scale.set((VERTEX_GLOW + VERTEX_FLARE_GLOW * flare) / disc.radius);
        fade(glow, GLOW_ALPHA * flare * pose.vertices);
      });
      const angle = TOP + pose.dot.angle;
      const [x, y] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      fade(dot, pose.dot.alpha);
      dot.position.set(x, y);
      fade(dotGlow, GLOW_ALPHA * pose.dot.alpha);
      dotGlow.position.set(x, y);
      trail.clear();
      trail.visible = pose.dot.alpha > 0;
      if (pose.dot.alpha > 0) {
        for (let step = 0; step < TRAIL_STEPS; step++) {
          const from = angle - pose.dot.trail * (1 - step / TRAIL_STEPS);
          trail
            .moveTo(Math.cos(from) * radius, Math.sin(from) * radius)
            .arc(0, 0, radius, from, angle)
            .stroke({
              width: LINE,
              color: WHITE,
              alpha: TRAIL_ALPHA * pose.dot.alpha,
              cap: 'round',
            });
        }
      }
    },
  };
}
