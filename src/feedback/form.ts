import '../ui/ui.css';
import './feedback.css';
import type { InputDevice, InputSnapshot } from '../input/intents';
import { t } from '../shared/i18n';
import { copyText, onPointerClick, setText } from '../ui/dom';
import { openDiscord } from '../ui/discord';
import { createMenuInput } from '../ui/navigation';
import type { Prompts } from '../ui/prompts';
import { checkDraft, clipboardText } from './draft';
import { createFormCursor } from './form-cursor';
import { type FeedbackView, type Page, createFeedbackView, paintHint, say } from './form-view';
import { type FormItem, navigateForm, shiftType, stepWhileTyping } from './navigation';
import type { DraftInProgress, FeedbackTransport, FeedbackType } from './types';

export interface FeedbackOptions {
  device: InputDevice;
  prompts: Prompts;
  onClose(): void;
}

export interface FeedbackDialog {
  update(input: Pick<InputSnapshot, 'menu' | 'device' | 'gameplay'>): void;
  close(): void;
}

let dialogs = 0;

export function openFeedback(
  root: HTMLElement,
  report: string,
  transport: FeedbackTransport,
  options: FeedbackOptions,
): FeedbackDialog {
  dialogs += 1;
  const view = createFeedbackView(
    `ui-feedback-title-${String(dialogs)}`,
    `ui-feedback-message-${String(dialogs)}`,
  );
  const { form, sent, textarea } = view;
  let type: FeedbackType | null = null;
  let busy = false;
  let closed = false;
  let device = options.device;
  const menuInput = createMenuInput();
  menuInput.open();

  const typing = (): boolean => document.activeElement === textarea;
  const cursor = createFormCursor([form, sent], { busy: () => busy, typing, activate });
  const selectOnForm = (item: FormItem, reveal: boolean): void => {
    cursor.select(form, form.items.indexOf(item), reveal);
  };
  for (const chip of view.chips) {
    onPointerClick(chip.node, () => {
      setType(chip.type);
      selectOnForm('type', false);
    });
  }
  wireMessage(view, selectOnForm);

  function setType(next: FeedbackType | null): void {
    type = next;
    view.paintType(next);
  }

  function draft(): DraftInProgress {
    return { type, message: textarea.value, context: report };
  }

  function showFailure(): void {
    view.notice.element.hidden = false;
    view.notice.copy.hidden = false;
    setText(view.notice.text, t('Your text is kept. Try again, or copy it so you don’t lose it.'));
  }

  function hideNotice(): void {
    view.notice.element.hidden = true;
    view.notice.copy.hidden = true;
  }

  async function submit(): Promise<void> {
    const check = checkDraft(draft());
    hideNotice();
    if (!check.ready) {
      say(form, missingText(check.missing), 'warn');
      selectOnForm(check.missing, true);
      return;
    }
    say(form, '', 'ok');
    busy = true;
    view.send.disabled = true;
    try {
      const outcome = await transport.send(check.draft);
      if (closed) {
        return;
      }
      if (outcome.status === 'sent') {
        show(sent);
      } else {
        setText(view.send, t('Try again'));
        showFailure();
      }
    } finally {
      busy = false;
      view.send.disabled = false;
    }
  }

  async function copyDraft(): Promise<void> {
    if (await copyText(navigator.clipboard, clipboardText(draft()))) {
      setText(view.notice.text, t('Copied to the clipboard.'));
    } else {
      textarea.select();
      setText(view.notice.text, t('Can’t copy here. Your text is selected: copy it by hand.'));
    }
  }

  function activate(item: FormItem | undefined): void {
    switch (item) {
      case 'type':
        setType(shiftType(type, 1));
        break;
      case 'message':
        textarea.focus();
        break;
      case 'discord':
        openDiscord();
        break;
      case 'send':
        void submit();
        break;
      case 'copy':
        void copyDraft();
        break;
      case 'close':
        close();
        break;
      case undefined:
        break;
    }
  }

  function show(next: Page): void {
    cursor.show(next);
    paintHint(next, options.prompts.for(device));
  }

  function close(): void {
    if (closed) {
      return;
    }
    closed = true;
    view.layer.remove();
    options.onClose();
  }

  setType(null);
  view.paintCount();
  paintHint(form, options.prompts.for(device));
  cursor.select(form, form.items.indexOf('type'));
  root.append(view.layer);

  return {
    update(input) {
      if (closed) {
        return;
      }
      if (input.device !== device) {
        device = input.device;
        paintHint(cursor.page, options.prompts.for(device));
      }
      const edges = menuInput.edges(input.menu, input.gameplay.move);
      if (busy) {
        return;
      }
      if (typing()) {
        const step = stepWhileTyping(edges);
        if (step.leave) {
          textarea.blur();
        }
        if (!step.navigate) {
          return;
        }
      }
      const page = cursor.page;
      const visible = reachable(page);
      const at = Math.max(0, visible.indexOf(page.items[cursor.index] ?? 'type'));
      const step = navigateForm(visible, at, edges);
      if (step.back) {
        close();
        return;
      }
      if (step.typeShift !== 0) {
        setType(shiftType(type, step.typeShift));
      }
      const target = visible[step.index];
      if (step.index !== at && target !== undefined) {
        cursor.select(page, page.items.indexOf(target), true);
      }
      if (step.confirmed) {
        activate(target);
      }
    },
    close,
  };
}

function reachable(page: Page): FormItem[] {
  return page.items.filter((item) => page.nodes.get(item)?.hidden !== true);
}

function missingText(missing: 'type' | 'message'): string {
  return missing === 'type'
    ? t('First pick what your feedback is about.')
    : t('Write your feedback before sending it.');
}

function wireMessage(
  view: FeedbackView,
  selectOnForm: (item: FormItem, reveal: boolean) => void,
): void {
  view.messageField.addEventListener('click', () => {
    view.textarea.focus();
  });
  view.textarea.addEventListener('focus', () => {
    selectOnForm('message', false);
  });
  view.textarea.addEventListener('input', () => {
    view.paintCount();
  });
  view.textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      view.textarea.blur();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      view.textarea.blur();
      const items = reachable(view.form);
      const next = items[items.indexOf('message') + 1] ?? 'send';
      selectOnForm(event.shiftKey ? 'type' : next, true);
    }
  });
}
