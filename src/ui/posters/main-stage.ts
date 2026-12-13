import { clamp01, frac, lerp, smoothstep } from '../../shared/scalar';
import { SUN_PALETTES } from '../../shared/palette';
import {
  type Box,
  type NameGap,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  type Pen,
  type Point,
  type PosterWords,
  TAU,
  pulse,
  rgba,
} from './pen';
import { type PsycheInks, psychePoster } from './psyche';
import { StillLayer } from './still';
import { seeded, sunCircles, sunFrame, sunRays, sunRing, sunTexts } from './sun';

const W = POSTER_WIDTH;
const H = POSTER_HEIGHT;

// The sun's centre on the horizon, and its radius.
const SUN_X = W / 2;
const HORIZON = 150;
const SUN_R = 34;
// What stands still in the sun scene, painted once.
const SCENE = new StillLayer<void>();
// The far shore's height above the horizon along it, from where it leaves the water.
const FAR_SHORE: readonly Point[] = [
  [196, 0],
  [212, 1.5],
  [230, 3.5],
  [246, 5],
  [262, 6],
  [276, 8],
  [290, 10.5],
  [300, 9],
  [310, 12],
  [320, 11],
];

function duskSky(p: Pen): CanvasGradient {
  return p.lin(0, HORIZON, [
    [0, '#2a1534'],
    [0.5, '#46213f'],
    [0.8, '#6e2f4f'],
    [1, '#a8485a'],
  ]);
}

// The dusk sky, the sun sinking into the lake, both shores and the reflections, the water's pink
// streaks scattered down to `near`, where what stands nearer to us begins. What moves is drawn on
// each frame over the sky, the rest is a still layer, and the lights and reflections go over it.
function sunScene(p: Pen, beat: number, near: number): void {
  const P = SUN_PALETTES.crepuscule;
  const { left, right, top } = p.view;
  const [cx, hy, R] = [SUN_X, HORIZON, SUN_R];
  p.g.fillStyle = duskSky(p);
  p.g.fillRect(left, top, right - left, hy - top);
  p.g.save();
  p.g.beginPath();
  p.g.rect(left, top, right - left, hy - top);
  p.g.clip();
  sunRays(p, cx, hy, 44, P.noyau, 0.16, beat / 4);
  p.glow(cx, hy, 150, P.mage, 0.32);
  p.glow(cx, hy, 66 + 5 * pulse(beat), P.noyau, 0.5 + 0.18 * pulse(beat));
  sunRing(p, cx, hy, beat, R + 2, P.noyau);
  p.g.restore();
  SCENE.draw(
    p,
    (pen) => {
      stillScene(pen, near);
    },
    { sign: () => String(near) },
  );
  const height = (x: number) => {
    const j = FAR_SHORE.findIndex(([fx]) => fx >= x);
    const [x0, y0] = FAR_SHORE[j - 1] ?? [0, 0];
    const [x1, y1] = FAR_SHORE[j] ?? [1, 0];
    return lerp(y0, y1, (x - x0) / (x1 - x0));
  };
  const lights = [P.noyau, P.turquoise, P.mage];
  seeded(10, 7, (r, i) => {
    const x = 226 + i * 8.6 + r() * 3;
    const y = hy - height(x) * (0.3 + 0.35 * r());
    const on = 0.45 + 0.55 * pulse(beat + i * 0.37, 4);
    p.lighter(() => {
      p.alpha(on, () => {
        p.circ(x, y, 0.75, lights[i % 3] ?? P.noyau);
      });
    });
  });
  for (let i = 0; i < 11; i += 1) {
    const y = hy + 1.6 + i * 2.6;
    const w = R * (1.02 - i * 0.055);
    const s = Math.sin(i * 1.9 + (beat / 4) * TAU) * 3;
    const gap = 1.5 + i * 0.45 + 1.2 * pulse(beat);
    const c = i < 4 ? '#ffd27a' : '#ff9a62';
    p.alpha(0.95 - i * 0.07, () => {
      p.seg(cx - w + s, y, cx - gap + s * 0.3, y, c, 1.15 - i * 0.04);
      p.seg(cx + gap + s * 0.3, y, cx + w - s, y, c, 1.15 - i * 0.04);
    });
  }
}

