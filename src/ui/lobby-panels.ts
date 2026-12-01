import { t } from '../shared/i18n';
import { openDiscord } from './discord';
import { button, el, onPointerClick } from './dom';
import { createActionButton } from './feedback-button';
import { DISCORD } from './icons';
import { normalizeRoomCode } from './lobby-model';

function blurOnEnterOrEscape(input: HTMLInputElement, onEnter?: () => void): void {
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
      onEnter?.();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      input.blur();
    }
  });
}

export interface LobbyHeader {
  readonly element: HTMLElement;
  readonly lead: HTMLElement;
}

export function createLobbyHeader(): LobbyHeader {
  const lead = el('p', 'ui-lobby__lead');
  const element = el('header', 'ui-lobby__header');
  element.append(el('h2', 'ui-lobby__title', t('Online room')), lead);
  return { element, lead };
}

export function createLobbyError(): HTMLElement {
  const error = el('p', 'ui-lobby__error');
  error.setAttribute('role', 'alert');
  return error;
}

export interface EntryPanel {
  readonly element: HTMLElement;
  readonly create: HTMLButtonElement;
  readonly discord: HTMLButtonElement;
  readonly codeField: HTMLElement;
  readonly codeInput: HTMLInputElement;
  readonly join: HTMLButtonElement;
  submit(): void;
}

export function createEntryPanel(
  createRoom: () => void,
  joinRoom: (code: string) => void,
  linkedCode: string,
): EntryPanel {
  const create = button('ui-button ui-button--primary', t('Create a room'));
  const discord = createActionButton(
    t('Find your crew'),
    t('Round up your roadies on Discord'),
    DISCORD,
  );
  discord.tabIndex = -1;
  const codeInput = el('input', 'ui-lobby__input ui-lobby__input--code');
  codeInput.type = 'text';
  codeInput.autocomplete = 'off';
  codeInput.spellcheck = false;
  codeInput.inputMode = 'numeric';
  codeInput.setAttribute('aria-label', t('Room code'));
  codeInput.placeholder = t('Paste the code here');
  const codeField = el('div', 'ui-lobby__field');
  codeField.append(el('span', 'ui-field__label', t('Room code')), codeInput);
  const join = button('ui-button', t('Join'));
  const element = el('div', 'ui-panel ui-lobby__entry');
  element.append(
    create,
    discord,
    el('p', 'ui-lobby__or', t('or join a friend’s room')),
    codeField,
    join,
  );

  function submit(): void {
    const code = normalizeRoomCode(codeInput.value);
    if (code !== '') {
      joinRoom(code);
    }
  }

  onPointerClick(create, createRoom);
  onPointerClick(discord, openDiscord);
  onPointerClick(join, submit);
  codeInput.addEventListener('input', () => {
    const code = normalizeRoomCode(codeInput.value);
    if (code !== codeInput.value) {
      codeInput.value = code;
    }
  });
  blurOnEnterOrEscape(codeInput, submit);
  if (linkedCode !== '') {
    codeInput.value = linkedCode;
  }
  return { element, create, discord, codeField, codeInput, join, submit };
}

export interface LobbyFooter {
  readonly element: HTMLElement;
  readonly leave: HTMLButtonElement;
}

export function createLobbyFooter(): LobbyFooter {
  const leave = button('ui-button', t('Back to the title'));
  const element = el('div', 'ui-lobby__actions');
  element.append(leave);
  return { element, leave };
}
