import type { Shape } from './paint';
import { mandala } from './textures-looks';

export interface ClassFxTextures {
  readonly mandala: Shape;
}

export function createClassFxTextures(density = 1): ClassFxTextures {
  return {
    mandala: mandala(density),
  };
}
