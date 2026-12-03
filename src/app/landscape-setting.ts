import { reloadWholePage } from './forced-landscape';
import { forcesLandscape } from './prefs';
import type { Settings } from './settings';
import { readItem, writeItem } from './storage';

const RETURN_KEY = 'ozoboom.stageReturn';

// Where the reload comes back: never in the room a link left in the address named.
export type Return = 'stage' | 'title';

type StorageOf = () => Storage | null;

export interface LandscapeSettingEnv {
  readonly settings: Pick<Settings, 'remember'>;
  readonly storage: StorageOf;
  // Kept by the tab through a reload.
  readonly tab: StorageOf;
  readonly page: Parameters<typeof reloadWholePage>[0];
  // The stage picked on the stage choice, null from another screen.
  stageChosen(): string | null;
}

// The frame comes and goes with a reload, after which the stage choice opens again.
export function createLandscapeSetting(env: LandscapeSettingEnv): (enabled: boolean) => void {
  return (enabled) => {
    env.settings.remember('forceLandscape', enabled);
    if (forcesLandscape(env.storage) !== enabled) {
      return;
    }
    const stageId = env.stageChosen();
    if (stageId !== null) {
      env.settings.remember('stageId', stageId);
    }
    const back: Return = stageId === null ? 'title' : 'stage';
    writeItem(env.tab, RETURN_KEY, back);
    reloadWholePage(env.page);
  };
}

// For one start.
export function takeReturn(tab: StorageOf): Return | null {
  const back = readItem(tab, RETURN_KEY);
  if (back === null) {
    return null;
  }
  tab()?.removeItem(RETURN_KEY);
  return back === 'title' ? 'title' : 'stage';
}
