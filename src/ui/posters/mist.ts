import { direction } from '../../shared/i18n';
import { SUN_PALETTES } from '../../shared/palette';
import { lerp, smoothstep } from '../../shared/scalar';
import {
  BODY_FONT,
  type Box,
  type NameGap,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  Pen,
  type Point,
  type PosterView,
  type PosterWords,
  TAU,
  TITLE_FONT,
  pulse,
  rgba,
  rng,
} from './pen';
import { StillLayer } from './still';
import { sunFrame } from './sun';

const W = POSTER_WIDTH;
const H = POSTER_HEIGHT;
const P = SUN_PALETTES.crepuscule;
const CX = W / 2;
// The horizon and the sun's radius.
const HY = 140;
const R = 35;
const PLUM = '#1f0a26';
// The gap the tear runs down between the title's first word and the rest, outlines kept clear.
const GAP = 13;
// The most the mist brightens, on the kick.
const BREATH = 1.32;
// The widest a line of the poster's type prints, inside its frame.
const LINE = 280;
// The most device pixels per unit a soft layer is painted at, and the blur in pixels a blurred one
// is painted with, at its own resolution: it is drawn larger, as soft, and painted fast.
const SOFT = 4;
const BLUR = 3;
// The pixels per unit the title's shadow and halo are painted at.
const SHADE = 2;

const NEAR: readonly Point[] = [
  [0, 14],
  [12, 13],
  [20, 15],
  [30, 12],
  [46, 10],
  [62, 7.5],
  [78, 5.5],
  [96, 3.5],
  [116, 1.2],
  [130, 0],
];
const FAR: readonly Point[] = [
  [192, 0],
  [210, 1.5],
  [228, 3.5],
  [246, 5],
  [262, 6],
  [276, 8],
  [290, 10.5],
  [300, 9],
  [310, 12],
  [320, 11],
];

// The mist repeats every PERIOD units as it drifts, and every DEEPER units down a tall screen.
const PERIOD = 400;
const DEEPER = 28;
// Bands of soft puffs, each its height, thickness, opacity, drift and colour: the densest three
// cross the lower half of the sun, a faint one sits behind the title.
const BANDS = [
  { y: 100, h: 5, n: 7, a: 0.1, v: 0.9, c: '#d9a6c8', seed: 3 },
  { y: 122.5, h: 1.7, n: 10, a: 0.6, v: -1.4, c: '#fbdce2', seed: 5 },
  { y: 128.5, h: 2.2, n: 10, a: 0.75, v: 1.0, c: '#f6d0dc', seed: 8 },
  { y: 134.5, h: 2.8, n: 11, a: 0.85, v: -0.8, c: '#f0c4d6', seed: 13 },
  { y: 141, h: 4, n: 12, a: 0.6, v: 1.2, c: '#dcaacb', seed: 17 },
  { y: 154, h: 5, n: 10, a: 0.34, v: -1.5, c: '#c99ac0', seed: 21 },
  { y: 168, h: 6, n: 9, a: 0.26, v: 1.0, c: '#b98bb6', seed: 34 },
].map((band) => {
  const r = rng(band.seed);
  const puffs = Array.from({ length: band.n }, (_, i) => ({
    x: ((i + r() * 0.6) / band.n) * PERIOD,
    dy: (r() - 0.5) * band.h * 0.6,
    rx: 22 + r() * 40,
    ry: band.h * (0.7 + r() * 0.6),
    a: 0.3 + r() * 0.7,
  }));
  return { ...band, puffs };
});

// The far shore's lights, flickering out of phase.
const LIGHTS = (() => {
  const height = (x: number) => {
    const j = FAR.findIndex(([fx]) => fx >= x);
    const [x0, y0] = FAR[j - 1] ?? [0, 0];
    const [x1, y1] = FAR[j] ?? [1, 0];
    return lerp(y0, y1, (x - x0) / (x1 - x0));
  };
  const r = rng(7);
  const colors = [P.noyau, P.turquoise, P.mage];
  return Array.from({ length: 10 }, (_, i) => {
    const x = 224 + i * 8.6 + r() * 3;
    return { x, y: HY - height(x) * (0.3 + 0.35 * r()), color: colors[i % 3] ?? P.noyau };
  });
})();

