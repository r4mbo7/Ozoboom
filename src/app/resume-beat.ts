import type { AudioEngine } from '../audio/types';
import type { CommandSource, Role } from '../net/types';
import type { Renderer } from '../render/types';
import type { SimState } from '../sim/state';

export interface ResumeBeat {
  // The page time of the beat the game waits for, its cards answered; null when it does not wait.
  readonly at: number | null;
  // Asks the music, and tells the renderer when the answer changes.
  sync(state: SimState): number | null;
}

export type BeatStep = 'waits' | 'stepped' | 'stalled';

// One step of the game on the music's beat: none while the music waits for the line its cards set,
// unless `goesOn`, asked only then; else one step, after which the line that step set is read at once, for
// the cards to land on it. `resumed` hears the line a step went past. `stalled`: the source had no
// step yet.
export function stepOnBeat(
  beat: ResumeBeat,
  state: () => SimState,
  step: () => boolean,
  goesOn: () => boolean,
  resumed: (line: number) => void,
): BeatStep {
  const line = beat.at;
  if (beat.sync(state()) !== null && !goesOn()) {
    return 'waits';
  }
  if (!step()) {
    return 'stalled';
  }
  if (beat.sync(state()) !== line && line !== null) {
    resumed(line);
  }
  return 'stepped';
}

export interface BeatSteps {
  // One step of the game on the music's beat.
  step(): BeatStep;
  // The game holds its steps for something else than a beat line.
  hold(): void;
  // A new game owes its source no hold of the game before.
  forget(): void;
}

export interface BeatStepsEnv {
  readonly beat: ResumeBeat;
  state(): SimState;
  step(): boolean;
  goesOn(): boolean;
  resumed(line: number): void;
  source(): Pick<CommandSource, 'resumed'>;
}

// Steps on the beat, and tells the source when the game takes its steps up again after a hold, for
// the frames it kept to play on from there; not when the game runs after a host that went on.
export function createBeatSteps(env: BeatStepsEnv): BeatSteps {
  let held = false;

  function stepFromHold(): boolean {
    if (held) {
      held = false;
      if (env.beat.at === null) {
        env.source().resumed();
      }
    }
    return env.step();
  }

  return {
    step() {
      const stepped = stepOnBeat(
        env.beat,
        () => env.state(),
        stepFromHold,
        () => env.goesOn(),
        (line) => {
          env.resumed(line);
        },
      );
      held ||= stepped === 'waits';
      return stepped;
    },
    hold() {
      held = true;
    },
    forget() {
      held = false;
    },
  };
}

// The steps of an online game in one animation frame: the shared clock paces them, so each frame
// plays those whose instant has come, a late peer up to `budget`; `played` hears each one.
export function playDue(
  budget: number,
  playing: () => boolean,
  step: () => BeatStep,
  played: () => void,
): void {
  for (let left = budget; left > 0 && playing() && step() === 'stepped'; left--) {
    played();
  }
}

// A guest whose host frames piled up a beat deep: its host went on without waiting. Only a guest's
// source counts frames of a host: a replay's counts the steps left to play.
export function hostWentOn(role: Role | null, pending: number, ticksPerBeat: number): boolean {
  return role === 'guest' && pending >= ticksPerBeat;
}

export function createResumeBeat(
  audio: Pick<AudioEngine, 'waitsForBeat'>,
  renderer: Pick<Renderer, 'setOptions'>,
): ResumeBeat {
  let at: number | null = null;
  return {
    get at() {
      return at;
    },
    sync(state) {
      const next = audio.waitsForBeat(state);
      if (next !== at) {
        at = next;
        renderer.setOptions({ resumesAt: next });
      }
      return next;
    },
  };
}
