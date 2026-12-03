import {
  SOUND_BUSES,
  type SoundBus,
  type SoundLevel,
  createAutoAimToggle,
  createAutoFireToggle,
  createCalmToggle,
  createFrameRateToggle,
  createBusControls,
  createHitSoundToggle,
  createShowFpsToggle,
  createSoundControl,
  stepSound,
} from '../ui';
import type { Toggle } from '../ui/toggle';
import type { SoundControl } from '../ui/volume';
import { type Prefs, type StoredPref, saveLevel, savePref } from './prefs';

export interface Settings {
  readonly prefs: Prefs;
  // The pause shows the general volume on its settings and on its sound mix.
  readonly soundControl: SoundControl;
  readonly mixSoundControl: SoundControl;
  readonly busControls: Readonly<Record<SoundBus, SoundControl>>;
  readonly calmToggle: Toggle;
  readonly hitSoundToggle: Toggle;
  readonly autoFireToggle: Toggle;
  readonly autoAimToggle: Toggle;
  readonly frameRateToggle: Toggle;
  readonly showFpsToggle: Toggle;
  remember<K extends StoredPref>(key: K, value: Prefs[K]): void;
  readonly setSound: (level: SoundLevel) => void;
  readonly stepVolume: (side: -1 | 1) => void;
  readonly setMix: (bus: SoundBus, level: SoundLevel) => void;
  readonly stepMix: (bus: SoundBus, side: -1 | 1) => void;
  readonly setCalmMode: (enabled: boolean) => void;
  readonly setHitSound: (enabled: boolean) => void;
  readonly setAutoFire: (enabled: boolean) => void;
  readonly setAutoAim: (enabled: boolean) => void;
  readonly setFullFrameRate: (enabled: boolean) => void;
  readonly setShowFps: (enabled: boolean) => void;
}

export function createSettings(
  storage: () => Storage | null,
  prefs: Prefs,
  applySound: () => void,
  applyCalmMode: (enabled: boolean) => void,
): Settings {
  const soundControl = createSoundControl(stepVolume);
  soundControl.set(prefs);
  const mixSoundControl = createSoundControl(stepVolume);
  mixSoundControl.set(prefs);
  const busControls = createBusControls(stepMix);
  for (const bus of SOUND_BUSES) {
    busControls[bus].set(prefs.mix[bus]);
  }
  const calmToggle = createCalmToggle();
  calmToggle.set(prefs.calmMode);
  const hitSoundToggle = createHitSoundToggle();
  hitSoundToggle.set(prefs.hitSound);
  const autoFireToggle = createAutoFireToggle();
  autoFireToggle.set(prefs.autoFire);
  const autoAimToggle = createAutoAimToggle();
  autoAimToggle.set(prefs.autoAim);
  const frameRateToggle = createFrameRateToggle();
  frameRateToggle.set(prefs.fullFrameRate);
  const showFpsToggle = createShowFpsToggle();
  showFpsToggle.set(prefs.showFps);

  function remember<K extends StoredPref>(key: K, value: Prefs[K]): void {
    prefs[key] = value;
    savePref(storage, key, value);
  }

  function setSound({ volume, muted }: SoundLevel): void {
    prefs.volume = volume;
    prefs.muted = muted;
    applySound();
    savePref(storage, 'volume', volume);
    savePref(storage, 'muted', muted);
    soundControl.set(prefs);
    mixSoundControl.set(prefs);
  }

  function stepVolume(side: -1 | 1): void {
    setSound(stepSound(prefs, side));
  }

  function setMix(bus: SoundBus, level: SoundLevel): void {
    prefs.mix = { ...prefs.mix, [bus]: level };
    applySound();
    saveLevel(storage, bus, level);
    busControls[bus].set(level);
  }

  function stepMix(bus: SoundBus, side: -1 | 1): void {
    setMix(bus, stepSound(prefs.mix[bus], side));
  }

  return {
    prefs,
    soundControl,
    mixSoundControl,
    busControls,
    calmToggle,
    hitSoundToggle,
    autoFireToggle,
    autoAimToggle,
    frameRateToggle,
    showFpsToggle,
    remember,
    setSound,
    stepVolume,
    setMix,
    stepMix,
    setCalmMode(enabled) {
      remember('calmMode', enabled);
      applyCalmMode(enabled);
      calmToggle.set(enabled);
    },
    setHitSound(enabled) {
      prefs.hitSound = enabled;
      applySound();
      savePref(storage, 'hitSound', enabled);
      hitSoundToggle.set(enabled);
    },
    setAutoFire(enabled) {
      remember('autoFire', enabled);
      autoFireToggle.set(enabled);
    },
    setAutoAim(enabled) {
      remember('autoAim', enabled);
      autoAimToggle.set(enabled);
    },
    setFullFrameRate(enabled) {
      remember('fullFrameRate', enabled);
      frameRateToggle.set(enabled);
    },
    setShowFps(enabled) {
      remember('showFps', enabled);
      showFpsToggle.set(enabled);
    },
  };
}
