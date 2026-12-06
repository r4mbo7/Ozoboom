import {
  IDLE_INPUT,
  type PlayerAction,
  type PlayerCommand,
  type PlayerInput,
} from '../sim/commands';
import { hashState } from '../sim/replay';
import type { PlayerId, SimState } from '../sim/state';
import { clamp } from '../shared/scalar';
import { TICKS_PER_BAR } from '../shared/tempo';
import { createGuestClock } from './clock';
import { createFrameQueue, type Frame } from './frame-queue';
import { quantizeCommand } from './wire';
import type { CommandSource, PeerId, Seat, Transport } from './types';

const LEAVE: PlayerAction = { type: 'leave' };

// The frames a peer keeps until it plays them. A guest's tab paused for longer than this (under
// five minutes) loses its place: onFellBehind.
export const GUEST_QUEUE_CAPACITY = 8192;
// A command carries at most one of each of the five actions a player emits, and several of a guest
// reach the host within one tick: past this, the rest of that tick's are dropped.
export const MAX_GUEST_ACTIONS_PER_TICK = 16;
// The host plays a frame this long after it sequenced it: the longest one-way trip of its guests and
// a tick for jitter. A guest whose link needs more plays late.
export const MAX_DELAY_TICKS = 5;
const DELAY_SLEW_MS = 1;
// Two frames further apart than a tick, its rounding to a ms and that slew: the host held or lost time.
const STEP_SLACK_MS = 1 + DELAY_SLEW_MS;
// The time a late host makes up, a frame a step, as a hidden tab's wake does: past it the time is
// dropped.
const HOST_BACKFILL_MS = 2000;
// A seat waits this long from the last word of its guest, whose link may come back.
export const SEAT_HOLD_MS = 15_000;
// A guest whose commands stop this many ticks stands still until they come back.
const IDLE_AFTER_TICKS = 15;
const TOKEN_BYTES = 16;
const HOST_COMMAND_WINDOW = 64;
const HASH_RING_SIZE = 4;
// The fingerprints of guests that reached a bar before the host, kept until it gets there.
const EARLY_HASHES = 16;

export interface Pace {
  // The page's clock, in ms.
  now(): number;
  readonly tickMs: number;
}

// A card choice holds the tick for several steps whose states differ: only the step that reaches the bar is hashed.
function reachesBar(state: SimState, lastTick: number): boolean {
  return state.tick > lastTick && state.tick % TICKS_PER_BAR === 0;
}

export interface LockstepHooks {
  onDesync(tick: number): void;
  onHostLeft(): void;
  onFellBehind(): void;
  onPeerLeft(playerId: PlayerId): void;
  // A guest whose channel closed took its seat back, on the channel `peer`.
  onPeerBack(left: PeerId, peer: PeerId): void;
  // The host refused this guest its seat back: its cut lasted too long.
  onSeatLost(): void;
}

export interface LockstepSource extends CommandSource {
  // Bounded by constants, whatever the length of the game.
  readonly retained: number;
  // The ms from a gesture of this peer to the instant its frame plays; null on a guest whose clock
  // is not measured yet.
  readonly gestureMs: number | null;
  // How far the clock stands between the frame last played and the next, from 0 to 1.
  frameProgress(): number;
  // Called a few times a second: a guest keeps its copy of the host's clock.
  keepClock(): void;
}

function progress(now: number | null, takenAt: number | null, tickMs: number): number {
  return now === null || takenAt === null ? 1 : clamp((now - takenAt) / tickMs, 0, 1);
}

interface HashEntry {
  tick: number;
  hash: string;
}

interface Pending {
  tick: number;
  input: PlayerInput;
  actions: PlayerAction[];
}

interface Guest {
  playerId: PlayerId;
  peer: PeerId | null;
  token: string;
  heardAt: number;
  inputTick: number;
  gone: boolean;
  // From its first command of this game: what it said before belongs to the game a restart ended.
  playing: boolean;
  // Half the shortest round trip its pings measured; 0 before the first.
  oneWayMs: number;
  lastInput: PlayerInput;
  ring: (Pending | undefined)[];
}

function seatToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// The frames sent over the last SEAT_HOLD_MS, for a guest whose channel closed to get those it missed.
function createFrameHistory(capacity: number) {
  const frames = new Array<Frame | undefined>(capacity).fill(undefined);
  const waits = new Float64Array(capacity);
  let next = 0;
  return {
    get size() {
      return Math.min(next, capacity);
    },
    get oldest() {
      return next - Math.min(next, capacity);
    },
    push(tick: number, wait: number, frame: Frame) {
      frames[tick % capacity] = frame;
      waits[tick % capacity] = wait;
      next = tick + 1;
    },
    at(tick: number): { wait: number; commands: Frame } {
      return { wait: waits[tick % capacity] ?? 0, commands: frames[tick % capacity] ?? [] };
    },
  };
}

export function createHostSource(
  transport: Transport,
  seats: readonly Seat[],
  localPlayers: readonly PlayerId[],
  hooks: Pick<LockstepHooks, 'onDesync' | 'onPeerLeft'> &
    Partial<Pick<LockstepHooks, 'onPeerBack'>>,
  pace: Pace,
): LockstepSource {
  const { tickMs } = pace;
  const guests: Guest[] = seats
    .filter((seat) => !localPlayers.includes(seat.playerId))
    .map((seat) => ({
      playerId: seat.playerId,
      peer: seat.peer,
      token: seatToken(),
      heardAt: pace.now(),
      inputTick: 0,
      gone: seat.peer === null,
      playing: false,
      oneWayMs: 0,
      lastInput: IDLE_INPUT,
      ring: new Array<Pending | undefined>(HOST_COMMAND_WINDOW).fill(undefined),
    }));
  const hashes = new Array<HashEntry | undefined>(HASH_RING_SIZE).fill(undefined);
  const queue = createFrameQueue(GUEST_QUEUE_CAPACITY);
  const history = createFrameHistory(
    Math.min(Math.ceil(SEAT_HOLD_MS / tickMs), GUEST_QUEUE_CAPACITY),
  );
  let early: HashEntry[] = [];
  let own: PlayerCommand[] = [];
  let tick = 0;
  let sequenceAt: number | null = null;
  let sentAt = 0;
  let delay = 0;
  let delayTarget = 0;
  let lastStateTick = 0;
  // The last beat line the game held its frames for, from the frame `tick` on: kept for a guest
  // that comes back before playing that frame.
  let line: { readonly tick: number; readonly at: number } | null = null;
  let desynced = false;
  let closed = false;

  function desync(at: number): void {
    if (desynced) {
      return;
    }
    desynced = true;
    transport.broadcast({ type: 'desync', tick: at });
    hooks.onDesync(at);
  }

  function leave(guest: Guest): void {
    if (guest.gone) {
      return;
    }
    guest.gone = true;
    guest.ring.fill(undefined);
    hooks.onPeerLeft(guest.playerId);
  }

  function receiveCommand(from: PeerId, at: number, command: PlayerCommand): void {
    const guest = guests.find((g) => g.playerId === command.playerId && g.peer === from);
    if (guest === undefined || guest.gone || at >= tick + HOST_COMMAND_WINDOW) {
      return;
    }
    guest.playing = true;
    const target = Math.max(at, tick);
    const index = target % HOST_COMMAND_WINDOW;
    // Only the host says a player left.
    const actions = command.actions.filter((action) => action.type !== 'leave');
    const slot = guest.ring[index];
    if (slot?.tick === target) {
      slot.input = command.input;
      slot.actions.push(...actions.slice(0, MAX_GUEST_ACTIONS_PER_TICK - slot.actions.length));
    } else {
      guest.ring[index] = {
        tick: target,
        input: command.input,
        actions: actions.slice(0, MAX_GUEST_ACTIONS_PER_TICK),
      };
    }
  }

  function answerPing(from: PeerId, sent: number, oneWay: number | undefined): void {
    const asking = guests.filter((g) => g.peer === from && !g.gone);
    if (asking.length === 0) {
      return;
    }
    for (const guest of asking) {
      guest.oneWayMs = oneWay ?? guest.oneWayMs;
    }
    transport.send(from, { type: 'pong', sent, at: pace.now(), delay });
  }

  // Every peer plays a bar at the same instant: a guest's fingerprint can come before the host's own.
  function receiveHash(at: number, hash: string): void {
    const reached = hashes[(at / TICKS_PER_BAR) % HASH_RING_SIZE];
    if (reached?.tick === at) {
      if (reached.hash !== hash) {
        desync(at);
      }
    } else if (at > lastStateTick && at % TICKS_PER_BAR === 0) {
      early = [...early.slice(-(EARLY_HASHES - 1)), { tick: at, hash }];
    }
  }

  // The seat comes back to the token's guest, on the channel it asks from, with the frames it missed.
  function rejoin(from: PeerId, token: string, received: number): void {
    const guest = guests.find((g) => g.token === token && !g.gone);
    // The host may hold its steps past a seat's hold: the deadline is read here too. The channel
    // stays open for the refusal, which the guest closes on reading.
    const expired = guest !== undefined && pace.now() - guest.heardAt > SEAT_HOLD_MS;
    if (guest === undefined || expired || received < history.oldest || received > tick) {
      transport.send(from, { type: 'refused', reason: 'started', version: '' });
      if (expired) {
        leave(guest);
      }
      return;
    }
    const left = guest.peer;
    guest.peer = from;
    guest.heardAt = pace.now();
    if (left !== null) {
      hooks.onPeerBack?.(left, from);
    }
    for (let at = received; at < tick; at++) {
      transport.send(from, { type: 'frame', tick: at, ...history.at(at) });
    }
    if (line !== null && line.tick >= received) {
      transport.send(from, { type: 'resume', ...line });
    }
  }

  for (const guest of guests) {
    if (guest.peer !== null) {
      transport.send(guest.peer, { type: 'token', token: guest.token });
    }
  }

  const stopMessages = transport.onMessage((from, message) => {
    if (closed) {
      return;
    }
    if (message.type === 'rejoin') {
      rejoin(from, message.token, message.received);
      return;
    }
    for (const guest of guests) {
      if (guest.peer === from) {
        guest.heardAt = pace.now();
      }
    }
    if (message.type === 'command') {
      receiveCommand(from, message.tick, message.command);
      return;
    }
    if (message.type === 'ping') {
      answerPing(from, message.sent, message.oneWay);
      return;
    }
    const fromGuests = guests.filter((g) => g.peer === from && g.playing);
    if (fromGuests.length === 0) {
      return;
    }
    switch (message.type) {
      case 'hash':
        receiveHash(message.tick, message.hash);
        break;
      case 'desync':
        desync(message.tick);
        break;
      case 'bye':
        fromGuests.forEach(leave);
        break;
      default:
        break;
    }
  });
  function guestCommand(guest: Guest): PlayerCommand {
    const index = tick % HOST_COMMAND_WINDOW;
    const slot = guest.ring[index];
    guest.ring[index] = undefined;
    if (guest.gone) {
      return { playerId: guest.playerId, input: IDLE_INPUT, actions: [LEAVE] };
    }
    if (slot?.tick === tick) {
      guest.lastInput = slot.input;
      guest.inputTick = tick;
      return { playerId: guest.playerId, input: slot.input, actions: slot.actions };
    }
    const input = tick - guest.inputTick > IDLE_AFTER_TICKS ? IDLE_INPUT : guest.lastInput;
    return { playerId: guest.playerId, input, actions: [] };
  }

  // A closed channel holds the seat too: only `bye` and the silence of SEAT_HOLD_MS free it.
  // Its channel, stalled or not, closes too: the room frees the seat, and a later rejoin is refused.
  function leaveSilent(now: number): void {
    for (const guest of guests) {
      if (!guest.gone && now - guest.heardAt > SEAT_HOLD_MS) {
        leave(guest);
        if (guest.peer !== null) {
          transport.disconnect(guest.peer);
        }
      }
    }
  }

  // The actions of a step that sequenced no frame wait for the next one.
  function keepOwn(local: readonly PlayerCommand[]): void {
    const waiting = own;
    own = [];
    for (const command of local) {
      if (!localPlayers.includes(command.playerId)) {
        continue;
      }
      const quantized = quantizeCommand(command);
      const kept = waiting.find((before) => before.playerId === quantized.playerId)?.actions ?? [];
      own.push(
        kept.length === 0 ? quantized : { ...quantized, actions: [...kept, ...quantized.actions] },
      );
    }
  }

  function longestOneWay(): number | null {
    const present = guests.filter((g) => !g.gone);
    return present.length === 0 ? null : Math.max(...present.map((g) => g.oneWayMs));
  }

  function sequence(at: number): void {
    if (tick % TICKS_PER_BAR === 0) {
      const oneWay = longestOneWay();
      delayTarget = oneWay === null ? 0 : Math.min(oneWay + tickMs, MAX_DELAY_TICKS * tickMs);
    }
    delay =
      tick === 0 ? delayTarget : delay + clamp(delayTarget - delay, -DELAY_SLEW_MS, DELAY_SLEW_MS);
    const playsAt = Math.max(sentAt, Math.floor(at + delay));
    leaveSilent(pace.now());
    const commands = [...own, ...guests.map(guestCommand)];
    own = own.map((command) =>
      command.actions.length === 0 ? command : { ...command, actions: [] },
    );
    const wait = playsAt - sentAt;
    transport.broadcast({ type: 'frame', tick, wait, commands });
    history.push(tick, wait, commands);
    queue.push(commands, playsAt);
    sentAt = playsAt;
    tick += 1;
  }

  return {
    next(local) {
      if (desynced || closed) {
        return null;
      }
      keepOwn(local);
      const now = pace.now();
      if (sequenceAt === null || now - sequenceAt > HOST_BACKFILL_MS) {
        sequenceAt = now;
      }
      // One frame a step: a host too slow for the clock slows the game, and never sequences ahead
      // of what it plays.
      if (sequenceAt <= now && !queue.full) {
        sequence(sequenceAt);
        sequenceAt += tickMs;
      }
      return queue.take(now);
    },
    stepped(state: SimState) {
      if (reachesBar(state, lastStateTick)) {
        const hash = hashState(state);
        hashes[(state.tick / TICKS_PER_BAR) % HASH_RING_SIZE] = { tick: state.tick, hash };
        const differs = early.some((entry) => entry.tick === state.tick && entry.hash !== hash);
        early = early.filter((entry) => entry.tick > state.tick);
        if (differs) {
          desync(state.tick);
        }
      }
      lastStateTick = Math.max(lastStateTick, state.tick);
    },
    resumed() {
      // From the line its guests were told for these frames, which the game reaches within an
      // animation frame; a hold with no line (a stage loading its sounds) from now.
      const lineAt = line?.tick === tick - queue.size ? line.at : Infinity;
      const now = Math.min(lineAt, pace.now());
      queue.resume(now, tickMs + STEP_SLACK_MS);
      const last = queue.lastAt;
      sequenceAt = last === null ? now : last + tickMs - delay;
    },
    get pending() {
      return queue.due(pace.now());
    },
    resumesAt(at) {
      const from = tick - queue.size;
      if (line?.tick === from || desynced || closed) {
        return;
      }
      line = { tick: from, at };
      transport.broadcast({ type: 'resume', ...line });
    },
    line: null,
    get retained() {
      return (
        guests.reduce((sum, g) => sum + g.ring.filter((slot) => slot !== undefined).length, 0) +
        hashes.filter((entry) => entry !== undefined).length +
        early.length +
        history.size +
        queue.size
      );
    },
    get gestureMs() {
      return delay;
    },
    frameProgress() {
      return progress(pace.now(), queue.takenAt, tickMs);
    },
    keepClock: () => undefined,
    close() {
      if (closed) {
        return;
      }
      closed = true;
      transport.broadcast({ type: 'bye' });
      stopMessages();
    },
  };
}

