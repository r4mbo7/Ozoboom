import type { PlayerCommand } from '../sim/commands';
import type { PlayerSlot } from '../sim/initial-state';
import type { PlayerId, SimState } from '../sim/state';

export type PeerId = string;
export type Role = 'host' | 'guest';

export interface Seat {
  playerId: PlayerId;
  peer: PeerId | null;
  // Empty when the player typed none: each screen names it in its own language.
  name: string;
  classId: string;
  // Locked in on the character screen. Absent means still choosing.
  ready?: boolean;
}

// Where the room is: everyone picks their character, then the host the stage.
export type RoomScreen = 'stage' | 'class';
export const ROOM_SCREENS: readonly RoomScreen[] = ['stage', 'class'];

export type NetMessage =
  | { type: 'hello'; version: string; name: string; classId: string }
  | { type: 'refused'; reason: 'version' | 'full' | 'started'; version: string }
  | {
      type: 'lobby';
      seats: readonly Seat[];
      setId?: string;
      endless?: boolean;
      festival?: boolean;
      // Absent means the character screen.
      screen?: RoomScreen;
    }
  | { type: 'seat'; name?: string; classId?: string; ready?: boolean }
  | {
      type: 'start';
      seed: number;
      setId: string;
      // The music every peer plays: the simulation never sees it.
      trackId: string;
      players: readonly PlayerSlot[];
      // The last boss down, the set goes on. Absent means it ends.
      endless?: boolean;
      // The game plays the whole festival from `setId`. Absent means one stage.
      festival?: boolean;
    }
  | { type: 'command'; tick: number; command: PlayerCommand }
  // `wait`: the ms from the instant the frame before plays at to this one's, on the host's clock;
  // the first frame's counts from 0.
  | { type: 'frame'; tick: number; wait: number; commands: readonly PlayerCommand[] }
  // A guest's clock when it asks, and half its shortest round trip so far, in ms.
  | { type: 'ping'; sent: number; oneWay?: number }
  // The host's clock when it answers, and the delay it plays its frames behind, in ms.
  | { type: 'pong'; sent: number; at: number; delay: number }
  // The host gives each guest at launch the token that takes its seat back after a cut.
  | { type: 'token'; token: string }
  // A guest whose channel closed asks for its seat back, from the frame after the last it received.
  | { type: 'rejoin'; token: string; received: number }
  // The host's beat line after a card choice: the frame `tick` plays at `at`, on the host's clock, in
  // ms, and the frames after it a tick apart.
  | { type: 'resume'; tick: number; at: number }
  | { type: 'hash'; tick: number; hash: string }
  | { type: 'desync'; tick: number }
  | { type: 'bye' };

export interface Transport {
  readonly id: PeerId;
  send(to: PeerId, message: NetMessage): void;
  broadcast(message: NetMessage): void;
  // Drops one peer's connection; both sides see 'left'.
  disconnect(peer: PeerId): void;
  onMessage(listener: (from: PeerId, message: NetMessage) => void): () => void;
  onPeer(listener: (peer: PeerId, change: 'joined' | 'left') => void): () => void;
  close(): void;
}

export interface CommandSource {
  next(local: readonly PlayerCommand[]): readonly PlayerCommand[] | null;
  stepped(state: SimState): void;
  // The game held its steps on purpose (a beat line, a stage loading its sounds) and takes them up again.
  resumed(): void;
  // The frames whose instant has come and that the game has not played yet.
  readonly pending: number;
  // The beat line the game set to resume on after a card choice, in page ms: a host sends it to its
  // guests.
  resumesAt(line: number): void;
  // A guest: the line its host set for the frames it holds, in page ms; null until it comes, and
  // always on a source that sets its own.
  readonly line: number | null;
  close(): void;
}
