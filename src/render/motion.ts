import { MAIN_TEMPO, TICK_RATE_HZ, type Tempo } from '../shared/tempo';

const MAX_FLASHES_PER_SECOND = 3;
export const MIN_TICKS_BETWEEN_FLASHES = Math.ceil(TICK_RATE_HZ / MAX_FLASHES_PER_SECOND);

export function easeOutQuad(share: number): number {
  return 1 - (1 - share) * (1 - share);
}

export function easeOutCubic(share: number): number {
  return 1 - (1 - share) ** 3;
}

export function easeInOutCubic(share: number): number {
  return share < 0.5 ? 4 * share * share * share : 1 - (-2 * share + 2) ** 3 / 2;
}

export function beatEnvelope(ticksSinceBeat: number, tempo: Tempo = MAIN_TEMPO): number {
  const decay = tempo.ticksPerBar / 2;
  if (ticksSinceBeat < 0 || ticksSinceBeat >= decay) {
    return 0;
  }
  const remaining = 1 - ticksSinceBeat / decay;
  return remaining * remaining;
}

const HEART_DECAY_BEATS = 0.2;
const HEART_SECOND_BEATS = 0.25;
const HEART_SECOND = 0.6;

function heartSwell(beats: number): number {
  if (beats < 0 || beats >= HEART_DECAY_BEATS) {
    return 0;
  }
  const remaining = 1 - beats / HEART_DECAY_BEATS;
  return remaining * remaining;
}

export function heartbeat(
  ticksSinceBeat: number,
  { ticksPerBeat }: Pick<Tempo, 'ticksPerBeat'>,
): number {
  const beats = ticksSinceBeat / ticksPerBeat;
  return heartSwell(beats) + HEART_SECOND * heartSwell(beats - HEART_SECOND_BEATS);
}

export class FlashLimiter {
  private lastStart = Number.NEGATIVE_INFINITY;

  tryStart(tick: number): boolean {
    if (tick - this.lastStart < MIN_TICKS_BETWEEN_FLASHES) {
      return false;
    }
    this.lastStart = tick;
    return true;
  }
}

const BLINK_PHASE_TICKS = 3;
export const BLINK_TWICE_TICKS = 3 * BLINK_PHASE_TICKS;

// Lit, dark, lit from `fromTick`, then gone: two quick flashes, and no more within the second, under the
// budget of three. Calm mode holds it lit as long.
export function blinkTwiceLit(now: number, fromTick: number, calm: boolean): boolean {
  const since = now - fromTick;
  if (since < 0 || since >= BLINK_TWICE_TICKS) {
    return false;
  }
  return calm || Math.floor(since / BLINK_PHASE_TICKS) % 2 === 0;
}
