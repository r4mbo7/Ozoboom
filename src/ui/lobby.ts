import type { TeaserDefinition } from '../data/types';
import type { InputDevice, MenuIntents } from '../input/intents';
import { t } from '../shared/i18n';
import type { PlayerId } from '../sim/state';
import { type ClassInfo, landscapeNotice } from './class-picker';
import { type ClassPickerScreen, createClassPicker } from './class-screen';
import { openDiscord } from './discord';
import { el, fillHint, onPointerClick, setText } from './dom';
import { type LobbyControls, createLobbyControls } from './lobby-controls';
import {
  type LobbyView,
  type Row,
  lobbyHint,
  lobbyView,
  roomClassModel,
  roomCodeFromHash,
  roomStageModel,
} from './lobby-model';
import {
  type EntryPanel,
  type LobbyFooter,
  createEntryPanel,
  createLobbyError,
  createLobbyFooter,
  createLobbyHeader,
} from './lobby-panels';
import { onMouseMove } from './pointer';
import type { Prompts } from './prompts';
import { type StagePickerScreen, createStagePicker } from './stage';
import type { CreatePortrait, LobbyModel, Night, RoomScreen, UiFrame } from './types';

const idle = (): void => undefined;

export interface LobbyActions {
  seatClass(playerId: PlayerId, classId: string): void;
  seatName(name: string): void;
  seatReady(ready: boolean): void;
  chooseStage(setId: string): void;
  chooseNight(night: Night): void;
  // Host only: back to the characters, which takes every « Ready » back.
  roomScreen(screen: RoomScreen): void;
  // Host only, on the stages: every seat is ready, the set starts.
  launch(): void;
  createRoom(): void;
  joinRoom(code: string): void;
  leave(): void;
}

interface RoomScreens {
  readonly stagePicker: StagePickerScreen;
  readonly classPicker: ClassPickerScreen;
}

export interface LobbyScreen {
  readonly element: HTMLElement;
  setModel(model: LobbyModel): void;
  setDevice(device: InputDevice): void;
  // A fresh opening: cursors back on top, and what is held waits for its release.
  open(): void;
  update(edges: MenuIntents, frame: UiFrame): void;
}

