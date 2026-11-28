import type { SetDefinition } from '../data/types';
import { wrap } from '../shared/scalar';
import { BARS_PER_PHRASE } from '../shared/tempo';
import type { SetProgress } from './state';

// Where an artist's file sits at a moment of the set (K9 of docs/plans/full/sound-files.md): the
// loop deck places it in seconds, the map reads its score in sixteenths. Every length and position
// below is in the caller's one unit.

// The bars of its tier before a moment starts, as the stage lasts them: its buildup before its
// break, and its break too before its drop.
export function barsIntoTier(
  { tier, segment }: Pick<SetProgress, 'tier' | 'segment'>,
  stage: SetDefinition,
): number {
  const definition = stage.tiers[tier];
  if (definition === undefined || segment === 'buildup') {
    return 0;
  }
  const buildup = definition.buildupPhrases * BARS_PER_PHRASE;
  return segment === 'break' ? buildup : buildup + definition.breakBars;
}

// Where a moment's file plays `position` into the moment: inside its opening while it lasts, then
// on its loop from the opening's end.
export function loopSpot(
  position: number,
  opening: number,
  loop: number,
): { readonly part: 'opening' | 'loop'; readonly offset: number } {
  return opening > 0 && position < opening
    ? { part: 'opening', offset: position }
    : { part: 'loop', offset: wrap(position - opening, loop) };
}

// Where a drop and its loop sit in their tier, from its buildup's start.
export interface DropGrid {
  readonly start: number;
  // Where its loop starts, after its opening, and how long it lasts.
  readonly from: number;
  readonly length: number;
}

// Where a moment starts in its tier, and its drop's grid when it is one.
export function tierSpot(
  moment: Pick<SetProgress, 'tier' | 'segment'>,
  stage: SetDefinition,
  bar: number,
  opening: number,
  loop: number,
): { readonly since: number; readonly drop: DropGrid | null } {
  const since = barsIntoTier(moment, stage) * bar;
  return {
    since,
    drop: moment.segment === 'drop' ? { start: since, from: since + opening, length: loop } : null,
  };
}

// Where a stem of `length` plays `into` its tier, and where its file loops back to. It runs through
// its file from its tier's buildup, a file shorter than the moments before the drop looping whole.
// In a drop, past its end, it loops its last part, as long as the drop's loop: on from its end when
// the file runs into the drop, on that loop's grid when it ends before the drop.
export function stemSpot(
  into: number,
  length: number,
  drop: DropGrid | null,
): { readonly offset: number; readonly loopStart: number } {
  if (drop === null) {
    return { offset: wrap(into, length), loopStart: 0 };
  }
  const last = Math.min(drop.length, length);
  const loopStart = length - last;
  if (into < length) {
    return { offset: into, loopStart };
  }
  const from = length > drop.start ? length : drop.from;
  return { offset: loopStart + wrap(into - from, last), loopStart };
}
