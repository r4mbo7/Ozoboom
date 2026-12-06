export interface Screen {
  readonly pixelRatio: number;
  // A phone or a tablet: its primary pointer is a finger.
  readonly touch: boolean;
}

export interface Density {
  readonly resolution: number;
  readonly antialias: boolean;
}

const MAX_RESOLUTION = 2;
const LIGHT_RESOLUTION = 0.5;

// `light` draws a quarter of the pixels without antialiasing, for tests that render in software.
// A touch screen that draws at twice its CSS pixels or more goes without antialiasing: its pixels
// are too small for the eye to see the edges, and multisampling is the larger share of what its
// graphics chip spends on a frame (#649).
export function densityOf(screen: Screen, light: boolean): Density {
  if (light) {
    return { resolution: LIGHT_RESOLUTION, antialias: false };
  }
  const resolution = Math.min(screen.pixelRatio, MAX_RESOLUTION);
  return { resolution, antialias: !(screen.touch && resolution >= MAX_RESOLUTION) };
}
