import { t } from '../shared/i18n';
import { el, setText } from './dom';

export interface FpsCounter {
  // The frames drawn in the last second, or null to show nothing.
  show(fps: number | null): void;
}

// The counter of "Show FPS", in a corner of the set. Made on the first number it shows, so a game
// that never asks for it has no element of it.
export function createFpsCounter(mount: (element: HTMLElement) => void): FpsCounter {
  let element: HTMLElement | null = null;
  return {
    show(fps) {
      if (fps === null) {
        if (element !== null) {
          element.hidden = true;
        }
        return;
      }
      if (element === null) {
        element = el('p', 'ui-fps');
        element.setAttribute('aria-hidden', 'true');
        mount(element);
      }
      element.hidden = false;
      setText(element, t('{fps} FPS', { fps }));
    },
  };
}
