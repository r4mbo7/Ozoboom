const STEAM_PAGE = 'https://store.steampowered.com/app/5530780/Ozoboom/';

// The screen the player comes from, which Steam counts apart (docs/full/vitrine/steam/README.md).
export type WishlistPlace = 'title' | 'end' | 'card' | 'programme';

export function openWishlist(from: WishlistPlace): void {
  window.open(`${STEAM_PAGE}?utm_source=demo-${from}`, '_blank', 'noopener');
}
