import type { PeerId, Transport } from './types';

const SAMPLES = 8;
const FIRST_PINGS = 5;
const FIRST_PING_MS = 200;
export const PING_MS = 1000;
// A page that was not asked for this long slept or stalled: its clock may have stopped meanwhile,
// and its next answer alone replaces what it knew. It plays on meanwhile: a hidden tab that Chrome
// wakes once a minute would otherwise never play.
const STALE_MS = 3000;

interface Sample {
  roundTrip: number;
  offset: number;
}

export interface GuestClock {
  // The host's clock now, in ms; null until a ping measured it.
  now(): number | null;
  readonly roundTripMs: number | null;
  // The delay the host last said it plays its frames behind.
  readonly hostDelayMs: number;
  // Called a few times a second: sends the ping that is due.
  keep(): void;
  close(): void;
}

// A guest's copy of its host's clock: of its last pings, the one with the shortest round trip
// says how far the two clocks stand apart.
export function createGuestClock(
  transport: Transport,
  hostId: PeerId,
  now: () => number,
): GuestClock {
  const samples: Sample[] = [];
  let best: Sample | null = null;
  let pings = 0;
  let pingedAt = 0;
  let keptAt: number | null = null;
  let trustedFrom = -Infinity;
  let hostDelayMs = 0;

  const stop = transport.onMessage((from, message) => {
    if (from !== hostId || message.type !== 'pong' || message.sent < trustedFrom) {
      return;
    }
    const received = now();
    const roundTrip = received - message.sent;
    if (roundTrip < 0) {
      return;
    }
    samples.push({ roundTrip, offset: message.at - (message.sent + received) / 2 });
    if (samples.length > SAMPLES) {
      samples.shift();
    }
    best = samples.reduce((shortest, sample) =>
      sample.roundTrip < shortest.roundTrip ? sample : shortest,
    );
    hostDelayMs = message.delay;
  });

  return {
    now() {
      return best === null ? null : now() + best.offset;
    },
    get roundTripMs() {
      return best?.roundTrip ?? null;
    },
    get hostDelayMs() {
      return hostDelayMs;
    },
    keep() {
      const at = now();
      if (keptAt !== null && at - keptAt > STALE_MS) {
        samples.length = 0;
        pings = 0;
        trustedFrom = at;
      }
      keptAt = at;
      if (pings > 0 && at - pingedAt < (pings < FIRST_PINGS ? FIRST_PING_MS : PING_MS)) {
        return;
      }
      pings += 1;
      pingedAt = at;
      transport.send(hostId, {
        type: 'ping',
        sent: at,
        ...(best === null ? {} : { oneWay: best.roundTrip / 2 }),
      });
    },
    close: stop,
  };
}
