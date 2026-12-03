import type { ClassDefinition } from '../data/types';
import { t } from '../shared/i18n';
import { isClassToken } from '../shared/palette';
import { button, el, icon } from './dom';
import { PHONE } from './icons';
import { cssName } from './sun';
import type { ClassPortrait } from './types';

export type ClassInfo = Pick<
  ClassDefinition,
  'id' | 'name' | 'role' | 'color' | 'maxHp' | 'speed' | 'attack' | 'skill'
>;

// More classes than this make a grid of small cards, with long names among them.
export const ROW_CARDS = 3;

// A class with a tint follows the palette of the hour: its data colour only stands in for the others.
export function classColor(info: ClassInfo): string {
  return isClassToken(info.id) ? `var(${cssName(info.id)})` : info.color;
}

// Without the game to draw it, a class shows as a lit disc of its colour.
export function swatchPortrait(classes: readonly ClassInfo[]): ClassPortrait {
  const element = el('span', 'ui-portrait-swatch');
  element.setAttribute('aria-hidden', 'true');
  return {
    element,
    setClass(classId) {
      const info = classes.find((entry) => entry.id === classId);
      if (info !== undefined) {
        element.style.setProperty('--class-color', classColor(info));
      }
    },
    destroy() {
      element.remove();
    },
  };
}

const CHEVRON =
  '<path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>';

export function stepperArrow(label: string, flipped: boolean): HTMLButtonElement {
  const button = el('button', 'ui-stepper__arrow');
  button.type = 'button';
  button.tabIndex = -1;
  button.setAttribute('aria-label', label);
  const glyph = icon('ui-stepper__glyph', CHEVRON);
  if (flipped) {
    glyph.classList.add('ui-stepper__glyph--flipped');
  }
  button.append(glyph);
  return button;
}

// The style sheet shows it only on a touch screen held upright: the set is drawn for landscape.
// With a way to force the landscape, a tap on it does, for the phone that does not turn.
export function landscapeNotice(force?: () => void): HTMLElement {
  const notice = force === undefined ? el('p', 'ui-landscape') : button('ui-landscape', '');
  if (force !== undefined) {
    notice.addEventListener('click', force);
  }
  const text = el('span', 'ui-landscape__text');
  text.append(
    el('strong', 'ui-landscape__title', t('Turn your phone')),
    el(
      'span',
      'ui-landscape__detail',
      force === undefined ? t('The set plays in landscape.') : t('Or tap to turn the game.'),
    ),
  );
  notice.append(icon('ui-landscape__icon', PHONE), text);
  return notice;
}
