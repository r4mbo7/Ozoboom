import type { DeviceId, InputDevice } from '../input/intents';
import { t } from '../shared/i18n';
import type { PlayerId } from '../sim/state';
import {
  SOUND_BUSES,
  busLabel,
  createControlsButton,
  createFeedbackButton,
  createSettingsButton,
  createSoundMixButton,
  toggleMuted,
} from '../ui';
import type { InputView, MatchSeat } from './match';
import type { PauseConfirmation, PauseItem, PauseScreen } from './pause';
import type { SoundControl } from '../ui/volume';
import type { Settings } from './settings';

export interface TeamPause {
  readonly paused: boolean;
  // Online, the pause menu stops nothing: the set goes on, and so does its music.
  readonly stopsTheSet: boolean;
  // The device that pressed pause; null for a pause the game opened, as when the tab is hidden.
  readonly pauser: DeviceId | null;
  pause(device: InputDevice): void;
  resume(): void;
  dismiss(): void;
  takesPresses(view: InputView): boolean;
}

export interface TeamPauseEnv {
  online(): boolean;
  changed(): void;
}

export interface PauseActions {
  readonly resume: () => void;
  readonly openControls: () => void;
  readonly openForm: () => void;
  readonly quit: () => void;
  readonly backToLobby: () => void;
  readonly online: () => boolean;
  // A team whose lobby this screen leads: on one screen, or the online host's.
  readonly leadsTeam: () => boolean;
}

// The pause is the team's: any device pauses, navigates and resumes, through the merged view.
export function createTeamPause(screen: PauseScreen, env: TeamPauseEnv): TeamPause {
  let paused = false;
  let pauser: DeviceId | null = null;

  function pause(device: InputDevice, by: DeviceId | null = null): void {
    if (paused) {
      return;
    }
    paused = true;
    pauser = by;
    env.changed();
    screen.show(device, env.online() ? onlinePauseText() : undefined);
  }

  function resume(): void {
    if (!paused) {
      return;
    }
    paused = false;
    env.changed();
    screen.hide();
  }

  return {
    get paused() {
      return paused;
    },
    get stopsTheSet() {
      return paused && !env.online();
    },
    get pauser() {
      return pauser;
    },
    pause(device) {
      pause(device);
    },
    resume,
    dismiss() {
      paused = false;
      screen.hide();
    },
    takesPresses({ devices, merged }) {
      const { gameplay, menu } = merged;
      const wasPaused = paused;
      if (!paused) {
        if (gameplay.pause) {
          const [id, snapshot] = [...devices].find(([, own]) => own.gameplay.pause) ?? [];
          pause(snapshot?.device ?? merged.device, id);
        }
      } else if ((gameplay.pause || menu.back) && screen.nested) {
        screen.back();
      } else if (gameplay.pause || menu.back) {
        resume();
      } else {
        screen.handle(menu, gameplay.move);
      }
      return wasPaused || paused;
    },
  };
}

// The player of this screen whose sheet the pause shows: the one on the device that paused, else the
// first; online, that is the local player. Null when this screen plays nobody.
export function pausingPlayer(
  seats: readonly MatchSeat[],
  pauser: DeviceId | null,
): PlayerId | null {
  const local = seats.filter((seat) => seat.local);
  const own = local.find((seat) => seat.device !== null && seat.device === pauser);
  return (own ?? local[0])?.playerId ?? null;
}

// In the order of the title's Settings.
function settingsRows(settings: Settings, actions: PauseActions): PauseItem[] {
  const { prefs } = settings;
  return [
    {
      label: t('Calm mode'),
      element: settings.calmToggle.button,
      activate() {
        settings.setCalmMode(!prefs.calmMode);
      },
    },
    {
      label: t('Auto fire'),
      element: settings.autoFireToggle.button,
      activate() {
        settings.setAutoFire(!prefs.autoFire);
      },
    },
    {
      label: t('Auto aim'),
      element: settings.autoAimToggle.button,
      activate() {
        settings.setAutoAim(!prefs.autoAim);
      },
    },
    {
      label: t('Frame rate'),
      element: settings.frameRateToggle.button,
      activate() {
        settings.setFullFrameRate(!prefs.fullFrameRate);
      },
    },
    {
      label: t('Show FPS'),
      element: settings.showFpsToggle.button,
      activate() {
        settings.setShowFps(!prefs.showFps);
      },
    },
    { label: t('Controls'), element: createControlsButton(), activate: actions.openControls },
    { label: t('Your feedback'), element: createFeedbackButton(), activate: actions.openForm },
    soundRow(settings, settings.soundControl),
    { label: t('Sound mix'), element: createSoundMixButton(), opens: soundRows(settings) },
  ];
}

function soundRow(settings: Settings, control: SoundControl): PauseItem {
  return {
    label: t('Sound'),
    element: control.element,
    activate() {
      settings.setSound(toggleMuted(settings.prefs));
    },
    adjust: settings.stepVolume,
  };
}

function soundRows(settings: Settings): PauseItem[] {
  const { prefs } = settings;
  return [
    soundRow(settings, settings.mixSoundControl),
    ...SOUND_BUSES.map((bus): PauseItem => ({
      label: busLabel(bus),
      element: settings.busControls[bus].element,
      activate() {
        settings.setMix(bus, toggleMuted(prefs.mix[bus]));
      },
      adjust(side) {
        settings.stepMix(bus, side);
      },
    })),
    {
      label: t('Hit sound'),
      element: settings.hitSoundToggle.button,
      activate() {
        settings.setHitSound(!prefs.hitSound);
      },
    },
  ];
}

export function pauseItems(settings: Settings, actions: PauseActions): PauseItem[] {
  return [
    { label: t('Resume'), activate: actions.resume },
    {
      label: t('Settings'),
      element: createSettingsButton(''),
      opens: settingsRows(settings, actions),
      columns: true,
    },
    {
      label: t('Quit'),
      get confirm() {
        return quitConfirm(actions);
      },
      activate: actions.quit,
    },
  ];
}

function quitConfirm(actions: PauseActions): PauseConfirmation {
  const left = actions.online()
    ? t('You leave the others behind: your character stands still and the set goes on without you.')
    : t('Heading home before sunrise: the game ends here, with no score.');
  const asked = {
    question: t('Leave the set?'),
    text: left,
    stay: t('Stay'),
    leave: t('Leave'),
  };
  if (!actions.leadsTeam()) {
    return asked;
  }
  const lobby = t(
    'Back to the lobby: the set stops for the whole team, with no score, and everyone can change character.',
  );
  return {
    ...asked,
    text: `${left}\n\n${lobby}`,
    instead: { label: t('Back to the lobby'), activate: actions.backToLobby },
  };
}

const onlinePauseText = () =>
  ({
    heading: t('The set goes on'),
    text: t(
      'Online, pausing doesn’t stop the set: your character stands still while the others play.',
    ),
  }) as const;
