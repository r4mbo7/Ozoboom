import { type Locale, catalogOf, direction, pickLocale, setLocale, t } from '../shared/i18n';
import { browserStorage } from './storage';

const KEY = 'ozoboom.locale';

const LATIN_FACES = [
  '900 1em "Cinzel Decorative"',
  '700 1em "Cinzel Decorative"',
  '400 1em "Space Grotesk"',
  '700 1em "Space Grotesk"',
];

// A font loads at its first glyph: the menus would flash in a fallback face the first time. A
// language whose letters live in their own font file loads it from the start.
const OWN_GLYPHS: Partial<Record<Locale, { readonly faces: readonly string[]; glyph: string }>> = {
  ar: { faces: ['700 1em "Reem Kufi"', '400 1em "Readex Pro"'], glyph: 'ع' },
  pl: { faces: LATIN_FACES, glyph: 'ł' },
  tr: { faces: LATIN_FACES, glyph: 'ş' },
};

export function startLocale(): void {
  const chosen = pickLocale(readChoice(), navigator.languages);
  setLocale(chosen, catalogOf(chosen));
  document.documentElement.lang = chosen;
  document.documentElement.dir = direction();
  const own = OWN_GLYPHS[chosen];
  if (own !== undefined) {
    for (const face of own.faces) {
      void document.fonts.load(face, own.glyph);
    }
  }
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute('content', t('A light co-op survival web game set at a psytrance festival.'));
}

// Every screen is built in the language of the start: the game reloads in the new one.
export function chooseLocale(next: Locale): void {
  const storage = browserStorage();
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(KEY, next);
  } catch (error) {
    if (error instanceof DOMException) {
      return;
    }
    throw error;
  }
  window.location.reload();
}

function readChoice(): string | null {
  try {
    return browserStorage()?.getItem(KEY) ?? null;
  } catch (error) {
    if (error instanceof DOMException) {
      return null;
    }
    throw error;
  }
}
