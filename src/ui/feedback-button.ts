import { t } from '../shared/i18n';
import { el, icon } from './dom';
import { GEAR, KEYBOARD, LANGUAGE, SPEAKER, SPEECH, STEAM } from './icons';

export function createActionButton(
  label: string,
  hint: string,
  svgBody: string,
): HTMLButtonElement {
  const button = el('button', 'ui-button ui-action');
  button.type = 'button';
  const text = el('span', 'ui-action__text');
  text.append(el('span', 'ui-action__label', label), el('span', 'ui-action__hint', hint));
  button.append(text, icon('ui-action__icon', svgBody));
  return button;
}

// The language sign beside the gear: a player who does not read the current language finds the way
// to another one.
export function createSettingsButton(hint: string): HTMLButtonElement {
  const button = createActionButton(t('Settings'), hint, GEAR);
  const icons = el('span', 'ui-action__icons');
  icons.append(icon('ui-action__icon', LANGUAGE), ...button.querySelectorAll('.ui-action__icon'));
  button.append(icons);
  return button;
}

// A touch screen has no keys to choose: the button only shows elsewhere.
export function createControlsButton(): HTMLButtonElement {
  const button = createActionButton(t('Controls'), t('Choose your keys and buttons'), KEYBOARD);
  button.classList.add('ui-action--keys');
  return button;
}

export function createSoundMixButton(): HTMLButtonElement {
  return createActionButton(t('Sound mix'), t('Music and effects apart'), SPEAKER);
}

export function createFeedbackButton(): HTMLButtonElement {
  return createActionButton(t('Your feedback'), t('An idea, a bug? Tell us'), SPEECH);
}

// Its hint shows on no screen that has it: it is the button's title.
export function createWishlistButton(): HTMLButtonElement {
  const hint = t('The full game is coming to Steam');
  const button = createActionButton(t('Wishlist'), hint, STEAM);
  button.classList.add('ui-action--wishlist');
  button.title = hint;
  return button;
}