// What stands still in the sun scene: the halos, the striped half-sun, both shores, the lake and
// its streaks down to `near`, the horizon.
function stillScene(p: Pen, near: number): void {
  const P = SUN_PALETTES.crepuscule;
  const { left, right, top, bottom } = p.view;
  const [cx, hy, R] = [SUN_X, HORIZON, SUN_R];
  const sky = duskSky(p);
  p.g.save();
  p.g.beginPath();
  p.g.rect(left, top, right - left, hy - top);
  p.g.clip();
  sunCircles(p, cx, hy, [
    [52, P.turquoise, 0.45],
    [76, P.or, 0.4],
    [104, P.turquoise, 0.32],
  ]);
  p.g.save();
  p.g.beginPath();
  p.g.arc(cx, hy, R, Math.PI, TAU);
  p.g.closePath();
  p.g.clip();
  p.g.fillStyle = p.lin(hy - R, hy, [
    [0, '#ffe7a0'],
    [0.5, P.noyau],
    [1, '#ff8656'],
  ]);
  p.g.fillRect(cx - R, hy - R, 2 * R, R);
  p.g.fillStyle = sky;
  for (const [y, h] of [
    [hy - 19.5, 0.8],
    [hy - 14.6, 1.2],
    [hy - 9.6, 1.7],
    [hy - 4.4, 2.3],
  ] as const) {
    p.g.fillRect(cx - R, y, 2 * R, h);
  }
  p.g.restore();
  const shore = (points: readonly Point[]) => {
    const first = points[0];
    const last = points[points.length - 1];
    if (first === undefined || last === undefined) {
      return;
    }
    p.g.beginPath();
    p.g.moveTo(first[0], hy + 0.5);
    for (const [x, y] of points) {
      p.g.lineTo(x, hy - y);
    }
    p.g.lineTo(last[0], hy + 0.5);
    p.g.closePath();
    p.g.fillStyle = '#251130';
    p.g.fill();
  };
  shore([
    [left, 13],
    [0, 13],
    [12, 12],
    [20, 14],
    [30, 11],
    [46, 9],
    [62, 6.5],
    [78, 5],
    [96, 3],
    [116, 1],
    [128, 0],
  ]);
  shore([...FAR_SHORE, [right, 11]]);
  p.g.restore();
  p.g.fillStyle = p.lin(hy, H, [
    [0, '#5c2a50'],
    [0.45, '#3a1b44'],
    [1, '#1c0f2e'],
  ]);
  p.g.fillRect(left, hy, right - left, bottom - hy);
  p.lighter(() => {
    p.alpha(0.35, () => {
      const light = p.g.createRadialGradient(cx, hy, 0, cx, hy, 90);
      light.addColorStop(0, rgba(P.noyau, 0.5));
      light.addColorStop(1, rgba(P.noyau, 0));
      p.g.fillStyle = light;
      p.g.fillRect(left, hy, right - left, bottom - hy);
    });
  });
  seeded(14, 31, (r) => {
    const y = hy + 3 + r() * (near - hy - 4);
    const x = r() < 0.5 ? 10 + r() * 100 : 210 + r() * 100;
    const w = 6 + r() * 14;
    p.alpha(0.22, () => {
      p.seg(x, y, x + w, y, '#ff9ec4', 0.5);
    });
  });
  p.alpha(0.8, () => {
    p.seg(left, hy, right, hy, rgba(P.noyau, 0.55), 0.5);
  });
}

