import { clamp } from '../../shared/scalar';
import { lookup, type ResolvedContent } from '../content';
import { gustDrift } from '../gusts';
import type { PickupState, PlayerState, SimState, VibeMilestone } from '../state';
import { statValue } from '../stats';
import { tallyOf } from '../tally';
import { volumeMul } from '../volume';
import type { StepContext } from './types';
import { inRun } from './departures';

export function pickups({ state, content, set }: StepContext): void {
  const drift = gustDrift(state);
  let kept = 0;
  for (const pickup of state.pickups) {
    if (pickup.flight !== undefined) {
      pickup.flight.ticksLeft -= 1;
      if (pickup.flight.ticksLeft <= 0) {
        delete pickup.flight;
      }
      state.pickups[kept] = pickup;
      kept += 1;
      continue;
    }
    pickup.ticksLeft -= 1;
    if (drift !== undefined) {
      pickup.x = clamp(pickup.x + drift.x, 0, state.arena.width);
      pickup.y = clamp(pickup.y + drift.y, 0, state.arena.height);
    }
    const swept = sweptTo(state, pickup);
    const collector = swept ?? nearestCollector(state, content, pickup);
    const speed = set.pickups.speed * (swept === undefined ? 1 : SWEPT_SPEED_MUL);
    if (collector !== undefined && attract(pickup, collector, speed)) {
      collect(state, pickup, collector);
      continue;
    }
    if (pickup.ticksLeft > 0) {
      state.pickups[kept] = pickup;
      kept += 1;
    }
  }
  state.pickups.length = kept;
}

// A vibe swept to a player flies to them that much faster, from anywhere.
const SWEPT_SPEED_MUL = 2;

function sweptTo(state: SimState, pickup: PickupState): PlayerState | undefined {
  if (pickup.drawnBy === undefined) {
    return undefined;
  }
  const player = state.players.find((candidate) => candidate.id === pickup.drawnBy);
  if (player === undefined || player.downed || !inRun(player)) {
    delete pickup.drawnBy;
    return undefined;
  }
  return player;
}

function nearestCollector(
  state: SimState,
  content: ResolvedContent,
  pickup: PickupState,
): PlayerState | undefined {
  let nearest: PlayerState | undefined;
  let nearestSquared = Infinity;
  for (const player of state.players) {
    if (player.downed) {
      continue;
    }
    const reach = statValue(
      player,
      'pickupRadiusMul',
      lookup(content.classes, player.classId, 'class').pickupRadius,
    );
    const dx = player.x - pickup.x;
    const dy = player.y - pickup.y;
    const squared = dx * dx + dy * dy;
    if (squared <= reach * reach && squared < nearestSquared) {
      nearest = player;
      nearestSquared = squared;
    }
  }
  return nearest;
}

function attract(pickup: PickupState, player: PlayerState, speed: number): boolean {
  const dx = player.x - pickup.x;
  const dy = player.y - pickup.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance <= player.radius + speed) {
    return true;
  }
  pickup.x += (dx / distance) * speed;
  pickup.y += (dy / distance) * speed;
  return false;
}

// Pickups taken at once by the first player standing, off the ground.
export function absorbPickups(state: SimState, taken: readonly PickupState[]): void {
  const collector = state.players.find((player) => !player.downed && inRun(player));
  if (collector === undefined || taken.length === 0) {
    return;
  }
  for (const pickup of taken) {
    collect(state, pickup, collector);
  }
  state.pickups = state.pickups.filter((pickup) => !taken.includes(pickup));
}

function collect(state: SimState, pickup: PickupState, player: PlayerState): void {
  const amount = pickup.amount * volumeMul(state);
  // Downed players too, so that the whole team levels up together.
  for (const member of state.players) {
    if (inRun(member)) {
      member.vibes += amount;
    }
  }
  const before = Math.floor(state.stats.vibesCollected);
  state.stats.vibesCollected += amount;
  tallyOf(player).vibes += amount;
  state.events.push({
    type: 'pickupCollected',
    playerId: player.id,
    kind: pickup.kind,
    amount: pickup.amount,
  });
  const milestone = milestoneCrossed(before, Math.floor(state.stats.vibesCollected));
  if (milestone !== null) {
    state.events.push({ type: 'vibesMilestone', milestone });
  }
}

function milestoneCrossed(before: number, after: number): VibeMilestone | null {
  if (Math.floor(after / 1000) > Math.floor(before / 1000)) {
    return 'thousand';
  }
  return Math.floor(after / 100) > Math.floor(before / 100) ? 'hundred' : null;
}
