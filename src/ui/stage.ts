import type { InputDevice, MenuIntents } from '../input/intents';
import { t } from '../shared/i18n';
import { type GoMark, el, fillHint, findAll, goMark, setText } from './dom';
import { PLAY } from './icons';
import { createNightTabs, launchLabel, nightLength, nightNote, nightOf } from './night';
import { formatTempo } from './format';
import { createButtonRow } from './button-row';
import { landscapeNotice } from './class-picker';
import { stepClass } from './lobby-model';
import type { Prompts } from './prompts';
import { stagePreview } from './stage-preview';
import { STAGE_TEASERS, stageTeaser } from './teaser';
import type { Night, StageCard, StagePickerModel } from './types';

export interface StageCards {
  readonly element: HTMLElement;
  // In a festival the stage picked is where it starts, and only it says so.
  set(stages: readonly StageCard[], stageId: string, festival?: boolean): void;
  // A guest sees the host's pick and cannot change it.
  setReadonly(readonly: boolean): void;
  // Shown over the picked card; null when clicking it again does nothing.
  setGo(label: string | null): void;
}

// Wraps; null with nothing to choose from.
export function stepStage(
  stages: readonly StageCard[],
  stageId: string,
  delta: number,
): string | null {
  return stepClass(
    stages.map((stage) => ({ id: stage.setId })),
    stageId,
    delta,
  );
}

function card(
  stage: StageCard,
  onChoose: (setId: string) => void,
  readonly: () => boolean,
  go: GoMark | null,
) {
  const node = el('button', 'ui-stage');
  node.type = 'button';
  node.tabIndex = -1;
  node.setAttribute('role', 'radio');
  const meta = el('span', 'ui-stage__meta');
  meta.append(
    el('span', 'ui-stage__chip', t(stage.style)),
    el('span', 'ui-stage__chip', formatTempo(stage.bpm)),
  );
  const tag = el('span', 'ui-stage__tag', t('Start'));
  tag.hidden = true;
  // The go mark covers the picture alone, whatever height the picture takes.
  const art = el('span', 'ui-stage__art');
  art.append(stagePreview(stage.decor));
  if (go !== null) {
    art.append(go.element);
  }
  node.append(tag, art, el('span', 'ui-stage__name', t(stage.name)), meta);
  node.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!readonly()) {
      onChoose(stage.setId);
    }
  });
  return node;
}

export function createStageCards(label: string, onChoose: (setId: string) => void): StageCards {
  const element = el('div', 'ui-stagecards');
  element.setAttribute('role', 'radiogroup');
  element.setAttribute('aria-label', label);
  let stages: readonly StageCard[] = [];
  let nodes: HTMLButtonElement[] = [];
  let locked = false;
  let goLabel: string | null = null;
  let goes: GoMark[] = [];
  const teasers = STAGE_TEASERS.map(stageTeaser);

  function same(next: readonly StageCard[]): boolean {
    return (
      next === stages ||
      (next.length === stages.length &&
        next.every((stage, index) => JSON.stringify(stage) === JSON.stringify(stages[index])))
    );
  }

  return {
    element,
    set(next, stageId, festival = false) {
      if (!same(next)) {
        stages = next;
        const label = goLabel;
        goes =
          label === null
            ? []
            : next.map(() => {
                const go = goMark(PLAY);
                go.set(label);
                return go;
              });
        nodes = next.map((stage, index) =>
          card(stage, onChoose, () => locked, goes[index] ?? null),
        );
        element.replaceChildren(...nodes, ...teasers);
        element.style.setProperty('--stage-count', String(nodes.length + teasers.length));
      }
      element.toggleAttribute('data-festival', festival);
      stages.forEach((stage, index) => {
        const node = nodes[index];
        const picked = stage.setId === stageId;
        node?.setAttribute('aria-checked', String(picked));
        const [tag] = node === undefined ? [] : findAll(node, '.ui-stage__tag', HTMLElement);
        if (tag) {
          tag.hidden = !(festival && picked);
        }
      });
    },
    setGo(label) {
      goLabel = label;
      for (const go of goes) {
        go.set(label ?? '');
      }
    },
    setReadonly(readonly) {
      locked = readonly;
      element.toggleAttribute('data-readonly', readonly);
      element.setAttribute('aria-readonly', String(readonly));
    },
  };
}

export interface StagePickerActions {
  choose(setId: string): void;
  chooseNight(night: Night): void;
  confirm(): void;
  leave(): void;
  // Absent where the game has no such setting.
  readonly forceLandscape?: () => void;
}

export interface StagePickerScreen {
  readonly element: HTMLElement;
  // The cards are picked, not the switch.
  open(): void;
  setModel(model: StagePickerModel): void;
  setDevice(device: InputDevice): void;
  update(edges: MenuIntents): void;
}

