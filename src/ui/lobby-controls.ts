import type { MenuIntents } from '../input/intents';
import { ENTRY_ROWS, type Row, stepRow } from './lobby-model';

export interface LobbyControls {
  open(): void;
  hover(row: Row): boolean;
  lit(): Row | null;
  update(edges: MenuIntents): void;
}

export function createLobbyControls(
  activate: (row: Row) => void,
  leave: () => void,
): LobbyControls {
  let cursor = 0;
  return {
    open() {
      cursor = 0;
    },
    hover(row) {
      const index = ENTRY_ROWS.indexOf(row);
      if (index < 0 || index === cursor) {
        return false;
      }
      cursor = index;
      return true;
    },
    lit: () => ENTRY_ROWS[cursor] ?? null,
    update(edges) {
      const step = stepRow(ENTRY_ROWS.length, cursor, edges);
      cursor = step.index;
      const row = ENTRY_ROWS[cursor];
      if (step.back) {
        leave();
      } else if (step.confirmed && row !== undefined) {
        activate(row);
      }
    },
  };
}
