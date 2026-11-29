import type { SteeringOverride } from './specials/types';
import type { EnemyState, SimState } from './state';
import type { StepContext } from './systems/types';

export const RING_SIZE = 8;
// A turn in 96 ticks, three seconds and a bit.
const NOTCH = { x: 0.9978589232386035, y: 0.06540312923014306 };
const EIGHTH = { x: 0.7071067811865476, y: 0.7071067811865476 };
const SQUASH = 0.9;
const CATCH_UP_SPEED_MUL = 3;

export function turnRing(ring: { x: number; y: number }): void {
  const x = ring.x * NOTCH.x - ring.y * NOTCH.y;
  const y = ring.x * NOTCH.y + ring.y * NOTCH.x;
  const length = Math.sqrt(x * x + y * y) || 1;
  ring.x = x / length;
  ring.y = y / length;
}

export function ringTarget(state: SimState, enemy: EnemyState): SteeringOverride | undefined {
  const { ringOf } = enemy;
  if (ringOf === undefined) {
    return undefined;
  }
  const boss = state.enemies.find((other) => other.id === ringOf.id);
  if (boss?.ring === undefined || boss.hp <= 0) {
    return undefined;
  }
  let x = boss.ring.x;
  let y = boss.ring.y;
  for (let turn = 0; turn < ringOf.slot; turn += 1) {
    const turnedX = x * EIGHTH.x - y * EIGHTH.y;
    y = x * EIGHTH.y + y * EIGHTH.x;
    x = turnedX;
  }
  return {
    target: {
      x: boss.x + x * ringOf.orbit,
      y: boss.y + y * ringOf.orbit * SQUASH,
      radius: 0,
    },
    speedMul: CATCH_UP_SPEED_MUL,
  };
}

// Before the deaths: the ring of a chased boss goes with him, that of a boss gone otherwise is freed.
export function rings({ state }: StepContext): void {
  for (const enemy of state.enemies) {
    const { ringOf } = enemy;
    if (ringOf === undefined) {
      continue;
    }
    const boss = state.enemies.find((other) => other.id === ringOf.id);
    if (boss === undefined) {
      delete enemy.ringOf;
    } else if (boss.hp <= 0 && enemy.hp > 0) {
      enemy.hp = 0;
      const player = state.players[ringOf.slot % state.players.length];
      if (player !== undefined) {
        enemy.lastHitBy = player.id;
      }
      delete enemy.ringOf;
    }
  }
}
