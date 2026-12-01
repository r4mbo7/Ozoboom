import { TUTORIAL } from '../data/tutorial';
import type { PlayerSlot } from '../sim/initial-state';
import type { GameKind } from '../ui/types';

// A chill's dancer: the Luxiole (#600).
export const CHILL_CLASS = 'mage';

export interface KindStart {
  readonly setId: string;
  readonly endless: boolean;
  readonly festival: boolean;
  // A chill neither records nor ranks.
  readonly records: boolean;
}

// What a game of that kind plays: a run the stage and the modes chosen; the tutorial its own set, never
// endless nor a festival; a chill the stage it was opened on, alone.
export function kindStart(
  kind: GameKind,
  stageId: string,
  modes: { readonly endless: boolean; readonly festival: boolean },
): KindStart {
  const run = kind === 'run';
  return {
    setId: kind === 'tutorial' ? TUTORIAL.id : stageId,
    endless: run && modes.endless,
    festival: run && modes.festival,
    records: kind !== 'chill',
  };
}

// A chill's one seat: the Luxiole, whatever character the player last chose.
export const CHILL_SLOTS: readonly PlayerSlot[] = [{ id: 0, classId: CHILL_CLASS }];
