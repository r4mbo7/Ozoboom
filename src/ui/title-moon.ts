import { clamp01, smoothstep } from '../shared/scalar';

export interface MoonState {
  // Her course down into the lake, 0 to 1, which `ui.css` turns into where she is: `--moon-k`.
  readonly course: number;
  readonly shut: boolean;
  // Her reflection's ripples, in units of their 390-wide view.
  readonly sway: number;
  readonly glints: boolean;
}

export const MOON_AT_REST: MoonState = { course: 0, shut: false, sway: 0, glints: false };

const WAIT_MS = 30_000;
const DESCENT_MS = 240_000;
const BLINK_MS = 8000;
const BLINK_FROM = 0.7;
const BLINK_TO = 0.72;
const SWAY_MS = 4000;
const SWAY_REACH = 7;
// Her course moves on this many steps a second: every drawn frame of the menus, under a device pixel
// even at 4K, where she covers up to about 11 device pixels a second.
const COURSE_STEPS_PER_S = 30;

// CSS `ease-in-out`, cubic-bezier(0.42, 0, 0.58, 1): her ripples sway as they did in CSS.
function easeInOut(share: number): number {
  const [x1, x2] = [0.42, 0.58];
  const at = (t: number, p1: number, p2: number) =>
    3 * p1 * t * (1 - t) ** 2 + 3 * p2 * t * t * (1 - t) + t ** 3;
  const slope = (t: number) =>
    3 * x1 * (1 - t) ** 2 + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
  let t = share;
  for (let step = 0; step < 6; step++) {
    t = clamp01(t - (at(t, x1, x2) - share) / slope(t));
  }
  return at(t, 0, 1);
}

// Her height in the sky, as `ui.css` works it out from her course: her reflection shows while she
// is close above the lake and until she has sunk under it.
function glintsAt(course: number): boolean {
  const eased = smoothstep(course);
  const start = ((eased - 0.8) * (eased - 1)) / 0.8;
  const end = (eased * (eased - 0.8)) / 0.2;
  const height = 5 * start - 0.6 * end;
  return height > -0.5 && height < 2;
}

export function moonAt(sinceShownMs: number): MoonState {
  const step = Math.floor((sinceShownMs * COURSE_STEPS_PER_S) / 1000);
  const perMs = COURSE_STEPS_PER_S / 1000;
  const course = clamp01((step - WAIT_MS * perMs) / (DESCENT_MS * perMs));
  const shows = course > 0 && course < 1;
  const inBlink = (sinceShownMs % BLINK_MS) / BLINK_MS;
  const swayShare = (sinceShownMs % (2 * SWAY_MS)) / SWAY_MS;
  const there = swayShare < 1 ? swayShare : 2 - swayShare;
  return {
    course,
    shut: shows && inBlink >= BLINK_FROM && inBlink < BLINK_TO,
    sway: SWAY_REACH * (2 * easeInOut(there) - 1),
    glints: glintsAt(course),
  };
}

export interface MoonClock {
  arrive(): void;
  // At rest while the title is still, starting her course over once it moves again.
  at(still: boolean): MoonState;
}

export function createMoonClock(now: () => number): MoonClock {
  let origin = now();
  let wasStill = false;
  return {
    arrive() {
      origin = now();
    },
    at(still) {
      if (still) {
        wasStill = true;
        return MOON_AT_REST;
      }
      if (wasStill) {
        wasStill = false;
        origin = now();
      }
      return moonAt(now() - origin);
    },
  };
}
