import type { WeaponEffect } from '../../data/types';
import { compound, hurtEnemy, knockBack, touches } from '../effects';
import { type Tempo, ticksIntoBar } from '../../shared/tempo';
import type { WeaponModule } from './types';

const BEAT_ONE = 0;

type HoopEffect = Extract<WeaponEffect, { kind: 'hoop' }>;

// The factor both radii of a hoop of this level are scaled by.
export function hoopReach(effect: HoopEffect, level: number): number {
  return compound(effect.reachPerLevel, level - 1);
}

// The radius a hoop of this level hits at on `tick`: wide on beats 1 and 3, narrow on the shots a
// faster rhythm slips in between. The render draws a firing's thread there.
export function hoopRadius(effect: HoopEffect, level: number, tick: number, tempo: Tempo): number {
  const inBar = ticksIntoBar(tick, tempo);
  const wide = inBar === BEAT_ONE || inBar === tempo.ticksPerBar / 2;
  return (wide ? effect.wideRadius : effect.radius) * hoopReach(effect, level);
}

export const hoop: WeaponModule = {
  fire({ state, tempo, enemyObstacles }, player, slot, definition, { power }) {
    const { effect } = definition;
    if (effect.kind !== 'hoop') {
      throw new Error(`hoop fired for a "${effect.kind}" weapon`);
    }
    const radius = hoopRadius(effect, slot.level, state.tick, tempo);
    for (const enemy of state.enemies) {
      if (enemy.hp > 0 && touches(enemy, player, radius)) {
        hurtEnemy(state, enemy, effect.damage * power, player.id, player);
        knockBack(enemy, player, effect.knockback, enemyObstacles);
      }
    }
    return true;
  },
};
