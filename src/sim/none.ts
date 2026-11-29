// The list read where an optional one is absent: frozen, so nothing ever writes through it.
export const NONE: readonly never[] = Object.freeze([]);