// The sun's warm reflection and the logo's turquoise bars on the lake, each its line.
const WARM = Array.from({ length: 6 }, (_, i) => ({
  y: HY + 2.2 + i * 2.4,
  w: R * (0.95 - i * 0.12),
  a: 0.7 - i * 0.08,
  color: i < 3 ? '#ffd27a' : '#ff9a72',
}));
const TEAL = Array.from({ length: 5 }, (_, i) => ({ y: HY + 4 + i * 3.6, w: (80 - i * 16) / 2 }));

// A soft layer painted once: its canvas, the box of the composition it covers, and its pixels per
// unit, fewer than the poster's canvas: it is drawn larger, or moved, on each frame.
interface Sprite {
  readonly canvas: HTMLCanvasElement;
  readonly box: Box;
  readonly res: number;
}

// The soft layers of each poster's canvas, painted again when its scale changes.
interface Soft {
  readonly scale: number;
  readonly glows: ReadonlyMap<string, Sprite>;
  readonly warm: readonly Sprite[];
  readonly teal: readonly Sprite[];
  readonly bands: readonly Sprite[];
  readonly veil: CanvasGradient;
}

const softs = new WeakMap<CanvasRenderingContext2D, Soft>();
// The layers that hold still, stamped pixel for pixel.
const BACK = new StillLayer<void>();
const RIM = new StillLayer<void>();
const LAKE = new StillLayer<void>();
const TITLE = new StillLayer<NameGap>();
const STAGE = new StillLayer<void>();

// Lake Mist: the dusk sun sinking into the lake seen through drifting mist, the track's name as its
// title. All that holds still is painted once per canvas; a frame stamps it and moves the rest.
export function mainStageMist(p: Pen, beat: number, words: PosterWords): NameGap {
  const soft = softOf(p);
  const kick = pulse(beat, 5);
  const breath = 1 + (BREATH - 1) * pulse(beat, 3.5);
  const { left, right, bottom } = p.view;
  BACK.draw(p, back);
  sky(p, soft, beat, kick);
  p.lighter(() => {
    p.alpha(0.12 * kick, () => {
      LAKE.draw(p, lakeLight, { box: { left: CX - 80, top: HY, right: CX + 80, bottom: HY + 44 } });
    });
  });
  // The reflections shimmer, blurred by the mist.
  for (const [i, bar] of soft.warm.entries()) {
    const s = Math.sin(i * 1.9 + (beat / 4) * TAU) * 1.6;
    p.alpha(WARM[i]?.a ?? 0, () => {
      blit(p, bar, 0.7 * s);
    });
  }
  for (const [i, bar] of soft.teal.entries()) {
    const s = Math.sin(i * 2.3 + (beat / 8) * TAU) * 2.5;
    p.alpha(0.75 + 0.15 * kick, () => {
      blit(p, bar, s);
    });
  }
  // The mist drifts over the sun and the water, brightening on each kick.
  p.alpha(breath / BREATH, () => {
    p.g.fillStyle = soft.veil;
    p.g.fillRect(left, HY - 22, right - left, 32);
    for (const [i, strip] of soft.bands.entries()) {
      drift(p, strip, (BANDS[i]?.v ?? 0) * beat * 1.6, 0);
    }
    // On a screen taller than the poster, the two lowest bands go on down the water, fading.
    for (let row = 1; H + (row - 1) * DEEPER < bottom; row += 1) {
      for (const i of [BANDS.length - 2, BANDS.length - 1]) {
        const strip = soft.bands[i];
        if (strip !== undefined) {
          p.alpha(0.75 ** row, () => {
            drift(p, strip, (BANDS[i]?.v ?? 0) * beat * 1.6 + row * 137, row * DEEPER);
          });
        }
      }
    }
  });
  // Checked on the words themselves: a script's own face only loads for the letters it covers.
  const loaded = (font: string, text: string) => String(document.fonts.check(font, text));
  const gap = TITLE.draw(p, (pen) => letterTitle(pen, titleOf(pen, words.track)), {
    box: { left, right, top: 0, bottom: 120 },
    sign: () =>
      [
        words.track,
        direction(),
        loaded(`900 40px ${TITLE_FONT}`, words.track.toUpperCase()),
      ].join(),
  });
  sunFrame(p, P.or, 0.55);
  STAGE.draw(
    p,
    (pen) => {
      stageLine(pen, words.stage);
    },
    {
      box: { left, right, top: 150, bottom: 182 },
      sign: () => words.stage + loaded(`700 8px ${BODY_FONT}`, words.stage.toUpperCase()),
    },
  );
  return gap;
}

