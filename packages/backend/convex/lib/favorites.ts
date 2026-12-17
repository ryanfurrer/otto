/**
 * Favorite servers: starred on /me or /servers, listed first everywhere a
 * member's servers are listed. Kept on the user, so they follow them to any
 * device.
 */

/** How many servers one person can star. */
export const FAVORITES_MAX = 25;

/** Favorites first, then the rest. Each part keeps its order (by name). */
export function favoritesFirst<T extends { guildId: string; name: string }>(
  servers: T[],
  favoriteGuildIds: string[] | undefined,
): (T & { favorite: boolean })[] {
  const favorites = new Set(favoriteGuildIds ?? []);
  return servers
    .map((s) => ({ ...s, favorite: favorites.has(s.guildId) }))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
}
