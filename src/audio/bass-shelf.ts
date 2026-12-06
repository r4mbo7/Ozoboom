import { BASS_SHELF, bassShelfGain, bassShelfGainAt, type BassStep } from './music-score';

interface BassShelf {
  // Where the music goes in, before the danger filters.
  input: AudioNode;
  // Glides to each step on its beat; a step taken away, or a clock that moved, takes them again.
  follow(steps: readonly BassStep[], currentTime: number, atOnce: boolean): void;
  // Gives the bass back whole, as a festival walk does, until the next steps.
  keepWhole(currentTime: number): void;
}

const BASS_RESET_SECONDS = 0.05;
// A low shelf at 0 dB lets the bass through whole.
const WHOLE_DB = 0;
// A step ahead that the clock moved by more than this, as a choice's resume does, is placed again.
const BASS_MOVED_SECONDS = 0.01;

function sameStep(scheduled: BassStep, step: BassStep | undefined, currentTime: number): boolean {
  return (
    step?.tick === scheduled.tick &&
    step.to === scheduled.to &&
    (step.at <= currentTime || Math.abs(step.at - scheduled.at) <= BASS_MOVED_SECONDS)
  );
}

export function createBassShelf(out: AudioNode): BassShelf {
  const shelf = out.context.createBiquadFilter();
  shelf.type = 'lowshelf';
  shelf.frequency.value = BASS_SHELF.hz;
  shelf.gain.value = bassShelfGain(0);
  shelf.connect(out);
  let scheduled: readonly BassStep[] = [];
  let whole = false;
  const heardAt = (currentTime: number) =>
    whole ? WHOLE_DB : bassShelfGainAt(scheduled, currentTime);
  const glide = (step: BassStep, currentTime: number) => {
    if (step.at < currentTime) {
      shelf.gain.setTargetAtTime(step.to, currentTime, BASS_RESET_SECONDS);
      return;
    }
    shelf.gain.setValueAtTime(step.from, step.at);
    shelf.gain.linearRampToValueAtTime(step.to, step.until);
  };
  return {
    input: shelf,
    follow(steps, currentTime, atOnce) {
      const grows =
        !atOnce &&
        !whole &&
        scheduled.every((step, index) => sameStep(step, steps[index], currentTime));
      if (grows) {
        for (const step of steps.slice(scheduled.length)) {
          glide(step, currentTime);
        }
      } else {
        // Held where its glide is, so that taking the steps again never jumps.
        const heard = heardAt(currentTime);
        shelf.gain.cancelScheduledValues(currentTime);
        shelf.gain.setValueAtTime(heard, currentTime);
        // A step met mid-glide still ends its glide on its beat's end.
        const gliding = steps.find((step) => step.at <= currentTime && currentTime < step.until);
        if (gliding === undefined) {
          shelf.gain.setTargetAtTime(
            bassShelfGainAt(steps, currentTime),
            currentTime,
            BASS_RESET_SECONDS,
          );
        } else {
          shelf.gain.linearRampToValueAtTime(gliding.to, gliding.until);
        }
        for (const step of steps.filter((next) => next.at > currentTime)) {
          glide(step, currentTime);
        }
      }
      scheduled = steps;
      whole = false;
    },
    keepWhole(currentTime) {
      if (whole) {
        return;
      }
      const heard = heardAt(currentTime);
      shelf.gain.cancelScheduledValues(currentTime);
      shelf.gain.setValueAtTime(heard, currentTime);
      shelf.gain.setTargetAtTime(WHOLE_DB, currentTime, BASS_RESET_SECONDS);
      scheduled = [];
      whole = true;
    },
  };
}