// What moves over the still sky: the sun's glow and rim swelling on the kick, one ring leaving the
// sun on each beat, the far shore's lights.
function sky(p: Pen, soft: Soft, beat: number, kick: number): void {
  const glow = (color: string, x: number, y: number, r: number) => {
    const sprite = soft.glows.get(color);
    if (sprite !== undefined) {
      p.g.drawImage(sprite.canvas, x - r, y - r, 2 * r, 2 * r);
    }
  };
  p.g.save();
  skyline(p, true);
  p.lighter(() => {
    p.alpha(0.14 * kick, () => {
      glow(P.noyau, CX, HY - 6, 70 + 4 * kick);
    });
  });
  p.g.restore();
  p.g.save();
  skyline(p, false);
  const k = beat - Math.floor(beat);
  p.alpha(0.3 * (1 - k) * (1 - k), () => {
    p.circ(CX, HY, R + 3 + 40 * smoothstep(k), null, P.noyau, 0.7);
  });
  p.lighter(() => {
    p.alpha(0.5 + 0.2 * kick, () => {
      RIM.draw(p, rim, {
        box: { left: CX - R - 10, top: HY - R - 10, right: CX + R + 10, bottom: HY },
      });
    });
  });
  p.g.restore();
  const { left, top, right } = p.view;
  p.g.save();
  p.g.beginPath();
  p.g.rect(left, top, right - left, HY - top);
  p.g.clip();
  p.lighter(() => {
    for (const [i, light] of LIGHTS.entries()) {
      p.alpha(0.9 * (0.25 + 0.35 * pulse(beat + i * 0.37, 4)), () => {
        glow(light.color, light.x, light.y, 2.4);
      });
    }
  });
  p.g.restore();
}

// Clips to the sky above the shores, and outside the sun with `sunless`.
function skyline(p: Pen, sunless: boolean): void {
  const { left, top, right } = p.view;
  const g = p.g;
  g.beginPath();
  g.moveTo(left, top);
  g.lineTo(right, top);
  for (const [x, y] of [...FAR, [right, 11] as const].reverse()) {
    g.lineTo(x, HY - y);
  }
  for (const [x, y] of [[left, 14] as const, ...NEAR].reverse()) {
    g.lineTo(x, HY - y);
  }
  g.closePath();
  if (sunless) {
    g.moveTo(CX - R, HY);
    g.arc(CX, HY, R, Math.PI, TAU);
    g.closePath();
  }
  g.clip('evenodd');
}

// A band of mist moved `shift` units along, its strip tiled across the screen on whole pixels.
function drift(p: Pen, strip: Sprite, shift: number, down: number): void {
  const { left, top, right, scale } = p.view;
  const along = ((shift % PERIOD) + PERIOD) % PERIOD;
  const margin = -strip.box.left;
  const to = (x: number) => Math.round((x - left) * scale);
  const y = Math.round((strip.box.top + down - top) * scale);
  const height =
    Math.round((strip.box.top + down + strip.canvas.height / strip.res - top) * scale) - y;
  p.g.save();
  p.g.setTransform(1, 0, 0, 1, 0, 0);
  // Where the strip's start lands: the reference drew its puffs 40 units left of where they wrap.
  let x0 = along - 40;
  x0 -= Math.ceil((x0 - left) / PERIOD) * PERIOD;
  for (let x = x0; x < right; x += PERIOD) {
    const dx = to(x);
    p.g.drawImage(
      strip.canvas,
      margin * strip.res,
      0,
      PERIOD * strip.res,
      strip.canvas.height,
      dx,
      y,
      to(x + PERIOD) - dx,
      height,
    );
  }
  p.g.restore();
}

