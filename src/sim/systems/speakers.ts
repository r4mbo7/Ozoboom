import type { TrapCadence, TrapEffect } from '../../data/types';
import { coreRoom } from '../damage';
import { touches } from '../effects';
import type { SimState, SpeakerState, Vec2 } from '../state';
import { dropSpeakerDie } from './dice';
import { fire } from '../trap-fire';
import { NONE } from '../none';
import type { StepContext } from './types';

// Where a plugged speaker's aura comes from, moved onto each speaker in turn.
const auraSource: { x: number; y: number; readonly direction: Vec2 } = {
  x: 0,
  y: 0,
  direction: { x: 1, y: 0 },
};

export function speakers(ctx: StepContext): void {
  const { state, set, tempo, enemyObstacles, enemyGrid } = ctx;
  const definitions = set.speakers ?? NONE;
  const beat = state.events.some((event) => event.type === 'beat');
  if (state.speakers?.some((speaker) => speaker.plugged) === true) {
    enemyGrid.rebuild(state.enemies);
  }

  for (const speaker of state.speakers ?? NONE) {
    const definition = definitions.find((candidate) => candidate.id === speaker.id);
    if (definition === undefined) {
      throw new Error(`speaker "${speaker.id}" is not in set "${set.id}"`);
    }
    if (speaker.plugged) {
      if (cadence(definition.aura) === 'continuous' || beat) {
        auraSource.x = speaker.x;
        auraSource.y = speaker.y;
        fire({
          state,
          tempo,
          at: auraSource,
          effect: definition.aura,
          contact: 0,
          by: null,
          power: 1,
          damageMul: 1,
          radiusMul: 1,
          obstacles: enemyObstacles,
          enemyGrid,
        });
      }
      continue;
    }
    const needed = definition.plugBars * tempo.ticksPerBar;
    // Left alone, the charge drains as fast as it rose.
    if (!someoneStands(state, speaker)) {
      speaker.plugTicks = Math.max(0, speaker.plugTicks - 1);
      continue;
    }
    speaker.plugTicks += 1;
    if (speaker.plugTicks >= needed) {
      speaker.plugged = true;
      state.volume = (state.volume ?? 0) + 1;
      state.events.push({ type: 'speakerPlugged', speakerId: speaker.id });
      state.events.push({ type: 'volumeChanged', volume: state.volume });
      dropSpeakerDie(ctx, speaker);
      repairCore(state, set.speakerCoreRepair, speaker.id);
    } else if (beat) {
      state.events.push({
        type: 'speakerPlugging',
        speakerId: speaker.id,
        progress: speaker.plugTicks / needed,
      });
    }
  }
}

// On a full stage the repair is lost, and still said: the event carries 0.
function repairCore(state: SimState, share: number | undefined, speakerId: string): void {
  if (share === undefined) {
    return;
  }
  const { core } = state;
  const repaired = Math.min(coreRoom(state), share * core.maxHp);
  core.hp += repaired;
  state.events.push({ type: 'coreRepaired', amount: repaired, speakerId });
}

function cadence(aura: TrapEffect): TrapCadence {
  return aura.kind === 'shockwave' ? 'beat' : 'continuous';
}

function someoneStands(state: SimState, speaker: SpeakerState): boolean {
  return state.players.some(
    (player) =>
      !player.downed && touches({ x: player.x, y: player.y, radius: 0 }, speaker, speaker.radius),
  );
}
