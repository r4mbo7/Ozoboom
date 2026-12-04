import { t } from '../shared/i18n';
import { el } from './dom';

export interface CutVeil {
  readonly element: HTMLElement;
  show(cut: boolean): void;
}

// Online, a guest whose link is cut: the set stands still under it until the link is back.
export function createCutVeil(): CutVeil {
  const element = el('section', 'ui-screen ui-overlay ui-cut');
  element.setAttribute('role', 'status');
  element.hidden = true;
  element.append(el('p', 'ui-cut__text', t('Connection lost, picking the set back up…')));
  return {
    element,
    // Written only when it changes: each write restyles the page, on every frame of the title.
    show(cut) {
      if (element.hidden === cut) {
        element.hidden = !cut;
      }
    },
  };
}
