import type { VibeRainRules } from '../../data/types';
import { rotate } from '../../shared/angle';
import { nextFloat } from '../../shared/prng';
import { BEATS_PER_BAR, ticksIntoBar } from '../../shared/tempo';
import { NONE } from '../none';
import { clearOfObstacles } from '../obstacles';
import type { SpeakerState } from '../state';
import type { StepContext } from './types';

// A vibe is drawn about that wide.
const LANDING_GAP = 8;

export function vibeRain(ctx: StepContext): void {
  const { state, set, tempo } = ctx;
  const rules = set.vibeRain;
  if (rules === undefined) {
    return;
  }
  if (state.events.some((event) => event.type === 'speakerPlugged')) {
    state.vibeRainTicks = rules.bars * tempo.ticksPerBar;
  }
  const ticksLeft = state.vibeRainTicks ?? 0;
  if (ticksLeft <= 0) {
    return;
  }
  state.vibeRainTicks = ticksLeft - 1;

  const speakers = state.speakers ?? NONE;
  let plugged = 0;
  for (const speaker of speakers) {
    if (speaker.plugged) {
      plugged += 1;
    }
  }
  const perBar = rules.dropsPerBar * plugged;
  // On the beats, then the eighths, then the sixteenths, as the shower thickens.
  const grid = BEATS_PER_BAR * (perBar <= BEATS_PER_BAR ? 1 : perBar <= 2 * BEATS_PER_BAR ? 2 : 4);
  const inBar = ticksIntoBar(state.tick, tempo);
  for (let step = 0; step < grid; step++) {
    if (Math.floor((step * tempo.ticksPerBar) / grid) !== inBar) {
      continue;
    }
    const end = Math.ceil(((step + 1) * perBar) / grid);
    for (let drop = Math.ceil((step * perBar) / grid); drop < end; drop++) {
      const source = nthPlugged(speakers, drop % plugged);
      if (source !== undefined) {
        lob(ctx, rules, source);
      }
    }
  }
}

function nthPlugged(speakers: readonly SpeakerState[], nth: number): SpeakerState | undefined {
  let seen = 0;
  for (const speaker of speakers) {
    if (speaker.plugged) {
      if (seen === nth) {
        return speaker;
      }
      seen += 1;
    }
  }
  return undefined;
}

function lob(
  { state, set, tempo, obstacles }: StepContext,
  rules: VibeRainRules,
  from: SpeakerState,
): void {
  const { core } = state;
  const dx = from.x - core.x;
  const dy = from.y - core.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const side = rotate(
    { x: dx / distance, y: dy / distance },
    (nextFloat(state.rng) - 0.5) * Math.PI,
  );
  const nearest = core.radius + LANDING_GAP;
  const reach = nearest + nextFloat(state.rng) * (rules.radius - nearest);
  const { x, y } = clearOfObstacles(
    { x: core.x + side.x * reach, y: core.y + side.y * reach },
    LANDING_GAP,
    obstacles,
  );
  const ticks = rules.flightBeats * tempo.ticksPerBeat;
  state.pickups.push({
    id: state.nextEntityId,
    kind: 'vibes',
    amount: rules.amount,
    x,
    y,
    prevX: x,
    prevY: y,
    ticksLeft: set.pickups.lifetimeTicks,
    flight: { ticksLeft: ticks, ticks, fromX: from.x, fromY: from.y },
  });
  state.nextEntityId += 1;
}
