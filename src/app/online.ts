import { generateCode, hostPeerId, normalizeCode } from '../net/code';
import {
  type LockstepHooks,
  type LockstepSource,
  type Pace,
  SEAT_HOLD_MS,
  createGuestSource,
  createHostSource,
} from '../net/lockstep';
import { createPeerTransport, type PeerTransport } from '../net/peerjs';
import { createRoom, sendToGuests, startMessage, type Room, type StartMessage } from '../net/room';
import type { PeerId, Role, RoomScreen, Seat } from '../net/types';
import { t } from '../shared/i18n';
import type { PlayerId } from '../sim/state';
import type { LobbyModel, Notice, Ui } from '../ui';
import { type LobbyDefaults, everyoneReady, hostScreen, lobbyModel } from './online-lobby';
import { connectionText, hostSilentText, refusalText } from './online-text';
import { createLeaveGuard } from './leave-guard';
import { enteredRoom, forgetRoom } from './room-memory';
import { createClockKeeper, createHostWatch, createRoundTripProbe } from './online-watch';

export interface OnlineMatch {
  readonly role: Role;
  readonly start: StartMessage;
  readonly localPlayer: PlayerId;
  readonly source: LockstepSource;
}

export interface Interruption {
  readonly notice: Notice;
  readonly details: string;
  readonly desyncTick?: number;
}

export interface OnlineEnv extends LobbyDefaults {
  readonly ui: Pick<Ui, 'showLobby' | 'updateLobby'>;
  readonly classIds: readonly string[];
  classId(): string;
  pseudo(): string;
  trackId(): string;
  version(): string;
  // The clock and the tick the game steps by.
  readonly pace: Pace;
  onMatch(match: OnlineMatch): void;
  // Before the lobby shows again, the host having taken the team back to it.
  onLobby(): void;
  onInterruption(interruption: Interruption): void;
  onGuestLeft(playerId: PlayerId): void;
  // Kept by the tab through a reload: a guest's room, to come back to it.
  readonly tab: () => Storage | null;
}

export interface Online {
  readonly active: boolean;
  readonly role: Role | null;
  // 0 outside a match.
  readonly players: number;
  readonly pending: number;
  readonly roundTripMs: number | null;
  readonly connectMs: number | null;
  // The ms since a guest last heard its host during a game; 0 otherwise.
  readonly hostSilentMs: number;
  // For tests: the link stalls `ms`, then delivers what it held back.
  cutLink(ms: number): void;
  open(): void;
  createRoom(): void;
  joinRoom(code: string): void;
  setSeatName(name: string): void;
  setSeatClass(classId: string): void;
  // Host only.
  setStage(setId: string): void;
  // Host only.
  setNight(endless: boolean, festival: boolean): void;
  // Host only: the room goes back to the characters, or on to the stages.
  setScreen(screen: RoomScreen): void;
  // The own seat locks in its character, or unlocks it: the room moves to the stages once all are.
  setSeatReady(ready: boolean): void;
  // Host only, on the stages: starts the set, every seat ready.
  launch(): void;
  matchEnded(): void;
  // Host only, from the end screen.
  relaunch(): void;
  // Host only, from the end screen or the pause: the whole team goes back to the lobby.
  backToLobby(): void;
  leave(): void;
}

// The host sends a frame every tick: a guest that hears nothing for this long has lost it, as the
// host has lost the guest.
const HOST_SILENCE_MS = SEAT_HOLD_MS;

type Phase = 'idle' | 'lobby' | 'playing' | 'ended';

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

