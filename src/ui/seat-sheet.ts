import { defaultName, t } from '../shared/i18n';
import { trimPlayerName } from '../shared/player-name';
import type { PlayerId } from '../sim/state';
import { type ClassInfo, classColor } from './class-picker';
import { createClassSheet } from './class-sheet';
import { button, copyText, el, icon, keycap, replay, setText } from './dom';
import { createPseudoInput } from './pseudo-field';
import { CHECK } from './icons';
import type { CreatePortrait } from './types';

// One player's sheet on the character screen: the character under their cursor, and whether
// they are ready.
export interface SeatSheet {
  readonly element: HTMLElement;
  readonly field: HTMLInputElement;
  show(info: ClassInfo, ready: boolean): void;
  // Online: the player's name and whether they host, the own one typed here.
  name(name: string, tag: string, own: boolean): void;
}

export function createSeatSheet(
  playerId: PlayerId,
  classes: readonly ClassInfo[],
  portrait: CreatePortrait,
  rename?: (name: string) => void,
): SeatSheet {
  const element = el('section', 'ui-seatsheet');
  element.dataset.seat = String(playerId + 1);
  element.setAttribute('aria-label', defaultName(playerId));
  element.setAttribute('aria-live', 'polite');
  const head = el('header', 'ui-seatsheet__head');
  const state = el('span', 'ui-seatsheet__state');
  const stateText = el('span', 'ui-seatsheet__statetext');
  state.append(icon('ui-seatsheet__check', CHECK), stateText);
  const who = el('span', 'ui-seatsheet__who', defaultName(playerId));
  const tag = el('span', 'ui-seatsheet__tag');
  tag.hidden = true;
  const field = createPseudoInput(t('Name'), {});
  field.className = 'ui-seatsheet__field';
  field.placeholder = defaultName(playerId);
  field.hidden = true;
  field.addEventListener('input', () => {
    rename?.(trimPlayerName(field.value));
  });
  head.append(el('span', 'ui-seatsheet__number', String(playerId + 1)), who, field, tag, state);
  const big = portrait();
  const stage = el('div', 'ui-seatsheet__stage');
  stage.append(big.element);
  const name = el('h3', 'ui-seatsheet__name');
  const sheet = createClassSheet(classes);
  element.append(head, stage, name, ...sheet.parts);

  return {
    element,
    field,
    name(shown, tagText, own) {
      element.setAttribute('aria-label', shown);
      setText(who, shown);
      who.hidden = own;
      field.hidden = !own;
      if (own && document.activeElement !== field && field.value !== shown) {
        field.value = shown;
      }
      setText(tag, tagText);
      tag.hidden = tagText === '';
    },
    show(chosen, ready) {
      big.setClass(chosen.id);
      element.style.setProperty('--class-color', classColor(chosen));
      element.toggleAttribute('data-ready', ready);
      setText(stateText, ready ? t('Ready') : t('Choosing…'));
      setText(name, t(chosen.name));
      sheet.set(chosen);
    },
  };
}

// The sheet of the one player: their portrait beside what their character does.
export interface ClassHero {
  readonly element: HTMLElement;
  readonly info: HTMLElement;
  show(info: ClassInfo): void;
}

export function createClassHero(
  classes: readonly ClassInfo[],
  portrait: CreatePortrait,
): ClassHero {
  const big = portrait();
  const stage = el('div', 'ui-hero__stage');
  stage.append(big.element);
  const name = el('h3', 'ui-hero__name');
  const sheet = createClassSheet(classes);
  const info = el('div', 'ui-hero__info');
  info.setAttribute('aria-live', 'polite');
  info.append(name, ...sheet.parts);
  const element = el('div', 'ui-hero');
  element.append(stage, info);

  return {
    element,
    info,
    show(chosen) {
      big.setClass(chosen.id);
      setText(name, t(chosen.name));
      sheet.set(chosen);
    },
  };
}

// Where the next player joins, by holding A or Entrée: never a button, a click seats nobody.
export interface Invite {
  readonly element: HTMLElement;
  // The ring round the plus, filled from 0 to 1 by the hold to join.
  hold(fill: number): void;
  // A brief press or a move that does not join: the invite pulses, to say how to.
  knock(): void;
}

export function createInvite(): Invite {
  const element = el('div', 'ui-invite');
  const keys = el('p', 'ui-invite__keys');
  keys.append(
    el('span', '', t('Hold')),
    keycap('A', 'button'),
    el('span', '', t('or')),
    keycap(t('Enter'), 'key'),
  );
  const body = el('div', 'ui-invite__body');
  body.append(el('p', 'ui-invite__text', t('Add a player')), keys);
  element.append(el('span', 'ui-invite__plus', '+'), body);
  let filled = 0;
  return {
    element,
    hold(fill) {
      if (fill !== filled) {
        filled = fill;
        element.style.setProperty('--hold', String(fill));
      }
    },
    knock() {
      replay(element, 'knock');
    },
  };
}

// Online, where the next player joins: the room's code, and its link to copy and send.
export interface RoomInvite {
  readonly element: HTMLElement;
  readonly copy: HTMLButtonElement;
  show(code: string, link: string): void;
  // Copies the link, as the copy button does.
  invite(): void;
}

export function createRoomInvite(): RoomInvite {
  const element = el('div', 'ui-invite ui-invite--room');
  const code = el('p', 'ui-invite__code');
  const link = el('p', 'ui-invite__link');
  const copy = button('ui-button ui-invite__copy', t('Copy the link'));
  copy.tabIndex = -1;
  const status = el('p', 'ui-invite__status');
  status.setAttribute('role', 'status');
  const body = el('div', 'ui-invite__body');
  body.append(el('p', 'ui-invite__text', t('Invite a friend')), code, link, copy, status);
  element.append(el('span', 'ui-invite__plus', '+'), body);
  let shown = '';

  async function copyNow(): Promise<void> {
    if (await copyText(navigator.clipboard, shown)) {
      setText(status, t('Link copied'));
    } else {
      const range = document.createRange();
      range.selectNodeContents(link);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      setText(status, t('Link selected: copy it with Ctrl+C.'));
    }
  }

  copy.addEventListener('click', () => {
    void copyNow();
  });
  return {
    element,
    copy,
    show(nextCode, nextLink) {
      shown = nextLink;
      setText(code, nextCode);
      setText(link, nextLink);
    },
    invite() {
      void copyNow();
    },
  };
}
