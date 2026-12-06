import { type Box, Pen, type PosterView } from './pen';

// A layer painted once, where it lands on the poster's canvas in device pixels, and what its
// painting returned.
interface Painted<T> {
  readonly sign: string;
  readonly canvas: HTMLCanvasElement;
  readonly x: number;
  readonly y: number;
  readonly value: T;
}

export interface StillPlace {
  // What the layer covers, in units of the composition; the whole view when left out.
  readonly box?: Box;
  // What else the painting depends on, besides the view: it is painted again when it changes. Read
  // again once painted, since painting can change it (a font starts loading).
  readonly sign?: () => string;
  // How much lower than where it was painted the layer lands on this frame, in units.
  readonly dy?: number;
}

// What a poster paints the same on every frame, painted once on a canvas of its own for each
// poster's canvas and view, then copied on the next frames, pixel for pixel. A full screen of
// gradients, blurred glows and paths costs a copy.
export class StillLayer<T> {
  private readonly painted = new WeakMap<CanvasRenderingContext2D, Painted<T>>();

  // Copies the layer on the poster, painting it first if the view or `sign` changed, and returns
  // what its painting returned.
  draw(p: Pen, paint: (pen: Pen) => T, place: StillPlace = {}): T {
    const { view } = p;
    const box = place.box ?? view;
    const sign = () =>
      [view.left, view.top, view.right, view.bottom, view.scale]
        .concat([box.left, box.top, box.right, box.bottom])
        .join() + (place.sign?.() ?? '');
    let painted = this.painted.get(p.g);
    if (painted?.sign !== sign()) {
      painted = { ...paintLayer(view, box, paint), sign: sign() };
      this.painted.set(p.g, painted);
    }
    p.g.save();
    p.g.setTransform(1, 0, 0, 1, 0, 0);
    p.g.drawImage(painted.canvas, painted.x, painted.y + Math.round((place.dy ?? 0) * view.scale));
    p.g.restore();
    return painted.value;
  }
}

// Paints `box` of the view on a canvas of its own, its pixels on those of the poster's canvas.
function paintLayer<T>(
  view: PosterView,
  box: Box,
  paint: (pen: Pen) => T,
): Omit<Painted<T>, 'sign'> {
  const { scale } = view;
  const x = Math.floor((box.left - view.left) * scale);
  const y = Math.floor((box.top - view.top) * scale);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((box.right - view.left) * scale) - x);
  canvas.height = Math.max(1, Math.ceil((box.bottom - view.top) * scale) - y);
  const g = canvas.getContext('2d');
  if (g === null) {
    throw new Error('No 2D context to paint a still layer of the poster');
  }
  const left = view.left + x / scale;
  const top = view.top + y / scale;
  const own: PosterView = {
    ...view,
    left,
    top,
    right: left + canvas.width / scale,
    bottom: top + canvas.height / scale,
  };
  return { canvas, x, y, value: paint(new Pen(g, own)) };
}
