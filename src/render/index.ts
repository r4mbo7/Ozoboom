import { SUN_PALETTES } from '../shared/palette';
import { densityOf } from './density';
import { parseHexColor } from './palette';
import type { RenderContent } from './context';
import { Scene } from './scene';
import type { RenderOptions, Renderer } from './types';
import { createWebGLRenderer } from './webgl';

export type { RenderContent } from './context';
export type { Inset, RenderOptions, Renderer } from './types';
export { type Portrait, type PortraitClass, createPortraits } from './portraits';
export { paintMask } from './mask-portrait';
export { RendererUnavailable } from './webgl';

// `light`: see `densityOf`. Throws RendererUnavailable when the browser refuses the WebGL context.
export async function createRenderer(
  container: HTMLElement,
  options: RenderOptions,
  content: RenderContent,
  light = false,
): Promise<Renderer> {
  const width = container.clientWidth;
  const height = container.clientHeight;
  const screen = {
    pixelRatio: window.devicePixelRatio,
    touch: window.matchMedia('(pointer: coarse)').matches,
  };
  const pixi = await createWebGLRenderer({
    width,
    height,
    ...densityOf(screen, light),
    autoDensity: true,
    background: parseHexColor(SUN_PALETTES.crepuscule.sol),
    skipExtensionImports: true,
  });
  container.appendChild(pixi.canvas);
  try {
    return new Scene(pixi, options, content, width, height);
  } catch (error) {
    // A scene that fails to build gives its canvas and WebGL context back.
    pixi.destroy({ removeView: true, releaseGlobalResources: true });
    throw error;
  }
}