// The stage's front edge, nearer to us than the lake, and the headliner's colours.
const LIP = 163;
const INK = '#1a0c1e';
const SKIN = '#7c4540';
const LEAF = '#6fe36b';
const SHIRT = '#246a2d';
// How wide the cloth of a sleeve is, inside its ink.
const SLEEVE = 6.6;
const CREAM = '#fbeee0';
// What of the headliner stands still, painted once: the deck, the backlight blurred around the
// figure, and the shirt.
const DECK = new StillLayer<void>();
const BACKLIGHT = new StillLayer<void>();
const SHIRT_LAYER = new StillLayer<void>();
// Where the backlight and the shirt are painted, their glow and outline included.
const BACKLIGHT_BOX: Box = { left: W / 2 - 42, right: W / 2 + 42, top: 99, bottom: LIP + 2 };
const SHIRT_BOX: Box = { left: W / 2 - 15, right: W / 2 + 15, top: 138, bottom: 173 };
// The wedge monitors on the deck, each a centre and the side its light faces.
const MONITORS = [
  [58, 1],
  [262, -1],
] as const;

// Futurum Sonat from behind on the stage's front edge, both index fingers raised before the sun
// sinking into the lake, a star falling on each beat: Glimmer.
export function mainStageHeadliner(p: Pen, beat: number, words: PosterWords): NameGap {
  const P = SUN_PALETTES.crepuscule;
  sunScene(p, beat, LIP);
  const { left, right, bottom } = p.view;
  DECK.draw(p, deck, { box: { left, right, top: LIP - 1, bottom } });
  for (const [x, d] of MONITORS) {
    p.alpha(0.5 + 0.5 * pulse(beat, 3), () => {
      p.circ(x + 10 * d, 168.5, 0.6, LEAF);
    });
  }
  glimmer(p, beat);
  sonat(p, beat);
  foreground(p);
  sunFrame(p, P.or);
  return sunTexts(p, words, { gold: P.or, stage: P.turquoise, glow: P.mage });
}

// The deck along the bottom, its boards in perspective, two wedge monitors on it.
function deck(p: Pen): void {
  const P = SUN_PALETTES.crepuscule;
  const { left, right, bottom } = p.view;
  const cx = W / 2;
  p.g.fillStyle = p.lin(LIP, H, [
    [0, '#22102a'],
    [1, '#0c0612'],
  ]);
  p.g.fillRect(left, LIP, right - left, bottom - LIP);
  p.lighter(() => {
    const light = p.g.createRadialGradient(cx, LIP, 0, cx, LIP, 120);
    light.addColorStop(0, rgba(P.noyau, 0.2));
    light.addColorStop(1, rgba(P.noyau, 0));
    p.g.fillStyle = light;
    p.g.fillRect(left, LIP, right - left, bottom - LIP);
  });
  // Boards 34 units apart at the poster's foot, six each side, more where the screen is wider.
  const spread = 0.6 + (0.4 * (bottom - LIP)) / (H - LIP);
  const boards = Math.max(6, Math.ceil(Math.max(right - cx, cx - left) / (34 * spread)));
  for (let i = -boards; i <= boards; i += 1) {
    const x = i * 34;
    p.alpha(0.13, () => {
      p.seg(cx + x * 0.6, LIP, cx + x * spread, bottom, '#ff9a62', 0.5);
    });
  }
  p.alpha(0.9, () => {
    p.seg(left, LIP, right, LIP, rgba(P.noyau, 0.6), 0.6);
  });
  for (const [x] of MONITORS) {
    p.poly(
      [
        [x - 15, 172],
        [x + 15, 172],
        [x + 11, 165],
        [x - 11, 165],
      ],
      '#0e0713',
      'rgba(255,200,96,.35)',
      0.5,
    );
    p.rrect(x - 9, 166.6, 18, 4, 1, '#1a0e1f');
  }
}

// On a screen taller than the poster, the deck sinks into the dark past the poster's foot, and the
// figure with it.
function foreground(p: Pen): void {
  const { left, right, bottom } = p.view;
  if (bottom <= H) {
    return;
  }
  p.g.fillStyle = p.lin(H, H + 12, [
    [0, 'rgba(12,6,18,0)'],
    [1, '#0c0612'],
  ]);
  p.g.fillRect(left, H, right - left, bottom - H);
}

