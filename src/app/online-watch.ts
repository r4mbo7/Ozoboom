const ROUND_TRIP_REFRESH_MS = 2000;
const WATCH_MS = 1000;
const CLOCK_KEEP_MS = 200;

export interface ClockKeeper {
  // Asks at once, then five times a second, in place of what it asked before.
  start(keep: () => void): void;
  stop(): void;
}

// From the launch on, for a guest to know its host's clock before the first frame.
export function createClockKeeper(): ClockKeeper {
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    start(keep) {
      clearInterval(timer);
      keep();
      timer = setInterval(keep, CLOCK_KEEP_MS);
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}

export interface SilenceWatchdog {
  heard(): void;
  expired(): boolean;
  silentMs(): number;
}

export function createSilenceWatchdog(now: () => number, timeoutMs: number): SilenceWatchdog {
  let last = now();
  return {
    heard() {
      last = now();
    },
    expired() {
      return now() - last > timeoutMs;
    },
    silentMs() {
      return now() - last;
    },
  };
}

export interface HostWatch {
  heard(): void;
  // The ms since the host was last heard, 0 when not watching.
  silentMs(): number;
  start(): void;
  stop(): void;
}

export interface HostWatchEnv {
  now(): number;
  readonly timeoutMs: number;
  watching(): boolean;
  silent(): void;
}

export function createHostWatch(env: HostWatchEnv): HostWatch {
  const silence = createSilenceWatchdog(() => env.now(), env.timeoutMs);
  let watch: ReturnType<typeof setInterval> | undefined;
  return {
    heard() {
      silence.heard();
    },
    silentMs() {
      return watch === undefined ? 0 : silence.silentMs();
    },
    start() {
      silence.heard();
      clearInterval(watch);
      watch = setInterval(() => {
        if (env.watching() && silence.expired()) {
          env.silent();
        }
      }, WATCH_MS);
    },
    stop() {
      clearInterval(watch);
      watch = undefined;
    },
  };
}

export interface RoundTripProbe {
  readonly ms: number | null;
  start(): void;
  stop(): void;
}

export function createRoundTripProbe(
  measure: () => Promise<number | null> | undefined,
): RoundTripProbe {
  let ms: number | null = null;
  let refresh: ReturnType<typeof setInterval> | undefined;
  return {
    get ms() {
      return ms;
    },
    start() {
      clearInterval(refresh);
      refresh = setInterval(() => {
        void measure()?.then((value) => {
          ms = value;
        });
      }, ROUND_TRIP_REFRESH_MS);
    },
    stop() {
      clearInterval(refresh);
      refresh = undefined;
      ms = null;
    },
  };
}