// Online: the entry, where a player creates or joins a room; once in it, the local character
// screen for everyone, then, once all are ready, the local stage screen for the host to start on.
export function createLobby(
  prompts: Prompts,
  actions: LobbyActions,
  classes: readonly ClassInfo[],
  portrait: CreatePortrait,
  teasers?: readonly TeaserDefinition[],
): LobbyScreen {
  let model: LobbyModel = {
    role: 'host',
    code: null,
    link: null,
    seats: [],
    screen: 'class',
    error: null,
  };
  let device: InputDevice | null = null;
  let view: LobbyView = 'entry';

  const element = el('div', 'ui-screen ui-lobbyroom');
  const entryScreen = el('section', 'ui-screen ui-lobby');
  entryScreen.setAttribute('aria-label', t('Lobby'));
  const header = createLobbyHeader();
  setText(header.lead, t('Create a room to invite your friends, or join theirs with its code.'));
  const error = createLobbyError();
  const entry: EntryPanel = createEntryPanel(
    () => {
      actions.createRoom();
    },
    (code) => {
      actions.joinRoom(code);
    },
    roomCodeFromHash(window.location.hash),
  );
  const footer: LobbyFooter = createLobbyFooter();
  const hint = el('p', 'ui-hint');
  const body = el('div', 'ui-lobby__body');
  body.append(header.element, landscapeNotice(), error, entry.element, footer.element, hint);
  entryScreen.append(body);

  // Made on the first room, so the page holds no second stage or character screen until then.
  let room: RoomScreens | null = null;

  function roomScreens(): RoomScreens {
    if (room !== null) {
      return room;
    }
    const stagePicker = createStagePicker(prompts, {
      choose(setId) {
        actions.chooseStage(setId);
      },
      chooseNight(night) {
        actions.chooseNight(night);
      },
      confirm() {
        actions.launch();
      },
      leave() {
        if (model.role === 'host') {
          actions.roomScreen('class');
        } else {
          actions.leave();
        }
      },
    });
    const classPicker = createClassPicker(
      prompts,
      classes,
      portrait,
      {
        // Online, this device plays its one seat: nobody joins here, the stage screen holds the night,
        // the room starts the set, and the tutorial is played alone.
        choose: idle,
        joinSeat: idle,
        leaveSeat: idle,
        handOverSeat: idle,
        toggleEndless: idle,
        confirm: idle,
        learn: idle,
        seatClass(playerId, classId) {
          actions.seatClass(playerId, classId);
        },
        leave() {
          actions.leave();
        },
        room: {
          ready(ready) {
            actions.seatReady(ready);
          },
          rename(name) {
            actions.seatName(name);
          },
        },
      },
      () => performance.now(),
      teasers,
    );
    room = { stagePicker, classPicker };
    element.append(stagePicker.element, classPicker.element);
    if (device !== null) {
      stagePicker.setDevice(device);
      classPicker.setDevice(device);
    }
    return room;
  }

  element.append(entryScreen);

  const controls: LobbyControls = createLobbyControls(activate, () => {
    actions.leave();
  });
  const rows: readonly [HTMLElement, Row][] = [
    [entry.create, 'create'],
    [entry.discord, 'discord'],
    [entry.codeField, 'code'],
    [entry.join, 'join'],
    [footer.leave, 'leave'],
  ];

  function activate(row: Row): void {
    switch (row) {
      case 'create':
        actions.createRoom();
        break;
      case 'discord':
        openDiscord();
        break;
      case 'code':
        entry.codeInput.focus();
        break;
      case 'join':
        entry.submit();
        break;
      case 'leave':
        actions.leave();
        break;
    }
  }

  function paintCursors(): void {
    const lit = controls.lit();
    for (const [node, row] of rows) {
      if (row === lit) {
        node.setAttribute('aria-current', 'true');
      } else {
        node.removeAttribute('aria-current');
      }
    }
  }

  function paintHint(): void {
    if (device !== null) {
      const shown = lobbyHint(prompts.for(device));
      fillHint(hint, shown.parts, shown.style);
    }
  }

  function show(next: LobbyView): void {
    const opening = next !== view;
    view = next;
    entryScreen.hidden = next !== 'entry';
    if (next === 'entry' && room === null) {
      return;
    }
    const { stagePicker, classPicker } = roomScreens();
    stagePicker.element.hidden = next !== 'stage';
    classPicker.element.hidden = next !== 'class';
    if (next === 'stage') {
      stagePicker.setModel(roomStageModel(model));
      if (opening) {
        stagePicker.open();
      }
    } else if (next === 'class') {
      if (opening) {
        classPicker.open();
      }
      classPicker.setModel(roomClassModel(model));
    }
  }

  function paint(): void {
    setText(error, model.error ?? '');
    error.hidden = model.error === null;
    show(lobbyView(model));
  }

  onPointerClick(footer.leave, () => {
    actions.leave();
  });
  for (const [node, row] of rows) {
    onMouseMove(node, () => {
      if (controls.hover(row)) {
        paintCursors();
      }
    });
  }
  paint();
  paintCursors();

  return {
    element,
    setModel(next) {
      model = next;
      paint();
    },
    setDevice(next) {
      if (next !== device) {
        device = next;
        paintHint();
        room?.stagePicker.setDevice(next);
        room?.classPicker.setDevice(next);
      }
    },
    open() {
      controls.open();
      if (entry.codeInput === document.activeElement) {
        entry.codeInput.blur();
      }
      paintCursors();
      if (view === 'stage') {
        room?.stagePicker.open();
      } else if (view === 'class') {
        room?.classPicker.open();
      }
    },
    update(edges, frame) {
      if (view === 'stage') {
        room?.stagePicker.update(edges);
        return;
      }
      if (view === 'class') {
        room?.classPicker.update(edges, frame);
        return;
      }
      if (entry.codeInput === document.activeElement) {
        if (edges.back || edges.up || edges.down) {
          entry.codeInput.blur();
        }
        return;
      }
      controls.update(edges);
      paintCursors();
    },
  };
}
