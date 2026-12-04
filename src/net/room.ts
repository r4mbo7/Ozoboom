import { freeClassId, isFreeClass } from '../shared/class-choice';
import { trimPlayerName } from '../shared/player-name';
import type { PlayerSlot } from '../sim/initial-state';
import { PLAYER_IDS, type PlayerId } from '../sim/state';
import type { NetMessage, PeerId, Role, RoomScreen, Seat, Transport } from './types';

const MAX_SEATS = PLAYER_IDS.length;

export type RefusalReason = 'version' | 'full' | 'started';
export type StartMessage = Extract<NetMessage, { type: 'start' }>;

export interface RoomProfile {
  version: string;
  name: string;
  classId: string;
  // Known classes: an unknown or taken one becomes the first one left.
  classIds: readonly string[];
  // Host only.
  setId?: string;
  // Host only.
  endless?: boolean;
  // Host only.
  festival?: boolean;
}

export interface Room {
  readonly role: Role;
  readonly seats: readonly Seat[];
  // Null until the host gives this peer a seat.
  readonly localSeat: Seat | null;
  // Null until a guest hears of the host's pick.
  readonly setId: string | null;
  // Host only.
  setStage(setId: string): void;
  readonly endless: boolean;
  // Host only.
  setEndless(endless: boolean): void;
  readonly festival: boolean;
  // Host only.
  setFestival(festival: boolean): void;
  // Where the room is: a guest follows the host.
  readonly screen: RoomScreen;
  // Host only. Back on the characters, nobody is ready any more.
  setScreen(screen: RoomScreen): void;
  // A change of character takes the seat's « Ready » back.
  setSeat(change: SeatChange): void;
  // Host only: freezes the room and fires onStart here too.
  start(setId: string, seed: number, trackId: string): StartMessage;
  // Host only, once started: takes the team back to the room, without those who left the game.
  // A guest hears of it as a change of the room.
  reopen(): void;
  // Host only, once started: the seat of `away`, whose channel closed, comes back with `peer`, the
  // channel the game took it back on.
  comeBack(away: PeerId, peer: PeerId): void;
  onChange(listener: (seats: readonly Seat[]) => void): () => void;
  // Guest only.
  onRefused(listener: (reason: RefusalReason, hostVersion: string) => void): () => void;
  onStart(listener: (start: StartMessage) => void): () => void;
  dispose(): void;
}

export interface SeatChange {
  name?: string;
  classId?: string;
  ready?: boolean;
}

function unready(seat: Seat): Seat {
  return { playerId: seat.playerId, peer: seat.peer, name: seat.name, classId: seat.classId };
}

const bySeat = (a: Seat, b: Seat): number => a.playerId - b.playerId;

function playerSlot(seat: Seat): PlayerSlot {
  return {
    id: seat.playerId,
    classId: seat.classId,
    ...(seat.name === '' ? {} : { name: seat.name }),
  };
}

export interface StartPick {
  readonly seed: number;
  readonly setId: string;
  readonly trackId: string;
  readonly endless: boolean;
  readonly festival: boolean;
}

export function startMessage(seats: readonly Seat[], pick: StartPick): StartMessage {
  return {
    type: 'start',
    seed: pick.seed,
    setId: pick.setId,
    trackId: pick.trackId,
    players: seats.map(playerSlot),
    ...(pick.endless ? { endless: true } : {}),
    ...(pick.festival ? { festival: true } : {}),
  };
}

export function sendToGuests(
  transport: Pick<Transport, 'id' | 'send'>,
  seats: readonly Seat[],
  message: NetMessage,
): void {
  for (const seat of seats) {
    if (seat.peer !== null && seat.peer !== transport.id) {
      transport.send(seat.peer, message);
    }
  }
}