// A smooth closed outline through the points, each corner rounded at its midpoints.
function blob(p: Pen, points: readonly Point[]): void {
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const at = (i: number): Point => points[(i + points.length) % points.length] ?? [0, 0];
  const [sx, sy] = mid(at(-1), at(0));
  p.g.beginPath();
  p.g.moveTo(sx, sy);
  for (let i = 0; i < points.length; i += 1) {
    const [x, y] = at(i);
    const [ex, ey] = mid(at(i), at(i + 1));
    p.g.quadraticCurveTo(x, y, ex, ey);
  }
  p.g.closePath();
}

// A palm frond: a curved rib and its leaflets.
function frond(p: Pen, x: number, y: number, rotation: number, scale: number, color: string): void {
  p.at(x, y, rotation, scale, () => {
    p.g.beginPath();
    p.g.moveTo(0, 0);
    p.g.quadraticCurveTo(3, -1, 7, 0.6);
    p.g.lineCap = 'round';
    p.paint(null, color, 0.55);
    for (let j = 1; j <= 5; j += 1) {
      const u = j / 6;
      const px = u * 7;
      const py = -0.3 + u * u;
      const l = 2.6 * (1 - u * 0.6);
      p.seg(px, py, px + l * 0.5, py - l, color, 0.7);
      p.seg(px, py, px + l * 0.5, py + l, color, 0.7);
    }
  });
}

// A four-spike star in a green glow.
function sparkle(p: Pen, x: number, y: number, r: number, a: number): void {
  p.glow(x, y, r * 3.2, LEAF, 0.55 * a);
  p.lighter(() => {
    p.alpha(a, () => {
      p.lozenge(x, y, r * 0.28, r * 1.6, CREAM);
      p.lozenge(x, y, r * 1.6, r * 0.28, CREAM);
      p.circ(x, y, r * 0.42, '#ffffff');
    });
  });
}

// Where each of the four stars of the arpeggio falls from, and where it lands on the lake.
const NOTES = [
  { x0: 22, y0: 22, x1: 46, y1: 158 },
  { x0: 34, y0: 16, x1: 98, y1: 155.5 },
  { x0: 286, y0: 16, x1: 222, y1: 155.5 },
  { x0: 298, y0: 22, x1: 274, y1: 158 },
] as const;

type Note = (typeof NOTES)[number];

// A star's fall along the side, `s` from 0 to 1: it drops, then glides onto its landing.
function fall(n: Note, s: number): Point {
  const cx = n.x0 + (n.x0 < W / 2 ? -3 : 3);
  const cy = n.y1 - 22;
  const u = 1 - s;
  return [
    u * u * n.x0 + 2 * s * u * cx + s * s * n.x1,
    u * u * n.y0 + 2 * s * u * cy + s * s * n.y1,
  ];
}

// Glimmer's stars: one lands on the lake on each beat, an arpeggio rising from left to right.
function glimmer(p: Pen, beat: number): void {
  for (let i = 0; i < 8; i += 1) {
    const n = NOTES[i % 4] ?? NOTES[0];
    const u = (((beat - i) % 8) + 8) % 8;
    if (u > 6.5) {
      const s = (u - 6.5) / 1.5;
      const k = s * s * 0.55 + s * 0.45;
      for (let j = 0; j < 10; j += 1) {
        const [ax, ay] = fall(n, Math.max(0, k - (j + 1) * 0.03));
        const [bx, by] = fall(n, Math.max(0, k - j * 0.03));
        const f = 1 - j / 10;
        p.lighter(() => {
          p.alpha(0.75 * f * clamp01(s * 4), () => {
            p.seg(ax, ay, bx, by, j < 3 ? CREAM : LEAF, 1.6 * f);
          });
        });
      }
      const [x, y] = fall(n, k);
      sparkle(p, x, y, 2.4 + 0.6 * Math.sin(beat * TAU * 2), clamp01(s * 5));
    } else if (u < 1.6) {
      const a = 1 - u / 1.6;
      const w = 3 + 16 * smoothstep(u / 1.6);
      p.lighter(() => {
        p.alpha(0.8 * a, () => {
          p.ell(n.x1, n.y1, w, w * 0.22, 0, null, LEAF, 0.6);
          p.ell(n.x1, n.y1, w * 0.55, w * 0.12, 0, null, CREAM, 0.5);
        });
      });
      p.alpha(0.6 * a, () => {
        p.seg(n.x1, n.y1 + 1, n.x1, n.y1 + 1 + 5 * a, rgba(LEAF, 0.7), 0.8);
      });
      sparkle(p, n.x1, n.y1 - 1, 3.4 * a + 0.6, a);
    }
  }
}

