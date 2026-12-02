import { GAME_FPS, MENU_FPS } from '../render/frame-pace';
import type { Screen } from './sound';

export function frameTarget(screen: Screen, fullFrameRate: boolean): number {
  if (screen !== 'game' && screen !== 'ending') {
    return MENU_FPS;
  }
  return fullFrameRate ? Number.POSITIVE_INFINITY : GAME_FPS;
}

// These menus paint an opaque background over the stage (`.ui-title`, `.ui-classpicker`,
// `.ui-stagepicker`, `.ui-lobby` in ui.css): drawing it there only keeps the graphics card busy.
// The end screen lets the set show through.
export function hidesStage(screen: Screen): boolean {
  return screen === 'title' || screen === 'class' || screen === 'stage' || screen === 'lobby';
}
