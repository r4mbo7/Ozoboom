// The game draws about 60 frames a second, the menus about 30: a 120 Hz screen redraws a scene
// that barely moved twice as often as the eye needs, and keeps the graphics card busy for it.
export const GAME_FPS = 60;
export const MENU_FPS = 30;

const REFRESH_SAMPLES = 16;
// Past this delta the tab was hidden or the page hitched: not a refresh of the screen.
const MAX_REFRESH_MS = 250;

// The n whose rate, one refresh in n, is closest to `maxFps`, the higher rate on a tie: a strict
// cap would judder on a screen it does not divide (a 75 Hz screen shows a frame in four twice at 60).
export function framesPerDraw(refreshHz: number, maxFps: number): number {
  if (!Number.isFinite(maxFps)) {
    return 1;
  }
  let best = 1;
  for (let n = 2; refreshHz / (n - 1) > maxFps; n++) {
    if (Math.abs(refreshHz / n - maxFps) < Math.abs(refreshHz / best - maxFps)) {
      best = n;
    }
  }
  return best;
}

export interface FramePace {
  // Called on every animation frame, drawn or not: their timestamps measure the refresh.
  draws(timeMs: number, maxFps: number): boolean;
}

export function createFramePace(): FramePace {
  const deltas: number[] = [];
  let last: number | null = null;
  let drawnAt: number | null = null;

  function interval(): number | null {
    if (deltas.length < 2) {
      return null;
    }
    const sorted = [...deltas].sort((a, b) => a - b);
    const middle = sorted.length / 2;
    return sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[Math.floor(middle)] ?? 0);
  }

  return {
    draws(timeMs, maxFps) {
      if (last !== null) {
        const delta = timeMs - last;
        if (delta > 0 && delta < MAX_REFRESH_MS) {
          deltas.push(delta);
          if (deltas.length > REFRESH_SAMPLES) {
            deltas.shift();
          }
        }
      }
      last = timeMs;
      const refreshMs = interval();
      const n = refreshMs === null ? 1 : framesPerDraw(1000 / refreshMs, maxFps);
      // Half a refresh of slack: a frame stamped a little early still draws on its refresh.
      const due =
        drawnAt === null ||
        refreshMs === null ||
        timeMs < drawnAt ||
        timeMs - drawnAt >= (n - 0.5) * refreshMs;
      if (due) {
        drawnAt = timeMs;
      }
      return due;
    },
  };
}
