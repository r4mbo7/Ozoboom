import type { SimState } from '../sim/state';

const RECORD_PREFIX = 'ozoboom.record.';

// One record per night: a scene's set, endless or not, or the whole festival.
export function recordKey(state: SimState): string {
  if (state.festival !== undefined) {
    return `${RECORD_PREFIX}festival`;
  }
  const endless = state.set.endlessFromTick === undefined ? '' : '.endless';
  return `${RECORD_PREFIX}${state.setId}${endless}`;
}

// A set already reached its end on this device; a storage that fails holds none.
export function hasRecord(storage: () => Storage | null): boolean {
  try {
    const stored = storage();
    if (stored === null) {
      return false;
    }
    for (let index = 0; index < stored.length; index += 1) {
      if (stored.key(index)?.startsWith(RECORD_PREFIX) === true) {
        return true;
      }
    }
    return false;
  } catch (error) {
    if (error instanceof DOMException) {
      return false;
    }
    throw error;
  }
}

// The record before this score, null when none was kept; a storage that fails keeps none.
export function keepRecord(
  storage: () => Storage | null,
  state: SimState,
  score: number,
): number | null {
  const key = recordKey(state);
  try {
    const stored = Number(storage()?.getItem(key) ?? Number.NaN);
    const best = Number.isInteger(stored) && stored >= 0 ? stored : null;
    if (best === null || score > best) {
      storage()?.setItem(key, String(score));
    }
    return best;
  } catch (error) {
    if (error instanceof DOMException) {
      return null;
    }
    throw error;
  }
}
