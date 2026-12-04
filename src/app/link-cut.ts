import { PING_MS } from '../net/clock';

// A guest that hears nothing from its host for this long shows that its link is cut. During the
// stage entry and a beat wait the host sends no frame, and the guest hears only the pong of its
// clock, every PING_MS and the 200 ms of its keeper: the veil waits for two pongs missed.
const CUT_SHOWN_MS = 2.5 * PING_MS;
// Under the veil, a guest plays the frames it missed this many a frame, unheard: 15 seconds of them in
// a few frames.
const CATCH_UP_TICKS_PER_FRAME = 120;

export interface LinkScene {
  // An online game is on screen.
  readonly playing: boolean;
  // The ms since a guest last heard its host, 0 on the host.
  readonly silentMs: number;
  // The frames whose instant has come and that the game has not played yet.
  readonly pending: number;
}

export interface LinkCut {
  readonly shown: boolean;
  // Once a frame: true when the veil came or went.
  follow(scene: LinkScene): boolean;
  // The steps the game may play this frame.
  budget(normal: number, speed: number): number;
}

// The veil comes with a cut, and goes once the frames the guest missed are played.
export function createLinkCut(): LinkCut {
  let shown = false;
  return {
    get shown() {
      return shown;
    },
    follow({ playing, silentMs, pending }) {
      const next = playing && (silentMs > CUT_SHOWN_MS || (shown && pending > 1));
      const changed = next !== shown;
      shown = next;
      return changed;
    },
    budget(normal, speed) {
      return shown ? CATCH_UP_TICKS_PER_FRAME * speed : normal;
    },
  };
}
