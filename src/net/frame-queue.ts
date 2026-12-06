import type { PlayerCommand } from '../sim/commands';

export type Frame = readonly PlayerCommand[];

export interface FrameQueue {
  readonly size: number;
  readonly full: boolean;
  // The instant the newest frame plays at; null when empty.
  readonly lastAt: number | null;
  // The instant the frame last taken was due at; null before the first.
  readonly takenAt: number | null;
  push(frame: Frame, at: number): void;
  // The oldest frame, once its instant has come.
  take(now: number): Frame | null;
  due(now: number): number;
  // The game held its steps past the oldest frame's instant: it plays from `now`, and so does each
  // frame that follows it no further apart than `step`, those sequenced before the host held too.
  resume(now: number, step: number): void;
  // The first frame further than `step` past the one before it, from the frame last taken: how many
  // come before it and its instant; null when none.
  gap(step: number): { readonly index: number; readonly at: number } | null;
  clear(): void;
}

// The frames a peer has yet to play, each with the instant it plays at, on the host's clock.
export function createFrameQueue(capacity: number): FrameQueue {
  const frames = new Array<Frame | undefined>(capacity).fill(undefined);
  const instants = new Float64Array(capacity);
  let head = 0;
  let size = 0;
  let takenAt: number | null = null;

  const instantAt = (index: number): number => instants[(head + index) % capacity] ?? 0;

  return {
    get size() {
      return size;
    },
    get full() {
      return size === capacity;
    },
    get lastAt() {
      return size === 0 ? null : instantAt(size - 1);
    },
    get takenAt() {
      return takenAt;
    },
    push(frame, at) {
      if (size === capacity) {
        throw new RangeError('The frame queue is full');
      }
      const index = (head + size) % capacity;
      frames[index] = frame;
      instants[index] = at;
      size += 1;
    },
    take(now) {
      const frame = frames[head];
      if (frame === undefined || instantAt(0) > now) {
        return null;
      }
      takenAt = instantAt(0);
      frames[head] = undefined;
      head = (head + 1) % capacity;
      size -= 1;
      return frame;
    },
    due(now) {
      let count = 0;
      while (count < size && instantAt(count) <= now) {
        count += 1;
      }
      return count;
    },
    resume(now, step) {
      if (size === 0) {
        return;
      }
      const late = now - instantAt(0);
      if (late <= 0) {
        return;
      }
      let before = instantAt(0);
      for (let index = 0; index < size; index++) {
        const at = instantAt(index);
        if (at - before > step) {
          return;
        }
        instants[(head + index) % capacity] = at + late;
        before = at;
      }
    },
    gap(step) {
      let before = takenAt ?? instantAt(0);
      for (let index = 0; index < size; index++) {
        const at = instantAt(index);
        if (at - before > step) {
          return { index, at };
        }
        before = at;
      }
      return null;
    },
    clear() {
      frames.fill(undefined);
      head = 0;
      size = 0;
    },
  };
}
