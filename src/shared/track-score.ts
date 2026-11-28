// What `pnpm sounds` measured of an artist's file, read by the map (K1, K2 of
// docs/plans/main-stage-music.md). A level is two digits per sixteenth of the file, `00` (60 dB
// under full scale or quieter) to `99` (full scale), linear in decibels.

// A loop or an opening: three bands, and the sixteenths a kick starts on (`1`, else `0`).
export interface LoopScore {
  readonly lows: string;
  readonly mids: string;
  readonly highs: string;
  readonly kicks: string;
}

export interface StemScore {
  readonly level: string;
}

// What a moment plays: its opening once, then its loop.
export interface MomentScore {
  readonly opening: LoopScore | null;
  readonly loop: LoopScore;
}

// The scored files of one track, by segment: a tier's own, counted from 0, else the track's; its
// stems by speaker.
export interface TrackScore {
  readonly tiers: Readonly<Record<number, Readonly<Partial<Record<string, MomentScore>>>>>;
  readonly track: Readonly<Partial<Record<string, MomentScore>>>;
  readonly stems: Readonly<Partial<Record<string, StemScore>>>;
}

export const SIXTEENTHS_PER_BAR = 16;
export const LEVEL_DIGITS = 2;
export const LEVEL_TOP = 99;
export const LEVEL_RANGE_DB = 60;