export function createGuestSource(
  transport: Transport,
  hostId: PeerId,
  localPlayers: readonly PlayerId[],
  hooks: Pick<LockstepHooks, 'onDesync' | 'onHostLeft' | 'onFellBehind' | 'onSeatLost'>,
  pace: Pace,
): LockstepSource {
  const { tickMs } = pace;
  const clock = createGuestClock(transport, hostId, () => pace.now());
  const queue = createFrameQueue(GUEST_QUEUE_CAPACITY);
  let received = 0;
  // The instant the frame last received plays at, on the host's clock.
  let receivedAt = 0;
  let commandedAt: number | null = null;
  let lastStateTick = 0;
  // The host's beat line, on its clock: the frame `tick` plays at `at`.
  let hostLine: { readonly tick: number; readonly at: number } | null = null;
  let token: string | null = null;
  // From a channel that closed to the frames the host sends back: those it sends meanwhile come again.
  let rejoining = false;
  let stopped = false;
  let closed = false;

  function halt(): void {
    stopped = true;
    queue.clear();
  }

  function desync(at: number, notifyHost: boolean): void {
    if (stopped) {
      return;
    }
    halt();
    if (notifyHost) {
      transport.broadcast({ type: 'desync', tick: at });
    }
    hooks.onDesync(at);
  }

  function hostLeft(): void {
    if (stopped) {
      return;
    }
    halt();
    hooks.onHostLeft();
  }

  const stopMessages = transport.onMessage((from, message) => {
    if (closed || stopped) {
      return;
    }
    switch (message.type) {
      case 'frame':
        if (from !== hostId || message.tick < received) {
          return;
        }
        if (message.tick > received) {
          if (!rejoining) {
            desync(message.tick, true);
          }
          return;
        }
        rejoining = false;
        if (queue.full) {
          halt();
          transport.broadcast({ type: 'bye' });
          hooks.onFellBehind();
          return;
        }
        receivedAt += message.wait;
        queue.push(message.commands, receivedAt);
        received += 1;
        break;
      case 'resume':
        if (from === hostId && message.tick >= received - queue.size) {
          hostLine = { tick: message.tick, at: message.at };
        }
        break;
      case 'token':
        if (from === hostId) {
          token = message.token;
        }
        break;
      case 'refused':
        if (from === hostId) {
          halt();
          hooks.onSeatLost();
        }
        break;
      case 'desync':
        if (from === hostId) {
          desync(message.tick, false);
        }
        break;
      case 'bye':
        if (from === hostId) {
          hostLeft();
        }
        break;
      default:
        break;
    }
  });
  // A channel to the host that closed is a cut: the one that opens again asks for the seat back.
  const stopPeers = transport.onPeer((peer, change) => {
    if (closed || stopped || peer !== hostId) {
      return;
    }
    if (token === null) {
      if (change === 'left') {
        hostLeft();
      }
      return;
    }
    if (change === 'left') {
      rejoining = true;
    } else {
      transport.send(hostId, { type: 'rejoin', token, received });
    }
  });

  // The game asks for a step several times a tick: one command each half tick reaches the host
  // every tick, and an action never waits. The host plays it in the next frame it sequences.
  function sendCommands(local: readonly PlayerCommand[]): void {
    const now = pace.now();
    const due = commandedAt === null || now - commandedAt >= tickMs / 2;
    for (const command of local) {
      if (localPlayers.includes(command.playerId) && (due || command.actions.length > 0)) {
        transport.broadcast({ type: 'command', tick: received, command });
      }
    }
    if (due) {
      commandedAt = now;
    }
  }

  // The host's line for the frames held, on its clock: the one it sent, or else the frames it
  // sequenced once it went on give it, a tick apart back from the first that follows a gap.
  function lineOnHostClock(): number | null {
    if (hostLine !== null && hostLine.tick === received - queue.size) {
      return hostLine.at;
    }
    const gap = queue.gap(tickMs + STEP_SLACK_MS);
    return gap === null ? null : gap.at - gap.index * tickMs;
  }

  function dueFrame(): Frame | null {
    const now = clock.now();
    return now === null ? null : queue.take(now);
  }

  return {
    next(local) {
      if (stopped || closed) {
        return null;
      }
      sendCommands(local);
      return dueFrame();
    },
    stepped(state: SimState) {
      if (!stopped && !closed && reachesBar(state, lastStateTick)) {
        transport.broadcast({ type: 'hash', tick: state.tick, hash: hashState(state) });
      }
      lastStateTick = Math.max(lastStateTick, state.tick);
    },
    resumed() {
      const now = clock.now();
      if (now !== null) {
        queue.resume(Math.min(lineOnHostClock() ?? Infinity, now), tickMs + STEP_SLACK_MS);
      }
      hostLine = null;
    },
    get pending() {
      const now = clock.now();
      return now === null ? 0 : queue.due(now);
    },
    resumesAt: () => undefined,
    get line() {
      const now = clock.now();
      const at = lineOnHostClock();
      return now === null || at === null ? null : pace.now() + at - now;
    },
    get retained() {
      return queue.size;
    },
    get gestureMs() {
      const { roundTripMs } = clock;
      return roundTripMs === null ? null : roundTripMs / 2 + tickMs + clock.hostDelayMs;
    },
    frameProgress() {
      return progress(clock.now(), queue.takenAt, tickMs);
    },
    keepClock() {
      if (!stopped && !closed) {
        clock.keep();
      }
    },
    close() {
      if (closed) {
        return;
      }
      closed = true;
      transport.broadcast({ type: 'bye' });
      stopMessages();
      stopPeers();
      clock.close();
    },
  };
}
