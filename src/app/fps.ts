export interface FpsMeter {
  frame(timeMs: number): void;
  // Frames per second since the page loaded, or null before two frames.
  average(): number | null;
  // Whole frames per second over the last second, read again every half second so the number can
  // be read; null until a full second was drawn without a gap.
  recent(): number | null;
}

// Past this gap the tab was hidden or the machine asleep: no frame was drawn, nothing to count.
const MAX_FRAME_MS = 1000;
const RECENT_MS = 1000;
const RECENT_REFRESH_MS = 500;

export function createFpsMeter(): FpsMeter {
  let last: number | null = null;
  let frames = 0;
  let elapsedMs = 0;
  // The frames of the last second, and the one that opens it.
  const lastSecond: number[] = [];
  let recent: number | null = null;
  let readAt = 0;

  function count(timeMs: number): void {
    lastSecond.push(timeMs);
    const opens = timeMs - RECENT_MS;
    while ((lastSecond[1] ?? Infinity) <= opens) {
      lastSecond.shift();
    }
    const first = lastSecond[0] ?? timeMs;
    if (first > opens) {
      return;
    }
    if (recent === null || timeMs - readAt >= RECENT_REFRESH_MS) {
      recent = Math.round(((lastSecond.length - 1) * 1000) / (timeMs - first));
      readAt = timeMs;
    }
  }

  return {
    frame(timeMs) {
      const delta = last === null ? null : timeMs - last;
      if (delta !== null && delta > 0 && delta <= MAX_FRAME_MS) {
        frames += 1;
        elapsedMs += delta;
      } else if (delta === null || delta > MAX_FRAME_MS) {
        lastSecond.length = 0;
        recent = null;
      }
      if (delta === null || delta > 0) {
        count(timeMs);
      }
      last = timeMs;
    },
    average() {
      return elapsedMs > 0 ? (frames * 1000) / elapsedMs : null;
    },
    recent() {
      return recent;
    },
  };
}
