import type { MenuIntents } from '../input/intents';

// The cards, or the shown button at that index under them.
export type RowFocus = 'cards' | number;

export interface RowStep {
  focus: RowFocus;
  // The button a validation pressed.
  pressed: number | null;
  // The presses were for the buttons: the cards do nothing with them.
  taken: boolean;
}

// Down from the cards reaches the home button, the first by default, and up goes back; along the buttons, the sides move and a validation presses. Going back stays the screen's.
export function stepButtonRow(
  focus: RowFocus,
  count: number,
  edges: MenuIntents,
  home = 0,
): RowStep {
  if (edges.back || count === 0) {
    return { focus: 'cards', pressed: null, taken: false };
  }
  if (focus === 'cards') {
    return edges.down
      ? { focus: Math.min(home, count - 1), pressed: null, taken: true }
      : { focus, pressed: null, taken: false };
  }
  const at = Math.min(focus, count - 1);
  if (edges.up) {
    return { focus: 'cards', pressed: null, taken: true };
  }
  if (edges.confirm) {
    return { focus: at, pressed: at, taken: true };
  }
  const side = (edges.right ? 1 : 0) - (edges.left ? 1 : 0);
  return { focus: Math.max(0, Math.min(at + side, count - 1)), pressed: null, taken: true };
}

export interface ButtonRow {
  // Null on the cards.
  readonly focused: HTMLButtonElement | null;
  // Back on the cards, as when the screen opens.
  reset(): void;
  // True when the presses were for the buttons.
  handle(edges: MenuIntents): boolean;
}

// `home` names where down from the cards lands, when it is shown: a button laid before it stays a side step away.
export function createButtonRow(
  cards: HTMLElement,
  buttons: readonly HTMLButtonElement[],
  home: () => HTMLButtonElement | null = () => null,
): ButtonRow {
  // The button the presses reach, null on the cards: held by itself, so that a button shown, hidden
  // or moved before it leaves the presses on it.
  let current: HTMLButtonElement | null = null;
  // Where it stood, for when it is hidden: the presses then reach the shown button in its place.
  let at = 0;

  function shown(): HTMLButtonElement[] {
    return buttons.filter((button) => !button.hidden);
  }

  function focusIn(row: readonly HTMLButtonElement[]): RowFocus {
    if (current === null) {
      return 'cards';
    }
    const index = row.indexOf(current);
    return index === -1 ? Math.max(0, Math.min(at, row.length - 1)) : index;
  }

  function paint(): void {
    for (const node of [cards, ...buttons]) {
      if (node === (current ?? cards)) {
        node.setAttribute('aria-current', 'true');
      } else {
        node.removeAttribute('aria-current');
      }
    }
  }

  paint();

  return {
    get focused() {
      const row = shown();
      const focus = focusIn(row);
      return focus === 'cards' ? null : (row[focus] ?? null);
    },
    reset() {
      current = null;
      at = 0;
      paint();
    },
    handle(edges) {
      const row = shown();
      const target = home();
      const step = stepButtonRow(
        focusIn(row),
        row.length,
        edges,
        target === null ? 0 : Math.max(0, row.indexOf(target)),
      );
      const next = step.focus === 'cards' ? null : (row[step.focus] ?? null);
      if (next !== current) {
        current = next;
        at = step.focus === 'cards' ? 0 : step.focus;
        paint();
        next?.scrollIntoView({ block: 'nearest' });
      }
      if (step.pressed !== null) {
        row[step.pressed]?.click();
      }
      return step.taken;
    },
  };
}
