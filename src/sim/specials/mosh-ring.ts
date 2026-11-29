import { touches } from '../effects';
import { RING_SIZE, turnRing } from '../rings';
import type { SpecialModule } from './types';
import type { EnemyState, SimState } from '../state';

const LOST_REACHES = 1;

// The ring slots held this tick, reset by each boss in turn.
const taken = new Array<boolean>(RING_SIZE).fill(false);

// A member now after the player who taunted this tick has been torn away.
function free(state: SimState, enemy: EnemyState, reach: number, boss: EnemyState): boolean {
  if (enemy.hp <= 0 || !touches(enemy, boss, reach * LOST_REACHES)) {
    return true;
  }
  for (const event of state.events) {
    if (event.type === 'taunted' && event.playerId === enemy.target) {
      return true;
    }
  }
  return false;
}

// `src/sim/rings.ts` walks the members to their places.
export const moshRing: SpecialModule = ({ state }, boss, effect) => {
  if (effect.kind !== 'moshRing') {
    return;
  }
  boss.ring ??= { x: 1, y: 0 };
  turnRing(boss.ring);
  taken.fill(false);
  let held = 0;
  for (const enemy of state.enemies) {
    if (enemy.ringOf?.id !== boss.id) {
      continue;
    }
    if (free(state, enemy, effect.reach, boss)) {
      delete enemy.ringOf;
    } else if (taken[enemy.ringOf.slot] === false) {
      taken[enemy.ringOf.slot] = true;
      held += 1;
    }
  }
  if (held === RING_SIZE || !state.events.some((event) => event.type === 'bar')) {
    return;
  }
  const candidates = state.enemies
    .filter(
      (enemy) =>
        enemy !== boss &&
        !enemy.isBoss &&
        enemy.hp > 0 &&
        enemy.ringOf === undefined &&
        enemy.escaped !== true &&
        enemy.fleeing !== true &&
        enemy.clingingTo === undefined &&
        touches(enemy, boss, effect.reach),
    )
    .map((enemy) => {
      const dx = enemy.x - boss.x;
      const dy = enemy.y - boss.y;
      return { enemy, far: dx * dx + dy * dy };
    })
    .sort((a, b) => a.far - b.far || a.enemy.id - b.enemy.id);
  for (let slot = 0; slot < RING_SIZE && candidates.length > 0; slot += 1) {
    if (taken[slot] === true) {
      continue;
    }
    const next = candidates.shift();
    if (next !== undefined) {
      next.enemy.ringOf = { id: boss.id, slot, orbit: effect.orbit };
    }
  }
};