// A soft sprite drawn moved `dx` units along.
function blit(p: Pen, sprite: Sprite, dx = 0): void {
  const { box } = sprite;
  p.g.drawImage(
    sprite.canvas,
    box.left + dx,
    box.top,
    sprite.canvas.width / sprite.res,
    sprite.canvas.height / sprite.res,
  );
}

// A canvas covering `box` at `res` pixels per unit, painted by `paint`.
function sprite(box: Box, res: number, screen: Box, paint: (pen: Pen) => void): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((box.right - box.left) * res - 1e-6));
  canvas.height = Math.max(1, Math.ceil((box.bottom - box.top) * res - 1e-6));
  const g = canvas.getContext('2d');
  if (g === null) {
    throw new Error('No 2D context to paint the poster');
  }
  const view: PosterView = { ...box, screen, scale: res };
  paint(new Pen(g, view));
  return { canvas, box, res };
}

// A soft sprite blurred by `blur` units, painted at most SOFT pixels per unit, and fewer the more
// it is blurred.
function blurred(view: PosterView, box: Box, blur: number, paint: (pen: Pen) => void): Sprite {
  const res = Math.min(view.scale, SOFT, BLUR / blur);
  return sprite(box, res, view.screen, (pen) => {
    pen.g.filter = `blur(${String(blur * res)}px)`;
    paint(pen);
  });
}

function softOf(p: Pen): Soft {
  const { view } = p;
  const known = softs.get(p.g);
  if (known?.scale === view.scale) {
    return known;
  }
  const soft: Soft = {
    scale: view.scale,
    glows: new Map(
      [P.noyau, P.turquoise, P.mage].map((color) => [
        color,
        sprite({ left: -1, top: -1, right: 1, bottom: 1 }, 128, view.screen, (pen) => {
          pen.glow(0, 0, 1, color, 1);
        }),
      ]),
    ),
    warm: WARM.map(({ y, w, color }) =>
      blurred(
        view,
        { left: CX - w - 4, top: y - 3, right: CX + w + 4, bottom: y + 3 },
        0.7,
        (pen) => {
          pen.seg(CX - w, y, CX + w, y, color, 1);
        },
      ),
    ),
    teal: TEAL.map(({ y, w }) =>
      blurred(
        view,
        { left: CX - w - 6, top: y - 5, right: CX + w + 6, bottom: y + 5 },
        1.1,
        (pen) => {
          pen.seg(CX - w, y, CX + w, y, P.turquoise, 1.5);
        },
      ),
    ),
    bands: BANDS.map((band) => strip(view, band)),
    veil: p.lin(HY - 22, HY + 10, [
      [0, 'rgba(236,184,206,0)'],
      [0.7, `rgba(236,184,206,${String(0.3 * BREATH)})`],
      [1, 'rgba(236,184,206,0)'],
    ]),
  };
  softs.set(p.g, soft);
  return soft;
}