// The right hand seen from behind, its back toward us and its palm toward the sun, a closed fist
// with the index raised, in the frame of `inHand`: the index rises from the thumb's side, the inner
// one; the knuckles of the three curled fingers step down toward the outer side, the little
// finger's lowest; the folded thumb bulges on the inner side under the index. The left hand mirrors
// it. Never two equal knuckles on either side of the raised finger: that is a middle finger.
const HAND_TILT = 0.1;
const INDEX_TIP: Point = [-1.58, -8.1];

function fist(p: Pen): void {
  const { g } = p;
  g.beginPath();
  g.moveTo(-1.9, 0.8);
  // The thumb folded across the palm, bulging past the inner edge.
  g.bezierCurveTo(-2.2, -0.2, -3.1, -0.6, -3.0, -1.7);
  g.bezierCurveTo(-2.95, -2.6, -2.5, -3.0, -2.4, -3.6);
  // The index, narrower at its rounded tip.
  g.bezierCurveTo(-2.3, -5.4, -2.2, -6.9, -2.15, -8.0);
  g.bezierCurveTo(-2.1, -8.9, -1.0, -8.9, -1.0, -8.0);
  g.bezierCurveTo(-0.95, -6.8, -0.9, -5.6, -0.9, -4.4);
  // The knuckles of the middle, ring and little fingers, each lower than the last.
  g.quadraticCurveTo(-0.3, -5.0, 0.35, -4.1);
  g.quadraticCurveTo(0.95, -4.6, 1.5, -3.6);
  g.quadraticCurveTo(2.1, -3.9, 2.45, -2.9);
  g.bezierCurveTo(2.7, -1.8, 2.5, -0.4, 1.9, 0.8);
  g.closePath();
}

// The fine lines on the fist: the creases between the curled fingers and around the thumb, the
// index's middle joint, and the rim of light on the side facing out.
function fistLines(p: Pen): void {
  const { g } = p;
  p.alpha(0.55, () => {
    p.seg(-0.9, -4.4, -0.82, -3.5, INK, 0.35);
    p.seg(0.35, -4.1, 0.3, -3.3, INK, 0.35);
    p.seg(1.5, -3.6, 1.42, -2.9, INK, 0.35);
    g.beginPath();
    g.moveTo(-2.35, -3.4);
    g.quadraticCurveTo(-1.8, -2.5, -2.25, -0.9);
    p.paint(null, INK, 0.35);
  });
  p.alpha(0.35, () => {
    g.beginPath();
    g.moveTo(-2.05, -6.2);
    g.quadraticCurveTo(-1.65, -6.4, -1.3, -6.3);
    p.paint(null, INK, 0.3);
  });
  p.alpha(0.65, () => {
    g.beginPath();
    g.moveTo(-1.2, -8.1);
    g.bezierCurveTo(-1.12, -7.0, -1.08, -6.0, -1.08, -4.9);
    g.moveTo(-0.6, -4.5);
    g.quadraticCurveTo(-0.3, -4.75, 0.05, -4.5);
    g.moveTo(0.7, -4.15);
    g.quadraticCurveTo(0.95, -4.3, 1.2, -4.05);
    g.moveTo(1.85, -3.45);
    g.bezierCurveTo(2.35, -3.0, 2.35, -1.6, 2.1, -0.6);
    g.lineCap = 'round';
    p.paint(null, '#ffb070', 0.4);
  });
}