export function createStagePicker(
  prompts: Prompts,
  actions: StagePickerActions,
): StagePickerScreen {
  let model: StagePickerModel = { stages: [], stageId: '', endless: false };

  const element = el('section', 'ui-screen ui-stagepicker');
  element.setAttribute('aria-label', t('Stage choice'));
  const nights = createNightTabs((night) => {
    actions.chooseNight(night);
  });
  const cards = createStageCards(t('Stages'), (setId) => {
    if (setId === model.stageId) {
      actions.confirm();
    } else {
      actions.choose(setId);
    }
  });
  const note = el('p', 'ui-stagepicker__note');
  // A guest's title, as the character screen's: the host picks, the guest watches.
  const watching = el('header', 'ui-lobby__header');
  watching.append(el('h2', 'ui-lobby__title', t('The host picks the stage')));
  watching.hidden = true;
  const toClasses = el('button', 'ui-button ui-button--primary');
  toClasses.type = 'button';
  toClasses.tabIndex = -1;
  const back = el('button', 'ui-button', t('Back to the title'));
  back.type = 'button';
  back.tabIndex = -1;
  toClasses.addEventListener('click', () => {
    actions.confirm();
  });
  back.addEventListener('click', () => {
    actions.leave();
  });
  const buttons = createButtonRow(cards.element, [toClasses, back]);
  const footer = el('div', 'ui-lobby__actions');
  footer.append(toClasses, back);
  const hint = el('p', 'ui-hint');
  const body = el('div', 'ui-lobby__body');
  const notice = landscapeNotice(actions.forceLandscape);
  body.append(watching, nights.element, notice, note, cards.element, footer, hint);
  element.append(body);

  let device: InputDevice | null = null;

  function guest(): boolean {
    return model.room === 'guest';
  }

  // What a validation does on the button in focus: the cards lead to the characters.
  function confirmLabel(focused: HTMLButtonElement | null): string {
    if (focused === back) {
      return t('confirm');
    }
    return (model.players ?? 1) > 1 ? t('characters') : t('character');
  }

  function paintHint(): void {
    if (device === null) {
      return;
    }
    const shown = prompts.for(device);
    nights.setKeys(guest() ? [] : shown.tabs, shown.style);
    fillHint(
      hint,
      [
        ...(shown.tabs.length === 0 || guest() ? [] : [{ keys: shown.tabs, label: t('mode') }]),
        ...(guest()
          ? []
          : [
              { keys: shown.navigateRow, label: t('stage') },
              { keys: [shown.confirm], label: confirmLabel(buttons.focused) },
            ]),
        { keys: [shown.back], label: model.room === 'guest' ? t('leave') : t('back') },
      ],
      shown.style,
    );
  }

  return {
    element,
    open() {
      buttons.reset();
      paintHint();
    },
    setModel(next) {
      model = next;
      const night = nightOf(next);
      nights.set(night, nightLength(night, next.stages, next.stageId));
      // The go marks take their label when the cards are made: it comes first.
      // In a room the characters are picked already: the host starts from here.
      const pick =
        next.room !== undefined
          ? launchLabel(night)
          : (next.players ?? 1) > 1
            ? t('Pick the characters')
            : t('Pick your character');
      setText(toClasses, pick);
      cards.setGo(pick);
      cards.set(next.stages, next.stageId, night === 'festival');
      setText(note, nightNote(night));
      cards.setReadonly(guest());
      nights.setReadonly(guest());
      watching.hidden = !guest();
      toClasses.hidden = guest();
      // Forcing the landscape reloads the page, which would leave the room.
      notice.hidden = next.room !== undefined;
      setText(
        back,
        next.room === undefined
          ? t('Back to the title')
          : next.room === 'host'
            ? t('Back to the characters')
            : t('Leave the room'),
      );
      paintHint();
    },
    setDevice(next) {
      if (next !== device) {
        device = next;
        paintHint();
      }
    },
    update(edges) {
      // A guest only reaches the button that leaves the room.
      if (guest()) {
        if (!buttons.handle(edges) && edges.back) {
          actions.leave();
        }
        return;
      }
      if (nights.handle(edges)) {
        return;
      }
      const focused = buttons.focused;
      const taken = buttons.handle(edges);
      if (buttons.focused !== focused) {
        paintHint();
      }
      if (taken) {
        return;
      }
      const delta = (edges.right ? 1 : 0) - (edges.left ? 1 : 0);
      const next = delta === 0 ? null : stepStage(model.stages, model.stageId, delta);
      if (edges.back) {
        actions.leave();
      } else if (edges.confirm) {
        actions.confirm();
      } else if (next !== null) {
        actions.choose(next);
      }
    },
  };
}