// All that holds still behind the mist: the dusk sky, the soft rays, the sun and its halos, the
// shores half lost in the haze, the lake and the sun's light on it.
function back(p: Pen): void {
  const { view } = p;
  const { left, top, right, bottom } = view;
  const g = p.g;
  g.fillStyle = p.lin(0, HY, [
    [0, '#24122f'],
    [0.45, '#43203f'],
    [0.78, '#74385a'],
    [1, '#b76a82'],
  ]);
  g.fillRect(left, top, right - left, HY - top);
  g.save();
  g.beginPath();
  g.rect(left, top, right - left, HY - top);
  g.clip();
  // Soft rays, every other wedge lit, smudged by the haze, where calm mode holds them.
  const rays = blurred(
    view,
    { left: left - 6, top: top - 6, right: right + 6, bottom: HY + 6 },
    1.6,
    (pen) => {
      const n = 36;
      const rotation = -Math.PI / 2 + (1 / 8) * ((2 * TAU) / n);
      const light = pen.g.createRadialGradient(CX, HY, 0, CX, HY, 260);
      light.addColorStop(0, rgba(P.noyau, 0.13));
      light.addColorStop(0.5, rgba(P.noyau, 0.06));
      light.addColorStop(1, rgba(P.noyau, 0.015));
      pen.g.fillStyle = light;
      pen.g.beginPath();
      for (let i = 0; i < n; i += 2) {
        const a0 = rotation + (i * TAU) / n;
        const a1 = a0 + TAU / n;
        pen.g.moveTo(CX, HY);
        pen.g.lineTo(CX + Math.cos(a0) * 600, HY + Math.sin(a0) * 600);
        pen.g.lineTo(CX + Math.cos(a1) * 600, HY + Math.sin(a1) * 600);
        pen.g.closePath();
      }
      pen.g.fill();
    },
  );
  blit(p, rays);
  p.glow(CX, HY, 170, P.mage, 0.28);
  p.glow(CX, HY - 6, 70, P.noyau, 0.42);
  // One faint halo.
  p.alpha(0.22, () => {
    p.circ(CX, HY, R + 18, null, P.turquoise, 0.5);
  });
  p.alpha(0.16, () => {
    p.circ(CX, HY, R + 42, null, P.or, 0.5);
  });
  // The far haze over the horizon.
  g.fillStyle = p.lin(HY - 34, HY, [
    [0, 'rgba(226,170,196,0)'],
    [1, 'rgba(226,170,196,.35)'],
  ]);
  g.fillRect(left, HY - 34, right - left, 34);
  // The sun, its slats of sky softened by the mist.
  g.save();
  g.beginPath();
  g.arc(CX, HY, R, Math.PI, TAU);
  g.closePath();
  g.clip();
  g.fillStyle = p.lin(HY - R, HY, [
    [0, '#ffe6a8'],
    [0.5, '#ffc26a'],
    [1, '#ff8a6a'],
  ]);
  g.fillRect(CX - R, HY - R, 2 * R, R);
  g.filter = `blur(${String(0.5 * view.scale)}px)`;
  g.fillStyle = 'rgba(150,72,104,.5)';
  for (const [y, h] of [
    [HY - 20, 0.8],
    [HY - 15, 1.2],
    [HY - 10, 1.7],
    [HY - 4.8, 2.3],
  ] as const) {
    g.fillRect(CX - R - 2, y, 2 * R + 4, h);
  }
  g.restore();
  // The shores, the far one half lost in the haze.
  shore(p, [[left, 14], ...NEAR], '#3a1a3e');
  const far = blurred(
    view,
    { left: 186, top: HY - 16, right: right + 4, bottom: HY + 4 },
    0.8,
    (pen) => {
      shore(pen, [...FAR, [right + 4, 11]], '#5c2e55');
    },
  );
  blit(p, far);
  g.restore();
  // The lake, darker still past the poster's foot on a tall screen.
  const foot = (H - HY) / (Math.max(H, bottom) - HY);
  g.fillStyle = p.lin(HY, Math.max(H, bottom), [
    [0, '#6a3458'],
    [0.45 * foot, '#432048'],
    [foot, '#221233'],
    [1, '#170c24'],
  ]);
  g.fillRect(left, HY, right - left, bottom - HY);
  p.lighter(() => {
    p.alpha(0.42, () => {
      lakeLight(p);
    });
  });
  p.alpha(0.7, () => {
    p.seg(left, HY, right, HY, rgba(P.noyau, 0.45), 0.5);
  });
}

function shore(p: Pen, points: readonly Point[], color: string): void {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) {
    return;
  }
  p.g.beginPath();
  p.g.moveTo(first[0], HY + 0.5);
  for (const [x, y] of points) {
    p.g.lineTo(x, HY - y);
  }
  p.g.lineTo(last[0], HY + 0.5);
  p.g.closePath();
  p.g.fillStyle = color;
  p.g.fill();
}