// Futurum Sonat from behind, `sway` leaning their hands and hair, `bob` units lower on the kick:
// the outline of their torso, hair and arms on the pen, and where their index tips are.
function figure(p: Pen, sway: number, bob: number) {
  const cx = W / 2;
  const y = (v: number) => v + bob;
  const shoulder: Point = [12.5, 142];
  const elbow: Point = [25, 129];
  const hand: Point = [27.5, 118.6];
  const torso = () => {
    blob(p, [
      [cx - 6, y(139.4)],
      [cx + 6, y(139.4)],
      [cx + 13.4, y(141.6)],
      [cx + 12.6, y(149)],
      [cx + 10.8, y(160)],
      [cx + 12.2, y(168.6)],
      [cx, y(169.4)],
      [cx - 12.2, y(168.6)],
      [cx - 10.8, y(160)],
      [cx - 12.6, y(149)],
      [cx - 13.4, y(141.6)],
    ]);
  };
  const wrist = (d: number): Point => [cx + d * (hand[0] + 0.6 * sway * d), y(hand[1])];
  const hair = () => {
    const s = 0.8 * sway;
    blob(p, [
      [cx, y(124.8)],
      [cx + 4.6, y(125.6)],
      [cx + 7.4, y(129.4)],
      [cx + 8, y(134)],
      [cx + 7.6, y(137.4)],
      [cx + 9.8 + s, y(140)],
      [cx + 8.6 + s, y(142.6)],
      [cx + 10.6 + s, y(145.2)],
      [cx + 9.4 + s, y(147.4)],
      [cx + 11 + s, y(149.6)],
      [cx + 7.2 + s, y(148.6)],
      [cx + 4.6 + s, y(150.4)],
      [cx + 1.6 + s, y(148.6)],
      [cx - 1.4 + s, y(150.6)],
      [cx - 4.4 + s, y(148.8)],
      [cx - 7.2 + s, y(150.2)],
      [cx - 10.8 + s, y(149.4)],
      [cx - 9.2 + s, y(147)],
      [cx - 10.4 + s, y(144.8)],
      [cx - 8.4 + s, y(142.4)],
      [cx - 9.6 + s, y(139.8)],
      [cx - 7.6, y(137.4)],
      [cx - 8, y(134)],
      [cx - 7.4, y(129.4)],
      [cx - 4.6, y(125.6)],
    ]);
  };
  // The hand at the end of the forearm, in its own frame: `u` outward, `v` down from the wrist.
  const inHand = (d: number, draw: () => void) => {
    const [hx, hy] = wrist(d);
    p.g.save();
    p.g.translate(hx, hy);
    p.g.scale(d, 1);
    p.g.rotate(HAND_TILT);
    draw();
    p.g.restore();
  };
  // Where the index's tip is, for the sparkle each kick lights there.
  const tip = (d: number): Point => {
    const [hx, hy] = wrist(d);
    const [u, v] = INDEX_TIP;
    const [c, s] = [Math.cos(HAND_TILT), Math.sin(HAND_TILT)];
    return [hx + d * (u * c - v * s), hy + u * s + v * c];
  };
  // An arm, `d` -1 for the left and 1 for the right: its dark outline, or its skin and sleeve.
  const arm = (d: number, outline: boolean) => {
    const [hx, hy] = wrist(d);
    const [sx, sy] = [cx + d * shoulder[0], y(shoulder[1])];
    const [ex, ey] = [cx + d * elbow[0], y(elbow[1])];
    const [mx, my] = [lerp(sx, ex, 0.55), lerp(sy, ey, 0.55)];
    if (outline) {
      p.seg(sx, sy, ex, ey, INK, 7);
      p.seg(ex, ey, hx, hy, INK, 6.2);
      inHand(d, () => {
        fist(p);
        p.paint(INK, INK, 2);
      });
      return;
    }
    p.seg(sx, sy, ex, ey, SKIN, 4.4);
    p.seg(ex, ey, hx, hy, SKIN, 3.8);
    p.seg(sx, sy, mx, my, INK, 8.2);
    p.seg(sx, sy, mx, my, SHIRT, SLEEVE);
    // The sleeve's palm, in the right sleeve's frame mirrored by `d`: `x` from the shoulder along
    // the sleeve, clipped to the sleeve's cloth, its rib on the axis and its middle halfway.
    const length = Math.hypot(mx - sx, my - sy);
    p.g.save();
    p.g.translate(sx, sy);
    p.g.scale(d, 1);
    p.g.rotate(Math.atan2(my - sy, d * (mx - sx)));
    p.g.beginPath();
    p.g.roundRect(-SLEEVE / 2, -SLEEVE / 2, length + SLEEVE, SLEEVE, SLEEVE / 2);
    p.g.clip();
    p.alpha(0.9, () => {
      // The rib's chord is 7 long, tilted by 0.6, its leaflets centred 0.3 off it, on its bend's side.
      const scale = 0.55;
      frond(p, length / 2 - 3.5 * scale, 0.3 * scale, -Math.atan2(0.6, 7), scale, LEAF);
    });
    p.g.restore();
    inHand(d, () => {
      fist(p);
      p.paint(SKIN);
      fistLines(p);
    });
    p.alpha(0.7, () => {
      p.seg(ex + d * 1.6, ey, hx + d * 1.6, hy + 1, '#ffb070', 0.5);
    });
  };
  return { y, tip, torso, hair, arm };
}

