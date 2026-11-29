import type { PlayerState } from '../state';
import type { StepContext } from './types';

// Online, a player whose peer left no longer counts in the run, though their body stays on the stage.
export function inRun(player: Pick<PlayerState, 'gone'>): boolean {
  return player.gone !== true;
}

// A player whose peer left is gone for good, offers dropped, so that nobody waits for their choice.
export function departures({ state, commands }: StepContext): void {
  for (const player of state.players) {
    if (
      player.gone === true ||
      commands.get(player.id)?.actions.some((action) => action.type === 'leave') !== true
    ) {
      continue;
    }
    player.gone = true;
    player.pendingLevelUps = 0;
    state.pendingUpgrades = state.pendingUpgrades.filter((offer) => offer.playerId !== player.id);
  }
}
