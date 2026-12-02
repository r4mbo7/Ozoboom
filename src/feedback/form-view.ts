import { MAX_FEEDBACK_MESSAGE } from '../shared/feedback';
import { t } from '../shared/i18n';
import { button, el, fillHint, icon, setText } from '../ui/dom';
import { formatNumber } from '../ui/format';
import { DISCORD, SENT, WARNING } from '../ui/icons';
import type { DevicePrompts } from '../ui/prompts';
import { feedbackTypeOptions } from './draft';
import type { FormItem } from './navigation';
import type { FeedbackType } from './types';

export interface Page {
  element: HTMLElement;
  items: readonly FormItem[];
  nodes: ReadonlyMap<FormItem, HTMLElement>;
  status: HTMLElement;
  hint: HTMLElement;
}

export interface TypeChip {
  type: FeedbackType;
  node: HTMLButtonElement;
}

export interface FailureNotice {
  element: HTMLElement;
  text: HTMLElement;
  copy: HTMLButtonElement;
}

export interface FeedbackView {
  layer: HTMLElement;
  form: Page;
  sent: Page;
  chips: readonly TypeChip[];
  messageField: HTMLElement;
  textarea: HTMLTextAreaElement;
  send: HTMLButtonElement;
  notice: FailureNotice;
  paintType(type: FeedbackType | null): void;
  paintCount(): void;
}

interface TypeField {
  field: HTMLElement;
  chips: readonly TypeChip[];
}

interface MessageField {
  field: HTMLElement;
  textarea: HTMLTextAreaElement;
  counter: HTMLElement;
}

export function createFeedbackView(titleId: string, messageId: string): FeedbackView {
  const layer = el('div', 'ui ui-feedback-layer');
  const element = el('section', 'ui-screen ui-overlay ui-feedback');
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-labelledby', titleId);
  layer.append(element);

  const type = typeField(titleId);
  const message = messageField(messageId);
  const discord = discordPill();
  const notice = failureNotice();
  const send = button('ui-button ui-button--primary', t('Send'));
  const form = formPage(titleId, {
    discord,
    type: type.field,
    message: message.field,
    notice,
    send,
  });
  const sent = sentPage();

  const body = el('div', 'ui-feedback__body');
  body.append(form.element, sent.element);
  element.append(body);

  return {
    layer,
    form,
    sent,
    chips: type.chips,
    messageField: message.field,
    textarea: message.textarea,
    send,
    notice,
    paintType(next) {
      for (const chip of type.chips) {
        chip.node.setAttribute('aria-checked', String(chip.type === next));
      }
    },
    paintCount() {
      setText(
        message.counter,
        `${formatNumber(message.textarea.value.length)} / ${formatNumber(MAX_FEEDBACK_MESSAGE)}`,
      );
    },
  };
}

export function say(page: Page, text: string, tone: 'ok' | 'warn'): void {
  page.status.dataset.tone = tone;
  setText(page.status, text);
}

export function paintHint(page: Page, prompts: DevicePrompts): void {
  fillHint(
    page.hint,
    [
      { keys: prompts.navigate, label: t('navigate') },
      { keys: [prompts.confirm], label: t('confirm') },
      { keys: [prompts.back], label: t('close') },
    ],
    prompts.style,
  );
}

function typeField(titleId: string): TypeField {
  const field = el('div', 'ui-field ui-field--type');
  const label = el('span', 'ui-field__label', t('It’s about'));
  label.id = `${titleId}-type`;
  const group = el('div', 'ui-chips');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', label.id);
  const chips = feedbackTypeOptions().map((option) => {
    const node = button('ui-chip', option.label);
    node.setAttribute('role', 'radio');
    return { type: option.id, node };
  });
  group.append(...chips.map((chip) => chip.node));
  field.append(label, group);
  return { field, chips };
}

function messageField(messageId: string): MessageField {
  const field = el('div', 'ui-field ui-field--message');
  const head = el('div', 'ui-field__head');
  const label = el('label', 'ui-field__label', t('Your feedback'));
  label.htmlFor = messageId;
  const counter = el('span', 'ui-field__count');
  head.append(label, counter);
  const textarea = el('textarea', 'ui-field__input');
  textarea.id = messageId;
  textarea.maxLength = MAX_FEEDBACK_MESSAGE;
  textarea.rows = 6;
  textarea.placeholder = t('What you lived, what you expected, what you would change.');
  field.append(head, textarea);
  return { field, textarea, counter };
}

function discordPill(): HTMLButtonElement {
  const discord = button('ui-feedback__discord', '');
  discord.append(
    icon('ui-feedback__discord-icon', DISCORD),
    el('span', '', t('Chat with us on Discord')),
  );
  return discord;
}

function failureNotice(): FailureNotice {
  const element = el('div', 'ui-feedback__notice');
  const text = el('p', 'ui-feedback__notice-text');
  text.setAttribute('role', 'status');
  const copy = button('ui-button ui-feedback__copy', t('Copy'));
  const words = el('div', 'ui-feedback__notice-words');
  words.append(el('p', 'ui-feedback__notice-title', t('It didn’t go through.')), text);
  element.append(icon('ui-feedback__notice-icon', WARNING), words, copy);
  element.hidden = true;
  copy.hidden = true;
  return { element, text, copy };
}

function formPage(
  titleId: string,
  parts: {
    discord: HTMLButtonElement;
    type: HTMLElement;
    message: HTMLElement;
    notice: FailureNotice;
    send: HTMLButtonElement;
  },
): Page {
  const cancel = button('ui-button ui-feedback__close', t('Close'));
  const actions = el('div', 'ui-feedback__actions');
  actions.append(parts.send, cancel);

  const title = el('h2', 'ui-heading', t('Tell us about your night'));
  title.id = titleId;
  const header = el('header', 'ui-feedback__header');
  header.append(el('p', 'ui-kicker', t('Your feedback')), title);

  const column = el('div', 'ui-feedback__column');
  const page: Page = {
    element: el('div', 'ui-feedback__view ui-feedback__form'),
    items: ['discord', 'type', 'message', 'copy', 'send', 'close'],
    nodes: new Map<FormItem, HTMLElement>([
      ['discord', parts.discord],
      ['type', parts.type],
      ['message', parts.message],
      ['copy', parts.notice.copy],
      ['send', parts.send],
      ['close', cancel],
    ]),
    status: statusLine(),
    hint: el('p', 'ui-hint'),
  };
  column.append(
    parts.discord,
    parts.type,
    parts.message,
    parts.notice.element,
    page.status,
    actions,
  );
  page.element.append(header, column, page.hint);
  return page;
}

function sentPage(): Page {
  const close = button('ui-button ui-button--primary', t('Close'));
  const actions = el('div', 'ui-feedback__actions');
  actions.append(close);
  const page: Page = {
    element: el('div', 'ui-feedback__view ui-feedback__sent'),
    items: ['close'],
    nodes: new Map<FormItem, HTMLElement>([['close', close]]),
    status: statusLine(),
    hint: el('p', 'ui-hint'),
  };
  page.element.append(
    icon('ui-feedback__emblem', SENT),
    el('h2', 'ui-heading', t('Thanks, it’s sent')),
    el('p', 'ui-feedback__text', t('We read every one.')),
    page.status,
    actions,
    page.hint,
  );
  page.element.hidden = true;
  return page;
}

function statusLine(): HTMLElement {
  const node = el('p', 'ui-feedback__status');
  node.setAttribute('role', 'status');
  return node;
}