// The sun's warm rim.
function rim(p: Pen): void {
  const light = p.g.createRadialGradient(CX, HY, R - 2, CX, HY, R + 9);
  light.addColorStop(0, rgba(P.noyau, 0.55));
  light.addColorStop(1, rgba(P.noyau, 0));
  p.g.fillStyle = light;
  p.g.fillRect(CX - R - 10, HY - R - 10, 2 * R + 20, R + 10);
}

// The sun's warm light on the lake.
function lakeLight(p: Pen): void {
  p.g.save();
  p.g.translate(CX, HY);
  p.g.scale(1, 0.55);
  const light = p.g.createRadialGradient(0, 0, 0, 0, 0, 80);
  light.addColorStop(0, rgba(P.noyau, 0.6));
  light.addColorStop(1, rgba(P.noyau, 0));
  p.g.fillStyle = light;
  p.g.fillRect(-80, 0, 160, 80);
  p.g.restore();
}

type Band = (typeof BANDS)[number];

// A band of mist painted once as a strip that repeats every PERIOD units, a margin of it on each
// side so that a tile never samples past its edge.
function strip(view: PosterView, band: Band): Sprite {
  const margin = 64;
  const reach = 1.7 * band.h + 1;
  const box = {
    left: -margin,
    top: band.y - reach,
    right: PERIOD + margin,
    bottom: band.y + reach,
  };
  return sprite(box, Math.min(view.scale, SOFT), view.screen, (pen) => {
    for (const puff of band.puffs) {
      for (const x of [puff.x - PERIOD, puff.x, puff.x + PERIOD]) {
        if (x + puff.rx < -margin || x - puff.rx > PERIOD + margin) {
          continue;
        }
        pen.alpha(Math.min(1, band.a * puff.a * BREATH), () => {
          pen.g.save();
          pen.g.translate(x, band.y + puff.dy);
          pen.g.scale(1, puff.ry / puff.rx);
          const light = pen.g.createRadialGradient(0, 0, 0, 0, 0, puff.rx);
          light.addColorStop(0, rgba(band.c, 1));
          light.addColorStop(0.55, rgba(band.c, 0.7));
          light.addColorStop(1, rgba(band.c, 0));
          pen.g.fillStyle = light;
          pen.g.fillRect(-puff.rx, -puff.rx, 2 * puff.rx, 2 * puff.rx);
          pen.g.restore();
        });
      }
    }
  });
}

interface Title {
  readonly words: readonly { readonly text: string; readonly x: number }[];
  readonly size: number;
  readonly base: number;
  readonly rule: number;
  readonly gap: NameGap;
}

// The track's name as the title, in capitals, as wide as the frame holds it up to 40 units: the
// tear parts its first word from the rest, read from the right in a right-to-left language.
function titleOf(p: Pen, track: string): Title {
  const text = track.toUpperCase();
  const cut = text.indexOf(' ');
  const parts = cut < 0 ? [text] : [text.slice(0, cut), text.slice(cut + 1)];
  const gap = parts.length > 1 ? GAP : 0;
  const g = p.g;
  g.save();
  // Measured from the left of each word, whatever the language's direction.
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.font = `900 10px ${TITLE_FONT}`;
  g.letterSpacing = '0.4px';
  const unit = parts.reduce((sum, part) => sum + g.measureText(part).width, 0);
  const size = Math.min(40, (276 - gap) / (unit / 10 + 0.13));
  const spacing = 0.04 * size;
  g.font = `900 ${String(size)}px ${TITLE_FONT}`;
  g.letterSpacing = `${String(spacing)}px`;
  const metrics = parts.map((part) => g.measureText(part));
  g.restore();
  const widths = metrics.map((m) => m.width);
  const total = widths.reduce((sum, w) => sum + w, 0) + gap - spacing;
  const order = direction() === 'rtl' ? [...parts.keys()].reverse() : [...parts.keys()];
  const xs: number[] = [];
  let x = CX - total / 2;
  for (const i of order) {
    xs[i] = x;
    x += (widths[i] ?? 0) + gap;
  }
  const base = 76;
  const line = 0.17 * size;
  const inks = order.map((i) => {
    const m = metrics[i];
    const at = xs[i] ?? CX;
    return {
      left: at - (m?.actualBoundingBoxLeft ?? 0),
      right: at + (m?.actualBoundingBoxRight ?? 0),
      descent: m?.actualBoundingBoxDescent ?? 0,
    };
  });
  const [first, second] = inks;
  const gapX = first !== undefined && second !== undefined ? (first.right + second.left) / 2 : CX;
  const descent = Math.max(...inks.map((ink) => ink.descent));
  // The gold rule sits under the swash tails.
  const rule = base + Math.max(0.3 * size, descent + line / 2) + 1.5;
  return {
    words: parts.map((part, i) => ({ text: part, x: xs[i] ?? CX })),
    size,
    base,
    rule,
    gap: { x: gapX, y: base - 0.36 * size },
  };
}

