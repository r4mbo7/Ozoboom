import { el } from './dom';
import { t } from '../shared/i18n';

// Where the character screen lays its buttons: the footer, and the row the keys walk in the same order.
export interface LearnPlaces {
  readonly footer: HTMLElement;
  readonly row: HTMLButtonElement[];
  readonly launch: HTMLButtonElement;
  readonly back: HTMLButtonElement;
}

// Learn to play on the character screen: before a first set it comes before the launch, in gold
// with its badge, then goes back between the launch and Back.
export interface LearnButton {
  readonly button: HTMLButtonElement;
  readonly first: boolean;
  place(first: boolean, places: LearnPlaces): void;
}

export function createLearnButton(): LearnButton {
  const button = el('button', 'ui-button ui-learn');
  button.type = 'button';
  button.tabIndex = -1;
  const badge = el('span', 'ui-learn__badge', t('New?'));
  badge.setAttribute('aria-hidden', 'true');
  // Set on the button's top edge: the layout check lets it straddle that edge.
  badge.setAttribute('data-straddles', '');
  button.append(el('span', 'ui-learn__label', t('Learn to play')), badge);
  // Laid out after the launch, as the screen builds it.
  let first = false;

  return {
    button,
    get first() {
      return first;
    },
    // Moved only when it changes: moving it again would restart its call.
    place(next, { footer, row, launch, back }) {
      if (next === first) {
        return;
      }
      first = next;
      button.toggleAttribute('data-first', first);
      const before = first ? launch : back;
      footer.insertBefore(button, before);
      row.splice(row.indexOf(button), 1);
      row.splice(row.indexOf(before), 0, button);
    },
  };
}
