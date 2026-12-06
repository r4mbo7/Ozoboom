import type { Role } from '../net/types';
import { parseJoinCode } from '../net/code';
import { type Return, takeReturn } from './landscape-setting';
import { readItem, writeItem } from './storage';

const ROOM_KEY = 'ozoboom.room';

type StorageOf = () => Storage | null;

// A guest's tab keeps its room through a reload, which a phone can do on its own: a code typed by
// hand leaves nothing in the address, and the forced landscape's frame loses its fragment.
export function rememberRoom(tab: StorageOf, code: string): void {
  writeItem(tab, ROOM_KEY, code);
}

// The host's page is the room: it has none to come back to.
export function enteredRoom(tab: StorageOf, as: Role, code: string): void {
  if (as === 'guest') {
    rememberRoom(tab, code);
  } else {
    forgetRoom(tab);
  }
}

// Only when the player leaves the room themselves: a reload leaves it too, and must come back.
export function forgetRoom(tab: StorageOf): void {
  try {
    tab()?.removeItem(ROOM_KEY);
  } catch (error) {
    if (!(error instanceof DOMException)) {
      throw error;
    }
  }
}

export type Start = Exclude<Return, 'title'> | { readonly room: string } | null;

// Where a fresh page starts: the forced landscape's return first, then the room this tab was in,
// fresher than a link's, then the link's.
export function startOf(tab: StorageOf, linked: string | null): Start {
  const back = takeReturn(tab);
  if (back !== null) {
    return back === 'stage' ? 'stage' : null;
  }
  const room = readItem(tab, ROOM_KEY) ?? linked;
  return room === null ? null : { room };
}

export interface StartActions {
  openStart(): void;
  joinRoom(code: string): void;
}

// A room's link stays in the address after its room is left: the tab's own room says where it is.
export function startFrom(tab: StorageOf, hash: string, actions: StartActions): void {
  const start = startOf(tab, parseJoinCode(hash));
  if (start === 'stage') {
    actions.openStart();
  } else if (start !== null) {
    actions.joinRoom(start.room);
  }
}