export function createRoom(transport: Transport, role: Role, profile: RoomProfile): Room {
  const changeListeners = new Set<(seats: readonly Seat[]) => void>();
  const refusedListeners = new Set<(reason: RefusalReason, hostVersion: string) => void>();
  const startListeners = new Set<(start: StartMessage) => void>();

  let seats: Seat[] =
    role === 'host'
      ? [
          {
            playerId: 0,
            peer: transport.id,
            name: trimPlayerName(profile.name),
            classId: freeClassId(profile.classIds, new Set(), profile.classId),
          },
        ]
      : [];
  let started = false;
  // During a game, the seats of guests whose channel closed: one that opens again takes its seat back.
  const away = new Map<PeerId, Seat>();
  let setId: string | null = role === 'host' ? (profile.setId ?? null) : null;
  let endless = role === 'host' && profile.endless === true;
  let festival = role === 'host' && profile.festival === true;
  let screen: RoomScreen = 'class';

  // The characters first: whoever is there picks again and locks in.
  const backToCharacters = (): void => {
    screen = 'class';
    seats = seats.map(unready);
  };

  const notify = (): void => {
    for (const listener of [...changeListeners]) {
      listener(seats);
    }
  };

  const publish = (): void => {
    const message: NetMessage = {
      type: 'lobby',
      seats,
      ...(setId === null ? {} : { setId }),
      ...(endless ? { endless } : {}),
      ...(festival ? { festival } : {}),
      ...(screen === 'class' ? {} : { screen }),
    };
    sendToGuests(transport, seats, message);
    notify();
  };

  const firstFreePlayerId = (): PlayerId => {
    for (const id of PLAYER_IDS) {
      if (!seats.some((seat) => seat.playerId === id)) {
        return id;
      }
    }
    throw new RangeError('no free seat: the caller must check the room is not full');
  };

  // Hanging up here could drop the refusal still in PeerJS's send buffer: the guest hangs up itself.
  const refuse = (peer: PeerId, reason: RefusalReason): void => {
    transport.send(peer, { type: 'refused', reason, version: profile.version });
  };

  const takenClasses = (except?: PeerId): Set<string> =>
    new Set(seats.filter((seat) => seat.peer !== except).map((seat) => seat.classId));

  // The host has the last word: a class another player has, or one it does not know, is refused.
  const updateSeat = (peer: PeerId, change: SeatChange): void => {
    seats = seats.map((seat) => {
      if (seat.peer !== peer) {
        return seat;
      }
      const classId =
        change.classId !== undefined &&
        isFreeClass(profile.classIds, takenClasses(peer), change.classId)
          ? change.classId
          : seat.classId;
      // A lock in sent once the room left the characters does not count, a new name there keeps it.
      const wanted = change.ready ?? seat.ready === true;
      const ready =
        classId === seat.classId && wanted && (screen === 'class' || seat.ready === true);
      return {
        ...unready(seat),
        name: change.name === undefined ? seat.name : trimPlayerName(change.name),
        classId,
        ...(ready ? { ready } : {}),
      };
    });
  };

  // During a game the others hear nothing: the seat is gone from the next one, unless it comes back.
  const release = (peer: PeerId): void => {
    const seat = seats.find((one) => one.peer === peer);
    if (seat === undefined) {
      return;
    }
    seats = seats.filter((one) => one.peer !== peer);
    if (started) {
      away.set(peer, seat);
    } else {
      // Alone, the host waits for a friend on the characters, its pick unlocked.
      if (seats.length < 2) {
        backToCharacters();
      }
      publish();
    }
  };

  const handleAsHost = (from: PeerId, message: NetMessage): void => {
    const seated = seats.some((seat) => seat.peer === from);
    switch (message.type) {
      case 'hello':
        if (seated) {
          return;
        }
        if (message.version !== profile.version) {
          refuse(from, 'version');
        } else if (started) {
          refuse(from, 'started');
        } else if (seats.length >= MAX_SEATS) {
          refuse(from, 'full');
        } else {
          const playerId = firstFreePlayerId();
          seats = [
            ...seats,
            {
              playerId,
              peer: from,
              name: trimPlayerName(message.name),
              classId: freeClassId(profile.classIds, takenClasses(), message.classId),
            },
          ].sort(bySeat);
          // A friend who arrives on the stages picks their character with everyone.
          if (screen === 'stage') {
            backToCharacters();
          }
          publish();
        }
        return;
      case 'seat':
        if (seated && !started) {
          updateSeat(from, message);
          publish();
        }
        return;
      default:
        return;
    }
  };

  const handleAsGuest = (message: NetMessage): void => {
    switch (message.type) {
      case 'lobby':
        started = false;
        seats = [...message.seats];
        setId = message.setId ?? null;
        endless = message.endless === true;
        festival = message.festival === true;
        screen = message.screen ?? 'class';
        notify();
        return;
      case 'refused':
        for (const listener of [...refusedListeners]) {
          listener(message.reason, message.version);
        }
        return;
      case 'start':
        started = true;
        for (const listener of [...startListeners]) {
          listener(message);
        }
        return;
      default:
        return;
    }
  };

  const stopMessages = transport.onMessage((from, message) => {
    if (role === 'host') {
      handleAsHost(from, message);
    } else {
      handleAsGuest(message);
    }
  });

  const stopPeers = transport.onPeer((peer, change) => {
    if (role === 'host' && change === 'left') {
      release(peer);
    }
  });

  if (role === 'guest') {
    transport.broadcast({
      type: 'hello',
      version: profile.version,
      name: profile.name,
      classId: profile.classId,
    });
  }

  return {
    role,
    get seats() {
      return seats;
    },
    get localSeat() {
      return seats.find((seat) => seat.peer === transport.id) ?? null;
    },
    get setId() {
      return setId;
    },
    setStage(next) {
      if (role === 'host' && !started && next !== setId) {
        setId = next;
        publish();
      }
    },
    get endless() {
      return endless;
    },
    setEndless(next) {
      if (role === 'host' && !started && next !== endless) {
        endless = next;
        publish();
      }
    },
    get festival() {
      return festival;
    },
    setFestival(next) {
      if (role === 'host' && !started && next !== festival) {
        festival = next;
        publish();
      }
    },
    get screen() {
      return screen;
    },
    setScreen(next) {
      if (role === 'host' && !started && next !== screen) {
        if (next === 'class') {
          backToCharacters();
        } else {
          screen = next;
        }
        publish();
      }
    },
    setSeat(change) {
      if (started) {
        return;
      }
      if (role === 'host') {
        updateSeat(transport.id, change);
        publish();
      } else {
        const message: NetMessage = { type: 'seat' };
        if (change.name !== undefined) message.name = change.name;
        if (change.classId !== undefined) message.classId = change.classId;
        if (change.ready !== undefined) message.ready = change.ready;
        transport.broadcast(message);
      }
    },
    start(setId, seed, trackId) {
      if (role !== 'host') {
        throw new Error('only the host starts the game');
      }
      if (started) {
        throw new Error('the game has already started');
      }
      started = true;
      const message = startMessage(seats, { seed, setId, trackId, endless, festival });
      sendToGuests(transport, seats, message);
      for (const listener of [...startListeners]) {
        listener(message);
      }
      return message;
    },
    reopen() {
      if (role !== 'host') {
        throw new Error('only the host reopens the room');
      }
      if (!started) {
        throw new Error('the room is already open');
      }
      started = false;
      away.clear();
      backToCharacters();
      publish();
    },
    comeBack(left, peer) {
      const seat = away.get(left);
      if (role === 'host' && started && seat !== undefined) {
        away.delete(left);
        seats = [...seats, { ...seat, peer }].sort(bySeat);
      }
    },
    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    onRefused(listener) {
      refusedListeners.add(listener);
      return () => refusedListeners.delete(listener);
    },
    onStart(listener) {
      startListeners.add(listener);
      return () => startListeners.delete(listener);
    },
    dispose() {
      stopMessages();
      stopPeers();
      changeListeners.clear();
      refusedListeners.clear();
      startListeners.clear();
    },
  };
}
