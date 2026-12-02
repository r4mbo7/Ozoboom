import type { WebGLOptions } from 'pixi.js';
import { PORTRAIT_PIXELS } from './portrait-scene';
import { createWebGLRenderer } from './webgl';

const RENDERER: Partial<WebGLOptions> = {
  width: PORTRAIT_PIXELS,
  height: PORTRAIT_PIXELS,
  resolution: 1,
  antialias: true,
  backgroundAlpha: 0,
  preserveDrawingBuffer: true,
  skipExtensionImports: true,
};

export function createPortraitRenderer() {
  return createWebGLRenderer(RENDERER);
}
