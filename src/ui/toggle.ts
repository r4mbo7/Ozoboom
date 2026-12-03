import { t } from '../shared/i18n';
import { el, setText } from './dom';

export interface Toggle {
  button: HTMLButtonElement;
  set(on: boolean): void;
}

export function createToggle(label: string, hint: string, onText: string, offText: string): Toggle {
  const button = el('button', 'ui-button ui-toggle');
  button.type = 'button';
  button.setAttribute('role', 'switch');
  const text = el('span', 'ui-toggle__text');
  text.append(el('span', 'ui-toggle__label', label), el('span', 'ui-toggle__hint', hint));
  const control = el('span', 'ui-toggle__control');
  const state = el('span', 'ui-toggle__state');
  const track = el('span', 'ui-switch');
  track.append(el('span', 'ui-switch__knob'));
  control.append(state, track);
  button.append(text, control);
  return {
    button,
    set(on) {
      button.setAttribute('aria-checked', String(on));
      setText(state, on ? onText : offText);
    },
  };
}

export function createCalmToggle(): Toggle {
  return createToggle(t('Calm mode'), t('No strobes, shakes or strong glows'), t('On'), t('Off'));
}

export function createHitSoundToggle(): Toggle {
  return createToggle(t('Hit sound'), t('A note for every hit'), t('On'), t('Off'));
}

// On, the game draws every refresh of the screen; the menus stay at about 30 frames a second.
export function createFrameRateToggle(): Toggle {
  return createToggle(t('Frame rate'), t('60 spares the graphics card'), t('Max'), '60');
}

// On, a corner of the set counts the frames drawn in the last second.
export function createShowFpsToggle(): Toggle {
  return createToggle(t('Show FPS'), t('Frames a second, in game'), t('On'), t('Off'));
}

// On a touch screen only: a phone whose page stays upright shows the game turned by a quarter.
export function createForceLandscapeToggle(): Toggle {
  return createToggle(t('Force landscape'), t('If the screen does not turn'), t('On'), t('Off'));
}

// The touch screen always fires and aims by itself: these switches only show elsewhere.
export function createAutoFireToggle(): Toggle {
  return assistToggle(t('Auto fire'), t('Without holding fire'));
}

export function createAutoAimToggle(): Toggle {
  return assistToggle(t('Auto aim'), t('At the bad vibe in range'));
}

function assistToggle(label: string, hint: string): Toggle {
  const toggle = createToggle(label, hint, t('On'), t('Off'));
  toggle.button.classList.add('ui-toggle--assist');
  return toggle;
}
