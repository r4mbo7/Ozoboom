import type { SetDefinition } from '../data/types';
import type { MenuIntents } from '../input/intents';
import { t } from '../shared/i18n';
import { wrap } from '../shared/scalar';
import { setTempo, stageMinutes } from '../sim/lineup';
import type { HintPart } from './dom';
import type { DevicePrompts, KeyStyle } from './prompts';
import type {
  ClassPickerModel,
  LobbyModel,
  LobbySeat,
  RoomScreen,
  StageCard,
  StagePickerModel,
} from './types';

const ROOM_LINK = /rejoindre=([^&\s]+)/i;

// A code typed by hand or pasted from the link: only its digits count.
export function normalizeRoomCode(raw: string): string {
  const linked = ROOM_LINK.exec(raw);
  return (linked?.[1] ?? raw).replace(/\D/g, '');
}

export function roomCodeFromHash(hash: string): string {
  return normalizeRoomCode(ROOM_LINK.exec(hash)?.[0] ?? '');
}

export { defaultName } from '../shared/i18n';

export function stepClass(
  classes: readonly { id: string }[],
  current: string,
  delta: number,
  taken: ReadonlySet<string> = new Set(),
): string | null {
  const free = classes.filter((entry) => entry.id === current || !taken.has(entry.id));
  if (free.length < 2) {
    return null;
  }
  const index = Math.max(
    free.findIndex((entry) => entry.id === current),
    0,
  );
  const next = (((index + delta) % free.length) + free.length) % free.length;
  return free[next]?.id ?? null;
}

// Online: the entry asks for a room; in a room, the host picks the stage, then everyone their character.
export type LobbyView = 'entry' | RoomScreen;

export function lobbyView(model: LobbyModel): LobbyView {
  return model.code === null ? 'entry' : model.screen;
}

export function ownSeat(model: LobbyModel): LobbySeat | null {
  return model.seats.find((seat) => !seat.remote) ?? null;
}

export function seatTag(seat: LobbySeat): string {
  if (seat.remote) {
    return seat.host ? t('Host') : t('Guest');
  }
  return seat.host ? t('You · host') : t('You');
}

export interface LobbyHint {
  parts: readonly HintPart[];
  style: KeyStyle;
}

export function lobbyHint(prompts: DevicePrompts): LobbyHint {
  return {
    parts: [
      { keys: prompts.navigate, label: t('navigate') },
      { keys: [prompts.confirm], label: t('confirm') },
      { keys: [prompts.back], label: t('leave') },
    ],
    style: prompts.style,
  };
}

export type Row = 'create' | 'code' | 'join' | 'leave';
export const ENTRY_ROWS: readonly Row[] = ['create', 'code', 'join', 'leave'];

export function stageCards(sets: readonly SetDefinition[]): StageCard[] {
  return sets.map((set) => ({
    setId: set.id,
    name: set.name,
    style: set.style ?? '',
    bpm: setTempo(set).bpm,
    decor: set.decor,
    minutes: stageMinutes(set),
  }));
}

// The room's stage screen: the local one, which a guest watches.
export function roomStageModel(model: LobbyModel): StagePickerModel {
  return {
    stages: model.stages ?? [],
    stageId: model.stageId ?? '',
    endless: model.endless === true,
    festival: model.festival === true,
    players: model.seats.length,
    room: model.role,
  };
}

// The room's character screen: the local one, its own seat played on this device.
export function roomClassModel(model: LobbyModel): ClassPickerModel {
  return {
    classId: ownSeat(model)?.classId ?? '',
    stage: roomStageModel(model),
    endless: model.endless === true,
    seats: model.seats.map((seat) => ({
      playerId: seat.playerId,
      classId: seat.classId,
      device: seat.remote ? null : 'keyboardMouse',
    })),
    // Learn to play is not offered in a room.
    played: true,
    room: {
      role: model.role,
      code: model.code ?? '',
      link: model.link ?? '',
      seats: model.seats,
    },
  };
}

export interface RowStep {
  index: number;
  confirmed: boolean;
  back: boolean;
}

export function stepRow(count: number, index: number, edges: MenuIntents): RowStep {
  const delta = (edges.down ? 1 : 0) - (edges.up ? 1 : 0);
  const next = count <= 0 ? 0 : wrap(index + delta, count);
  return { index: next, confirmed: edges.confirm, back: edges.back };
}
