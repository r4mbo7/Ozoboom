export const MAX_PLAYER_NAME_LENGTH = 12;

// No invisible, reversing or line-breaking character, which the leaderboard refuses, and no emoji cut in half at the end.
export function trimPlayerName(name: string): string {
  return (
    name
      .replace(/\s+/g, ' ')
      .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
      // A character dropped between two spaces would leave them both: once cleaned, a name stays as is.
      .replace(/ {2,}/g, ' ')
      .trim()
      .slice(0, MAX_PLAYER_NAME_LENGTH)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trim()
  );
}
