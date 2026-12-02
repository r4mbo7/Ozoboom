import type { PlayerCommand } from '../sim/commands';
import { createSimulation, type SimulationOptions } from '../sim';
import type { SimEvent, SimState } from '../sim/state';

export interface Session {
  // The live sim state: its events are those of the last step only.
  readonly state: SimState;
  // The same state, whose events are those of every step since the last endFrame() or endUndrawnFrame().
  readonly frame: SimState;
  // The same state, whose events are those of every step since the last endFrame(): the renderer
  // draws them on the next frame it draws.
  readonly drawn: SimState;
  step(commands: readonly PlayerCommand[]): void;
  endFrame(): void;
  // The end of a frame the screen did not draw: its events wait in `drawn` for the next one.
  endUndrawnFrame(): void;
}

function withEvents(state: SimState, events: readonly SimEvent[]): SimState {
  return new Proxy(state, {
    get(target, key, receiver) {
      if (key === 'events') {
        return events;
      }
      const value: unknown = Reflect.get(target, key, receiver);
      return value;
    },
  });
}

// The renderer and the interface see the state once a frame, the sim once a step.
export function createSession(options: SimulationOptions): Session {
  const simulation = createSimulation(options);
  const { state } = simulation;
  const frameEvents: SimEvent[] = [...state.events];
  const drawnEvents: SimEvent[] = [...state.events];

  return {
    state,
    frame: withEvents(state, frameEvents),
    drawn: withEvents(state, drawnEvents),
    step(commands) {
      simulation.step(commands);
      frameEvents.push(...state.events);
      drawnEvents.push(...state.events);
    },
    endFrame() {
      frameEvents.length = 0;
      drawnEvents.length = 0;
    },
    endUndrawnFrame() {
      frameEvents.length = 0;
    },
  };
}
