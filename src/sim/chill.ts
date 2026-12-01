import { BARS_PER_PHRASE } from '../shared/tempo';
import type { SimState } from './state';

// A chill on a stage (#600): no bad vibe, no boss, no card choice, and each drop one phrase, so that
// the set's music runs through without waiting.
export function chill(state: SimState): void {
  state.noEnemies = true;
  state.noChoice = true;
  state.set.dropBars = BARS_PER_PHRASE;
}
