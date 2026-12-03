import { enterLandscapeFullscreen, fullscreenOnFirstTouch } from './fullscreen';

const FRAME_ID = 'forced-landscape';

interface Framed {
  readonly frameElement: Pick<Element, 'id'> | null;
}

interface Reloadable {
  readonly location: { reload(): void };
}

// The game plays in the frame a forced landscape holds, not in the page itself.
export function playsInFrame(page: Framed): boolean {
  return page.frameElement?.id === FRAME_ID;
}

export function holdsFrame(page: Framed, forced: boolean, touched: boolean): boolean {
  return forced && touched && !playsInFrame(page);
}

// The frame comes and goes with the page that holds it.
export function reloadWholePage(page: Framed & Reloadable & { readonly parent: Reloadable }): void {
  (playsInFrame(page) ? page.parent : page).location.reload();
}

export interface FrameBox {
  readonly width: string;
  readonly height: string;
  readonly transform: string;
}

// An upright page shows the frame turned by a quarter clockwise, about its top left corner.
export function frameBox(width: number, height: number): FrameBox {
  return height > width
    ? {
        width: `${String(height)}px`,
        height: `${String(width)}px`,
        transform: `translateX(${String(width)}px) rotate(90deg)`,
      }
    : { width: `${String(width)}px`, height: `${String(height)}px`, transform: 'none' };
}

// The same game in a frame of its own: its styles read a landscape window, whatever the page's.
export function createFrameHolder(url: string): HTMLElement {
  const holder = document.createElement('div');
  holder.className = 'forced-landscape';
  const frame = document.createElement('iframe');
  frame.id = FRAME_ID;
  frame.title = document.title;
  frame.src = url;
  // The whole screen is the page's: a frame that takes it loses its turn. Each load of the frame
  // listens afresh.
  frame.addEventListener('load', () => {
    if (frame.contentWindow !== null) {
      fullscreenOnFirstTouch(frame.contentWindow, enterLandscapeFullscreen);
    }
  });
  new ResizeObserver(() => {
    Object.assign(frame.style, frameBox(holder.clientWidth, holder.clientHeight));
  }).observe(holder);
  holder.append(frame);
  return holder;
}