export function createOnline(env: OnlineEnv): Online {
  let transport: PeerTransport | null = null;
  let room: Room | null = null;
  let role: Role | null = null;
  let code: string | null = null;
  let source: LockstepSource | null = null;
  let phase: Phase = 'idle';
  let error: string | null = null;
  let interrupted = false;
  let busy = false;
  let generation = 0;
  let lobbyShown = false;
  let players = 0;
  let connectMs: number | null = null;
  const clockKeeper = createClockKeeper();
  const leaveGuard = createLeaveGuard(window);
  const roundTrip = createRoundTripProbe(() => transport?.roundTripMs());
  const hostWatch = createHostWatch({
    now: () => performance.now(),
    timeoutMs: HOST_SILENCE_MS,
    watching: () => phase === 'playing',
    silent: hostWentSilent,
  });
  const lockstepHooks: LockstepHooks = {
    onDesync(tick) {
      if (phase === 'playing') {
        interrupt({ notice: 'desync', details: `Tick ${String(tick)}`, desyncTick: tick });
      }
    },
    onPeerLeft(playerId) {
      if (phase === 'playing') {
        env.onGuestLeft(playerId);
      }
    },
    onPeerBack(left, peer) {
      room?.comeBack(left, peer);
    },
    onHostLeft() {
      interrupt({ notice: 'hostLeft', details: '' });
    },
    onFellBehind() {
      interrupt({ notice: 'connectionLost', details: t('Your tab fell too far behind.') });
    },
    onSeatLost() {
      interrupt({ notice: 'connectionLost', details: hostSilentText(HOST_SILENCE_MS / 1000) });
    },
  };

  function model(): LobbyModel {
    return lobbyModel({ room, role, code, localPeer: transport?.id, error }, env, window.location);
  }

  function showLobby(): void {
    if (lobbyShown) {
      env.ui.updateLobby(model());
    } else {
      lobbyShown = true;
      env.ui.showLobby(model());
    }
  }

  function closeSource(): void {
    clockKeeper.stop();
    source?.close();
    source = null;
  }

  function teardown(): void {
    leaveGuard.disarm();
    generation += 1;
    busy = false;
    hostWatch.stop();
    closeSource();
    room?.dispose();
    room = null;
    transport?.close();
    transport = null;
    role = null;
    code = null;
    phase = 'idle';
    interrupted = false;
    players = 0;
    roundTrip.stop();
    connectMs = null;
  }

  // A room that failed or ended has nothing to come back to after a reload.
  function failLobby(text: string): void {
    forgetRoom(env.tab);
    teardown();
    error = text;
    showLobby();
  }

  function interrupt(interruption: Interruption): void {
    if (interrupted || (phase !== 'playing' && phase !== 'ended')) {
      return;
    }
    interrupted = true;
    phase = 'ended';
    leaveGuard.disarm();
    forgetRoom(env.tab);
    env.onInterruption(interruption);
  }

  function hostWentSilent(): void {
    clockKeeper.stop();
    source?.close();
    interrupt({ notice: 'connectionLost', details: hostSilentText(HOST_SILENCE_MS / 1000) });
  }

  function launched(
    match: StartMessage,
    activeSource: LockstepSource,
    localPlayer: PlayerId,
  ): void {
    // A guest still playing the game before when the host starts again: its source stops listening.
    closeSource();
    source = activeSource;
    clockKeeper.start(() => {
      activeSource.keepClock();
    });
    phase = 'playing';
    interrupted = false;
    players = match.players.length;
    if (role === null) {
      throw new Error('A match cannot start outside a room');
    }
    env.onMatch({ role, start: match, localPlayer, source: activeSource });
  }

  function hostSource(seats: readonly Seat[]): LockstepSource {
    if (transport === null) {
      throw new Error('No transport to host a match');
    }
    return createHostSource(transport, seats, [0], lockstepHooks, env.pace);
  }

  function guestSource(localPlayer: PlayerId): LockstepSource {
    if (transport === null || code === null) {
      throw new Error('No transport to join a match');
    }
    return createGuestSource(transport, hostPeerId(code), [localPlayer], lockstepHooks, env.pace);
  }

  function handleStart(start: StartMessage): void {
    if (room === null || transport === null) {
      return;
    }
    if (role === 'host') {
      launched(start, hostSource(room.seats), 0);
    } else {
      const localPlayer = room.localSeat?.playerId;
      if (localPlayer === undefined) {
        throw new Error('The host started a game without a seat for this player');
      }
      launched(start, guestSource(localPlayer), localPlayer);
    }
    roundTrip.start();
    if (role === 'guest') {
      hostWatch.start();
    }
  }

  function transportFailed(failure: Error): void {
    if (phase === 'playing' || phase === 'ended') {
      // The broker only matters to those who have yet to join: a game goes on without it.
      if (failure.message.startsWith('PeerJS broker')) {
        console.warn(failure.message);
      } else {
        interrupt({ notice: 'connectionLost', details: failure.message });
      }
    } else {
      failLobby(connectionText(failure));
    }
  }

  // During a game a channel that closes is a cut: it opens again, or the silence ends the game.
  function peerLeft(peer: PeerId, as: Role, roomCode: string): void {
    if (as === 'guest' && peer === hostPeerId(roomCode)) {
      if (phase === 'lobby') {
        failLobby(t('The host closed the room'));
      } else if (phase === 'ended') {
        interrupt({ notice: 'hostLeft', details: '' });
      }
    }
  }

  function enterRoom(opened: PeerTransport, as: Role, roomCode: string): void {
    transport = opened;
    role = as;
    code = roomCode;
    phase = 'lobby';
    const joined = createRoom(opened, as, {
      version: env.version(),
      name: env.pseudo(),
      classId: env.classId(),
      classIds: env.classIds,
      setId: env.stageId(),
      endless: env.endless(),
      festival: env.festival(),
    });
    room = joined;
    enteredRoom(env.tab, as, roomCode);
    leaveGuard.arm();
    joined.onChange(roomChanged);
    joined.onStart(handleStart);
    // During a game, a refusal is the seat lost after a cut: the lockstep says so.
    joined.onRefused((reason) => {
      if (phase === 'lobby') {
        failLobby(refusalText(reason));
      }
    });
    opened.onMessage(() => {
      hostWatch.heard();
    });
    const mine = generation;
    // The transport's close on leaving calls back: the room left, its channels no longer speak.
    opened.onPeer((peer, change) => {
      if (change === 'left' && generation === mine) {
        peerLeft(peer, as, roomCode);
      }
    });
    showLobby();
  }

  async function connect(as: Role, roomCode: string): Promise<void> {
    if (busy) {
      return;
    }
    teardown();
    busy = true;
    const mine = generation;
    error = null;
    const began = performance.now();
    try {
      const opened = await createPeerTransport({
        role: as,
        code: roomCode,
        onError(failure) {
          if (generation === mine) {
            transportFailed(failure);
          }
        },
      });
      if (generation !== mine) {
        opened.close();
        return;
      }
      connectMs = Math.round(performance.now() - began);
      enterRoom(opened, as, roomCode);
    } catch (failure) {
      if (generation === mine) {
        failLobby(connectionText(failure));
      }
    } finally {
      if (generation === mine) {
        busy = false;
      }
    }
  }

  // Every seat locked in, the host takes the room on to the stages; one unlocked there, back.
  function followReadiness(): void {
    const screen = hostScreen(role, room);
    if (screen !== null) {
      room?.setScreen(screen);
    }
  }

  function launch(): void {
    if (room !== null && room.screen === 'stage' && everyoneReady(role, room.seats)) {
      room.start(room.setId ?? env.stageId(), randomSeed(), env.trackId());
    }
  }

  // During a game, only the host taking the team back to the lobby changes the room.
  function roomChanged(): void {
    if (phase === 'lobby') {
      showLobby();
      followReadiness();
      return;
    }
    phase = 'lobby';
    interrupted = false;
    players = 0;
    hostWatch.stop();
    roundTrip.stop();
    closeSource();
    env.onLobby();
    lobbyShown = false;
    showLobby();
  }

  function relaunch(): void {
    if (room === null || transport === null || role !== 'host') {
      return;
    }
    // Its bye goes out before the start, never to the sources the guests open for the new game.
    closeSource();
    const { seats } = room;
    const start = startMessage(seats, {
      seed: randomSeed(),
      setId: room.setId ?? env.stageId(),
      trackId: env.trackId(),
      endless: room.endless,
      festival: room.festival,
    });
    sendToGuests(transport, seats, start);
    launched(start, hostSource(seats), 0);
  }

  return {
    get active() {
      return transport !== null;
    },
    get role() {
      return role;
    },
    get players() {
      return players;
    },
    get pending() {
      return source?.pending ?? 0;
    },
    get roundTripMs() {
      return roundTrip.ms;
    },
    get connectMs() {
      return connectMs;
    },
    get hostSilentMs() {
      return role === 'guest' && phase === 'playing' ? hostWatch.silentMs() : 0;
    },
    cutLink(ms) {
      transport?.cut(ms);
    },
    open() {
      teardown();
      error = null;
      lobbyShown = true;
      env.ui.showLobby(model());
    },
    createRoom() {
      void connect('host', generateCode());
    },
    joinRoom(typed) {
      if (!lobbyShown) {
        lobbyShown = true;
        env.ui.showLobby(model());
      }
      const roomCode = normalizeCode(typed);
      if (roomCode === null) {
        failLobby(t('This code isn’t valid'));
        return;
      }
      void connect('guest', roomCode);
    },
    setSeatName(name) {
      room?.setSeat({ name });
    },
    setSeatClass(classId) {
      room?.setSeat({ classId });
    },
    setStage(setId) {
      room?.setStage(setId);
    },
    setNight(endless, festival) {
      room?.setEndless(endless);
      room?.setFestival(festival);
    },
    setScreen(screen) {
      room?.setScreen(screen);
    },
    setSeatReady(ready) {
      room?.setSeat({ ready });
    },
    launch,
    matchEnded() {
      if (phase !== 'playing') {
        return;
      }
      phase = 'ended';
      // The host closes its source when it starts again or leaves, a guest's own game being over.
      if (role === 'guest') {
        clockKeeper.stop();
        source?.close();
      }
    },
    relaunch,
    backToLobby() {
      if (room !== null && role === 'host' && phase !== 'lobby') {
        room.reopen();
      }
    },
    leave() {
      teardown();
      lobbyShown = false;
      error = null;
    },
  };
}
