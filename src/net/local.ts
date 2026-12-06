import type { CommandSource } from './types';

export function createLocalSource(): CommandSource {
  return {
    next: (local) => local,
    stepped: () => undefined,
    resumed: () => undefined,
    pending: 0,
    resumesAt: () => undefined,
    line: null,
    close: () => undefined,
  };
}