// The backlight of the figure at rest: its silhouette drawn far off, so that only the blurred glow
// of its edge lands on the layer.
function backlight(p: Pen): void {
  const away = 1000;
  const { arm, torso, hair } = figure(p, 0, 0);
  p.g.translate(away, 0);
  p.g.shadowColor = 'rgba(255,176,96,.95)';
  p.g.shadowBlur = 7 * p.view.scale;
  p.g.shadowOffsetX = -away * p.view.scale;
  arm(-1, true);
  arm(1, true);
  torso();
  p.paint(INK);
  hair();
  p.paint(INK);
}

// The olive t-shirt under the lifted shirt, then the shirt and its palms, of the figure at rest.
function shirt(p: Pen): void {
  const cx = W / 2;
  const { y, torso } = figure(p, 0, 0);
  p.rrect(cx - 11, y(165), 22, 7.2, 2, '#5d6430', INK, 1);
  p.alpha(0.35, () => {
    p.seg(cx - 10, y(171.4), cx + 10, y(171.4), '#2c2f14', 0.7);
  });
  torso();
  p.paint(SHIRT, INK, 1.2);
  p.g.save();
  torso();
  p.g.clip();
  seeded(9, 19, (r, i) => {
    const fx = cx - 14 + (i % 3) * 10 + r() * 4;
    const fy = y(141 + Math.floor(i / 3) * 9.5 + r() * 3);
    frond(p, fx, fy, -0.9 + r() * 1.8, 0.95, i % 4 === 0 ? '#b4f7a8' : LEAF);
  });
  p.g.fillStyle = p.lin(y(139), y(170), [
    [0, 'rgba(14,6,20,.5)'],
    [0.6, 'rgba(14,6,20,.18)'],
    [1, 'rgba(14,6,20,.35)'],
  ]);
  p.g.fillRect(cx - 16, y(138), 32, 34);
  p.alpha(0.6, () => {
    p.seg(cx, y(146), cx, y(169), 'rgba(14,6,20,.6)', 0.6);
  });
  p.g.restore();
}

