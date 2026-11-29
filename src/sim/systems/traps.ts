import type { TrapCadence } from '../../data/types';
import type { SimState } from '../state';
import { fireTrap, trapDefinition, trapSilenced } from '../trap-fire';
import { moveTrap } from '../trap-moves';
import { rechargeTraps, wearTraps } from '../trap-wear';
import { FULL_STEPS } from '../full';
import { NONE } from '../none';
import type { StepContext } from './types';

export function traps(ctx: StepContext): void {
  const { state, commands } = ctx;
  for (const player of state.players) {
    for (const action of commands.get(player.id)?.actions ?? NONE) {
      if (action.type === 'moveTrap' && FULL_STEPS.tookPoseKey?.(ctx, player.id) !== true) {
        moveTrap(ctx, player);
      }
    }
  }

  if (state.traps.length > 0) {
    ctx.enemyGrid.rebuild(state.enemies);
  }
  markFiring(state);
  fireAll(ctx, true);
  for (const enemy of state.enemies) {
    enemy.slowFactor = 1;
    enemy.stunTicks = Math.max(0, enemy.stunTicks - 1);
  }
  fireAll(ctx, false);
  for (const trap of state.traps) {
    if (trap.shortedTicks !== undefined) {
      trap.shortedTicks -= 1;
      if (trap.shortedTicks <= 0) {
        delete trap.shortedTicks;
      }
    }
  }
  rechargeTraps(ctx);
  wearTraps(ctx);
}

const firing: Record<TrapCadence, boolean> = {
  beat: false,
  bar: false,
  drop: false,
  continuous: true,
};

function markFiring(state: SimState): void {
  firing.beat = false;
  firing.bar = false;
  firing.drop = false;
  for (const event of state.events) {
    firing.beat ||= event.type === 'beat';
    firing.bar ||= event.type === 'bar';
    firing.drop ||= event.type === 'segment' && event.segment === 'drop';
  }
}

function fireAll(ctx: StepContext, lures: boolean): void {
  const { state, content } = ctx;
  for (const trap of state.traps) {
    const definition = trapDefinition(content, trap);
    const lure = definition.effect.kind === 'lure';
    if (firing[definition.cadence] && lure === lures && !trapSilenced(state, trap)) {
      fireTrap(ctx, trap, definition);
    }
  }
}