// The title's letters set on `p`, each word stroked or filled by `paint`.
function setTitle(p: Pen, title: Title, paint: (text: string, x: number) => void): void {
  const g = p.g;
  g.font = `900 ${String(title.size)}px ${TITLE_FONT}`;
  g.letterSpacing = `${String(0.04 * title.size)}px`;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.miterLimit = 2;
  g.strokeStyle = PLUM;
  g.lineWidth = 0.17 * title.size;
  for (const word of title.words) {
    paint(word.text, word.x);
  }
}

// The title lettered like the logo: gold, a thick plum outline, a soft shadow and a warm halo,
// then the gold rule with its diamond. The shadow and the halo, soft, are painted at SHADE pixels
// per unit under the sharp letters.
function letterTitle(p: Pen, title: Title): NameGap {
  const { size, base } = title;
  const g = p.g;
  const px = p.view.scale;
  const shade = sprite(p.view, Math.min(px, SHADE), p.view.screen, (low) => {
    const s = low.view.scale;
    low.g.shadowColor = 'rgba(10,3,18,.75)';
    low.g.shadowOffsetY = 0.07 * size * s;
    low.g.shadowBlur = 0.22 * size * s;
    setTitle(low, title, (text, x) => {
      low.g.strokeText(text, x, base);
    });
    low.g.shadowOffsetY = 0;
    low.g.shadowColor = rgba(P.or, 0.35);
    low.g.shadowBlur = 0.4 * size * s;
    setTitle(low, title, (text, x) => {
      low.g.strokeText(text, x, base);
    });
  });
  blit(p, shade);
  g.save();
  setTitle(p, title, (text, x) => {
    g.strokeText(text, x, base);
  });
  g.fillStyle = p.lin(base - 0.72 * size, base, [
    [0.12, '#fff3cf'],
    [0.45, '#ffd27a'],
    [0.88, '#d9a441'],
    [1, '#c98f34'],
  ]);
  for (const word of title.words) {
    g.fillText(word.text, word.x, base);
  }
  g.restore();
  const rule = g.createLinearGradient(CX - 150, 0, CX + 150, 0);
  rule.addColorStop(0, rgba(P.or, 0));
  rule.addColorStop(0.2, rgba(P.or, 0.95));
  rule.addColorStop(0.8, rgba(P.or, 0.95));
  rule.addColorStop(1, rgba(P.or, 0));
  g.save();
  g.shadowColor = 'rgba(14,4,24,.8)';
  g.shadowBlur = 3 * px;
  g.fillStyle = rule;
  g.fillRect(CX - 150, title.rule - 0.45, 300, 0.9);
  g.restore();
  p.lozenge(CX, title.rule, 2.4, 2.4, P.or);
  return title.gap;
}

// « MAIN STAGE », small and spaced in turquoise at the foot, a dark glow behind it.
function stageLine(p: Pen, stage: string): void {
  const text = stage.toUpperCase();
  const y = 166;
  const lettering = p.letter(text, 700, 7.6, BODY_FONT, 4, LINE);
  p.g.save();
  p.g.shadowColor = 'rgba(14,4,24,.85)';
  p.g.shadowBlur = 5 * p.view.scale;
  p.print(text, lettering, CX, y, P.turquoise);
  p.g.shadowColor = 'rgba(0,0,0,0)';
  p.g.shadowBlur = 0;
  p.print(text, lettering, CX, y, P.turquoise);
  p.g.restore();
}