// Futurum Sonat from behind, backlit by the sun: long wavy hair, an open shirt with palm leaves over
// an olive t-shirt, both arms raised and each kick lighting both fingertips. What does not lean
// moves with the kick by whole pixels, from layers painted once.
function sonat(p: Pen, beat: number): void {
  const cx = W / 2;
  const { left, top, right, bottom, scale } = p.view;
  const bob = Math.round(0.9 * pulse(beat, 6) * scale) / scale;
  const sway = Math.sin((beat * Math.PI) / 2);
  const { y, tip, hair, arm } = figure(p, sway, bob);
  // The backlight glows only above the deck.
  p.g.save();
  p.g.beginPath();
  p.g.rect(left, top, right - left, LIP + 1 - top);
  p.g.clip();
  BACKLIGHT.draw(p, backlight, { box: BACKLIGHT_BOX, dy: bob });
  p.g.restore();
  arm(-1, true);
  arm(1, true);
  // Trousers down past the screen's foot, under the shirt.
  p.poly(
    [
      [cx - 11, y(169)],
      [cx + 11, y(169)],
      [cx + 12, bottom + 4],
      [cx - 12, bottom + 4],
    ],
    '#150b1d',
    INK,
    1,
  );
  SHIRT_LAYER.draw(p, shirt, { box: SHIRT_BOX, dy: bob });
  arm(-1, false);
  arm(1, false);
  // The back of the head is all hair: brown at the parting, sun-bleached at the ends.
  hair();
  p.paint(
    p.lin(y(125), y(149), [
      [0, '#2e1912'],
      [0.55, '#5a3620'],
      [1, '#b07c44'],
    ]),
    INK,
    1,
  );
  for (const [x0, x1, x2] of [
    [-3, -4.5, -6.5],
    [0, 0.6, -1],
    [3, 4.4, 6.2],
    [-5, -7, -8.4],
    [5, 6.8, 8.2],
  ] as const) {
    p.alpha(0.4, () => {
      p.g.beginPath();
      p.g.moveTo(cx + x0 * 0.6, y(128));
      p.g.quadraticCurveTo(cx + x1, y(138), cx + x2 + 0.8 * sway, y(146.5));
      p.paint(null, '#d9a868', 0.5);
    });
  }
  p.lighter(() => {
    hair();
    p.paint(null, 'rgba(255,190,110,.45)', 0.6);
  });
  // Each kick lights both fingertips.
  for (const d of [-1, 1]) {
    const [fx, fy] = tip(d);
    const kick = pulse(beat, 4);
    sparkle(p, fx, fy, 1.6 + 1.5 * kick, 0.5 + 0.5 * kick);
  }
}

// The lake at dusk in magenta and gold ripples.
export function mainStageRipples(p: Pen, beat: number, words: PosterWords): NameGap {
  const ripples = () => {
    const cx = W / 2;
    const cy = 96;
    const sp = 8;
    const colors = ['#ff5fa0', '#3a1650', '#f4b448', '#3a1650'];
    const offset = frac(beat / 4) * 4 * sp;
    // Enough rings to reach the corners of the screen.
    const { top, right, bottom } = p.view;
    const reach = Math.hypot((right - cx) / 1.35, Math.max(cy - top, bottom - cy) / 0.82);
    const rings = Math.ceil(reach / sp) + 1;
    for (let i = rings; i >= 0; i -= 1) {
      const r = i * sp + offset;
      p.g.beginPath();
      for (let k = 0; k <= 96; k += 1) {
        const a = (k / 96) * TAU;
        const rr = r + 1.6 * Math.sin(6 * a + r * 0.12) + 0.9 * Math.sin(3 * a - r * 0.07);
        p.g.lineTo(cx + Math.cos(a) * rr * 1.35, cy + Math.sin(a) * rr * 0.82);
      }
      p.g.closePath();
      p.g.fillStyle = colors[(i + 400) % 4] ?? '#3a1650';
      p.g.fill();
    }
  };
  return psychePoster(p, beat, words, RIPPLES, ripples);
}

const RIPPLES: PsycheInks = {
  base: '#2a1236',
  ink: '#24102f',
  inkSoft: 'rgba(30,10,40,.82)',
  hush: 'rgba(28,8,38,.72)',
  edge: '#f4b448',
  cream: '#fbeee0',
  trackColor: '#f4b448',
  stageColor: '#5fd0c8',
  faceTop: '#fff3d0',
  faceBottom: '#ffc860',
  band: '#ff6fa8',
  inline: 'rgba(255,255,255,.55)',
  outline: '#1e0a28',
  extrude: '#ff5fa0',
};
