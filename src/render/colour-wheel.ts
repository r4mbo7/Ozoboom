import { clamp01, lerp, smoothstep } from '../shared/scalar';
import { luminance } from './ground-sun';
import { mixColor } from './palette';

// [hue in degrees, saturation, lightness], saturation and lightness from 0 to 1.
export type Hsl = readonly [number, number, number];

const LIGHTNESS_STEPS = 20;

function shortWay(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

export function hslColor([hue, saturation, lightness]: Hsl): number {
  const span = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number): number => {
    const k = (n + (((hue % 360) + 360) % 360) / 30) % 12;
    return Math.round(255 * (lightness - span * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (channel(0) << 16) | (channel(8) << 8) | channel(4);
}

export function hslOf(color: number): Hsl {
  const red = ((color >> 16) & 0xff) / 255;
  const green = ((color >> 8) & 0xff) / 255;
  const blue = (color & 0xff) / 255;
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const lightness = (high + low) / 2;
  const span = high - low;
  if (span === 0) {
    return [0, 0, lightness];
  }
  const sector =
    high === red
      ? (green - blue) / span
      : high === green
        ? (blue - red) / span + 2
        : (red - green) / span + 4;
  return [(sector * 60 + 360) % 360, span / (1 - Math.abs(2 * lightness - 1)), lightness];
}

// From one hue to the next the short way round the colour wheel: every step stays a neon.
export function turn(from: Hsl, to: Hsl, share: number): Hsl {
  const k = smoothstep(clamp01(share));
  return [from[0] + shortWay(from[0], to[0]) * k, lerp(from[1], to[1], k), lerp(from[2], to[2], k)];
}

// From `base` toward the hue of `toward` round the wheel by `share`, the short way, keeping the
// saturation of `base` and as light as the plain mix toward `target` would be: never through grey.
export function wheel(base: number, target: number, toward: number, share: number): number {
  if (share <= 0) {
    return base;
  }
  const [from, saturation] = hslOf(base);
  const hue = from + shortWay(from, hslOf(toward)[0]) * share;
  const wanted = luminance(mixColor(base, target, share));
  let low = 0;
  let high = 1;
  for (let step = 0; step < LIGHTNESS_STEPS; step += 1) {
    const middle = (low + high) / 2;
    if (luminance(hslColor([hue, saturation, middle])) < wanted) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return hslColor([hue, saturation, (low + high) / 2]);
}
