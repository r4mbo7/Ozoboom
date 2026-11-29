import { isBarTick } from '../../shared/tempo';
import { lookup } from '../content';
import { healPlayer, soothe, touches } from '../effects';
import { takeModifiers } from '../stats';
import type { Circle } from '../spatial-hash';
import type { PlayerState, WeaponSlot } from '../state';
import { trailRide } from './trail-ride';
import type { WeaponModule } from './types';

const point = { x: 0, y: 0 };
const NONE: readonly number[] = [];

export const trail: WeaponModule = {
  fire({ state, content, tempo }, player, slot, { effect }, { healPower }) {
    if (effect.kind !== 'trail') {
      return false;
    }
    if (slot.trail === undefined) {
      slot.trail = new Array<number>(effect.lengthTicks * 2).fill(0);
      takeModifiers(player, trailRide(effect), lookup(content.classes, player.classId, 'class'));
    }
    const ring = slot.trail;
    const write = (state.tick % effect.lengthTicks) * 2;
    ring[write] = player.x;
    ring[write + 1] = player.y;
    slot.phase = Math.min(slot.phase + 1, effect.lengthTicks);
    const dashes = dashTrail(slot, player, effect.dashTrailTicks, state.tick);
    for (const enemy of state.enemies) {
      if (enemy.hp > 0 && onTrails(enemy, ring, state.tick, slot.phase, dashes, player.radius)) {
        enemy.slowFactor = Math.min(enemy.slowFactor, effect.slowFactor);
      }
    }
    if (isBarTick(state.tick, tempo)) {
      const on = (body: Circle) =>
        onTrails(body, ring, state.tick, slot.phase, dashes, player.radius);
      for (const ally of state.players) {
        if (!ally.downed && on(ally)) {
          healPlayer(state, ally, effect.healPerBar * healPower, player.id);
        }
      }
      soothe(state, on);
    }
    return true;
  },
};

function onTrails(
  body: Circle,
  ring: readonly number[],
  tick: number,
  filled: number,
  dashes: readonly number[],
  width: number,
): boolean {
  return onTrail(body, ring, tick, filled, width) || onDashTrail(body, dashes, width);
}

// The ring is written at `tick % length`: read back the `filled` most recent samples by age.
function onTrail(
  body: Circle,
  ring: readonly number[],
  tick: number,
  filled: number,
  width: number,
): boolean {
  const length = ring.length / 2;
  for (let age = 0; age < filled; age++) {
    const at = (((tick - age) % length) + length) % length;
    point.x = ring[at * 2] ?? 0;
    point.y = ring[at * 2 + 1] ?? 0;
    if (touches(body, point, width)) {
      return true;
    }
  }
  return false;
}

function dashTrail(
  slot: WeaponSlot,
  player: PlayerState,
  ticks: number | undefined,
  tick: number,
): readonly number[] {
  if (ticks === undefined || (slot.dashTrail === undefined && player.dash === undefined)) {
    return NONE;
  }
  const kept = slot.dashTrail ?? [];
  let fresh = 0;
  while (fresh < kept.length && (kept[fresh + 2] ?? 0) <= tick) {
    fresh += 3;
  }
  kept.splice(0, fresh);
  if (player.dash !== undefined) {
    kept.push(player.x, player.y, tick + ticks);
  }
  if (kept.length === 0) {
    delete slot.dashTrail;
    return NONE;
  }
  slot.dashTrail = kept;
  return kept;
}

function onDashTrail(body: Circle, points: readonly number[], width: number): boolean {
  for (let index = 0; index < points.length; index += 3) {
    point.x = points[index] ?? 0;
    point.y = points[index + 1] ?? 0;
    if (touches(body, point, width)) {
      return true;
    }
  }
  return false;
}
